import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

import { AppError } from '../../src/server/errors/app-error.js';
import { uploadedSpreadsheet } from '../../src/server/modules/pricing/upload.js';
import {
  readSpreadsheetWorkbook,
  validateSpreadsheetContainer,
  WorkbookReadError,
} from '../../src/server/modules/pricing/spreadsheet-workbook.js';

function file(bookType: 'xls' | 'xlsx' | 'ods'): Buffer {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet([
      ['Código', 'Descrição', 'Valor Mínimo', 'Valor Normal'],
      ['A-1', 'Produto', 1, 2],
    ]),
    'Dados',
  );
  return Buffer.from(XLSX.write(book, { type: 'buffer', bookType }) as Uint8Array);
}

function expectAppError(operation: () => unknown, code: string): void {
  try {
    operation();
    expect.fail('O upload deveria ser rejeitado.');
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code });
  }
}

describe('upload seguro de planilhas', () => {
  it.each(['xls', 'xlsx', 'ods'] as const)(
    'aceita %s somente quando assinatura e extensão conferem',
    (extension) => {
      const upload = uploadedSpreadsheet(file(extension), `lista.${extension}`);
      expect(upload.format).toBe(extension.toUpperCase());
      expect(upload.fileHash).toMatch(/^[a-f0-9]{64}$/);
    },
  );

  it('rejeita extensão falsa e deriva a mensagem do limite configurado', () => {
    expectAppError(
      () => uploadedSpreadsheet(file('xlsx'), 'lista.ods'),
      'INVALID_SPREADSHEET_SIGNATURE',
    );
    expectAppError(
      () =>
        uploadedSpreadsheet(Buffer.alloc(2 * 1024 * 1024), 'lista.xlsx', undefined, 1024 * 1024),
      'SPREADSHEET_TOO_LARGE',
    );
    try {
      uploadedSpreadsheet(Buffer.alloc(2 * 1024 * 1024), 'lista.xlsx', undefined, 1024 * 1024);
    } catch (error) {
      expect((error as Error).message).toContain('1 MB');
    }
  });

  it('rejeita ODS sem content.xml, com mimetype incorreto e com Zip Slip', async () => {
    const missingContent = new JSZip();
    missingContent.file('mimetype', 'application/vnd.oasis.opendocument.spreadsheet', {
      compression: 'STORE',
    });
    const missingContentBuffer = Buffer.from(
      await missingContent.generateAsync({ type: 'uint8array' }),
    );
    expectAppError(
      () => uploadedSpreadsheet(missingContentBuffer, 'lista.ods'),
      'INVALID_SPREADSHEET',
    );

    const wrongMime = new JSZip();
    wrongMime.file('mimetype', 'application/zip', { compression: 'STORE' });
    wrongMime.file('content.xml', '<office:document-content/>');
    const wrongMimeBuffer = Buffer.from(await wrongMime.generateAsync({ type: 'uint8array' }));
    expectAppError(
      () => uploadedSpreadsheet(wrongMimeBuffer, 'lista.ods'),
      'INVALID_SPREADSHEET_SIGNATURE',
    );

    const unsafe = new JSZip();
    unsafe.file('mimetype', 'application/vnd.oasis.opendocument.spreadsheet', {
      compression: 'STORE',
    });
    unsafe.file('content.xml', '<office:document-content/>');
    unsafe.file('C:/escape.png', 'x');
    const unsafeBuffer = Buffer.from(await unsafe.generateAsync({ type: 'uint8array' }));
    expectAppError(
      () => uploadedSpreadsheet(unsafeBuffer, 'lista.ods'),
      'INVALID_SPREADSHEET_SIGNATURE',
    );
  });

  it('bloqueia expansão excessiva antes de entregar o arquivo ao XLSX', async () => {
    const zip = new JSZip();
    zip.file('mimetype', 'application/vnd.oasis.opendocument.spreadsheet', {
      compression: 'STORE',
    });
    zip.file(
      'content.xml',
      `<office:document-content>${'x'.repeat(1_000)}</office:document-content>`,
    );
    const buffer = Buffer.from(
      await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }),
    );
    expect(() => validateSpreadsheetContainer(buffer, { maxExpandedBytes: 500 })).toThrowError(
      WorkbookReadError,
    );
    try {
      validateSpreadsheetContainer(buffer, { maxExpandedBytes: 500 });
    } catch (error) {
      expect(error).toMatchObject({ code: 'ODS_ARCHIVE_LIMIT_EXCEEDED' });
    }
  });

  it('resolve imagens ODS pela aba, linha, célula e moldura sem aceitar caminho externo', async () => {
    const zip = new JSZip();
    zip.file('mimetype', 'application/vnd.oasis.opendocument.spreadsheet', {
      compression: 'STORE',
    });
    zip.file(
      'content.xml',
      `<office:document-content><table:table table:name="Catálogo"><table:table-row table:number-rows-repeated="2"/><table:table-row><table:table-cell><draw:frame draw:name="Foto 1"><draw:image xlink:href="Pictures/foto.emf" draw:mime-type="image/x-emf"/><draw:image xlink:href="Pictures/foto.png" draw:mime-type="image/png"/></draw:frame></table:table-cell><table:table-cell/></table:table-row></table:table></office:document-content>`,
    );
    zip.file('Pictures/foto.emf', Buffer.from('emf'));
    zip.file('Pictures/foto.png', Buffer.from('png'));
    const buffer = Buffer.from(await zip.generateAsync({ type: 'uint8array' }));

    expect(validateSpreadsheetContainer(buffer).imageReferences).toEqual([
      expect.objectContaining({
        path: 'Pictures/foto.emf',
        sheetName: 'Catálogo',
        row: 3,
        column: 1,
        frame: 'Foto 1',
        data: Buffer.from('emf'),
      }),
      expect.objectContaining({
        path: 'Pictures/foto.png',
        sheetName: 'Catálogo',
        row: 3,
        column: 1,
        frame: 'Foto 1',
        data: Buffer.from('png'),
      }),
    ]);

    const unsafe = new JSZip();
    unsafe.file('mimetype', 'application/vnd.oasis.opendocument.spreadsheet', {
      compression: 'STORE',
    });
    unsafe.file(
      'content.xml',
      '<office:document-content><table:table table:name="Dados"><table:table-row><table:table-cell><draw:frame><draw:image xlink:href="https://example.com/foto.png"/></draw:frame></table:table-cell></table:table-row></table:table></office:document-content>',
    );
    const unsafeBuffer = Buffer.from(await unsafe.generateAsync({ type: 'uint8array' }));
    try {
      validateSpreadsheetContainer(unsafeBuffer);
      expect.fail('A referência externa deveria ser rejeitada.');
    } catch (error) {
      expect(error).toMatchObject({ code: 'IMAGE_REFERENCE_INVALID' });
    }
  });

  it('preserva valor bruto, texto exibido e coordenadas sem executar fórmulas', () => {
    const book = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([['Preço'], [0.0325]]);
    sheet.A2!.z = '0.00%';
    sheet.B2 = { t: 'n', v: 2, f: '1+1' };
    sheet['!ref'] = 'A1:B2';
    XLSX.utils.book_append_sheet(book, sheet, 'Dados');
    const buffer = Buffer.from(
      XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Uint8Array,
    );
    const workbook = readSpreadsheetWorkbook(buffer);

    expect(workbook.sheets[0]?.rows[1]?.[0]).toMatchObject({
      rawValue: 0.0325,
      displayText: '3.25%',
      row: 2,
      column: 1,
    });
    expect(workbook.sheets[0]?.rows[1]?.[1]).toMatchObject({ rawValue: 2, formulaValueOnly: true });
  });
});
