import fs from 'node:fs';
import path from 'node:path';

import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';

import { parseCustomerImportWorkbook } from '../../src/server/modules/customers/customer-import-parser.js';
import {
  customerClassCode,
  customerSegmentCode,
} from '../../src/server/modules/customers/customer-import-classifications.js';
import { CustomersService } from '../../src/server/modules/customers/customers.service.js';
import type { CustomersRepository } from '../../src/server/modules/customers/customers.types.js';
import { uploadedSpreadsheet } from '../../src/server/modules/pricing/upload.js';

function workbookBuffer(
  rows: Array<Array<string | number | null>>,
  sheetName = 'Clientes',
): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), sheetName);
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('parser da importação de clientes', () => {
  it('lê o arquivo inicial completo, preserva CPFs e consolida os três códigos repetidos', () => {
    const file = path.resolve('excel-exemplo/clientes.xlsx');
    expect(fs.existsSync(file)).toBe(true);
    const parsed = parseCustomerImportWorkbook(fs.readFileSync(file));

    expect(parsed.sheetName).toBe('Clientes');
    expect(parsed.sourceRowCount).toBe(1_633);
    expect(parsed.effectiveRows).toHaveLength(1_630);
    expect(parsed.duplicateCodeCount).toBe(3);
    expect(parsed.effectiveRows.filter((row) => row.taxId?.length === 11)).toHaveLength(9);
    expect(parsed.diagnostics.filter((item) => item.severity === 'ERROR')).toEqual([]);
  });

  it('reconhece aliases em qualquer ordem, mantém zeros exibidos e usa a última ocorrência', () => {
    const parsed = parseCustomerImportWorkbook(
      workbookBuffer([
        ['Documento', 'Nome', 'Codigo', 'Estado', 'Municipio', 'Segmento', 'Classe'],
        ['04.252.011/0001-10', 'Primeira', 'c-001', 'rs', 'Porto Alegre', 'FROTISTA', 'INDÚSTRIA'],
        ['529.982.247-25', 'Última', 'C-001', 'sc', 'Joinville', 'AUTOPEÇAS', 'REVENDA'],
      ]),
    );

    expect(parsed.effectiveRows).toEqual([
      expect.objectContaining({
        code: 'C-001',
        legalName: 'Última',
        taxId: '52998224725',
        state: 'SC',
      }),
    ]);
    expect(parsed.duplicateCodeCount).toBe(1);
    expect(parsed.diagnostics).toContainEqual(expect.objectContaining({ code: 'DUPLICATE_CODE' }));
  });

  it('preserva zeros de células numéricas formatadas e aceita o formato .xls', () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Cód', 'Razão Social', 'CPF/CNPJ'],
      [123, 'Cliente com zeros', 1_234_567_890],
    ]);
    sheet.A2 = { t: 'n', v: 123, z: '00000' };
    sheet.C2 = { t: 'n', v: 1_234_567_890, z: '00000000000' };
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Clientes');
    const parsed = parseCustomerImportWorkbook(
      XLSX.write(workbook, { type: 'buffer', bookType: 'xls' }) as Buffer,
    );
    expect(parsed.effectiveRows[0]).toMatchObject({ code: '00123', taxId: '01234567890' });
    expect(parsed.diagnostics.filter((item) => item.severity === 'ERROR')).toEqual([]);
  });

  it('prioriza Clientes, avisa sobre outras abas e usa fallback quando necessário', () => {
    const workbook = XLSX.utils.book_new();
    const rows = [
      ['Cód', 'Razão Social'],
      ['C1', 'Cliente'],
    ];
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Outra');
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Clientes');
    const preferred = parseCustomerImportWorkbook(
      XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
    );
    expect(preferred.sheetName).toBe('Clientes');
    expect(preferred.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'SHEETS_NOT_COMBINED' }),
    );

    const fallback = parseCustomerImportWorkbook(workbookBuffer(rows, 'Base'));
    expect(fallback.sheetName).toBe('Base');
    expect(fallback.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'SHEET_FALLBACK' }),
    );
  });

  it('diagnostica cabeçalho obrigatório ausente, duplicado, coluna desconhecida e linhas inválidas', () => {
    const parsed = parseCustomerImportWorkbook(
      workbookBuffer([
        ['Cod', 'Código', 'CPF/CNPJ', 'UF', 'Extra'],
        ['C1', 'C1', 'inválido', 'RIO GRANDE DO SUL', 'ignorar'],
      ]),
    );
    const codes = parsed.diagnostics.map((item) => item.code);
    expect(codes).toEqual(
      expect.arrayContaining(['DUPLICATE_HEADER', 'REQUIRED_HEADER_MISSING', 'UNKNOWN_COLUMN']),
    );
  });

  it('não executa fórmula e acusa fórmula sem valor calculado', () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Cód', 'Razão Social'],
      ['C1', 'Cliente'],
    ]);
    sheet.A2 = { t: 's', f: '1+1', v: '' };
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Clientes');
    const parsed = parseCustomerImportWorkbook(
      XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
    );
    expect(parsed.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'FORMULA_WITHOUT_VALUE', row: 2 }),
    );
  });

  it('mantém os aliases comerciais explícitos, inclusive INDUSTRIA para IMPLEMENTER', () => {
    expect(customerClassCode(' indústria ')).toBe('IMPLEMENTER');
    expect(customerClassCode('EXPORTAÇÃO')).toBe('EXPORT');
    expect(customerSegmentCode('AUTO-PECAS')).toBe('AUTO_PARTS');
    expect(customerSegmentCode('posto   de serviço')).toBe('SERVICE_STATION');
  });

  it('retorna diagnóstico estável para workbook ilegível', () => {
    const parsed = parseCustomerImportWorkbook(Buffer.from('não é Excel'));
    expect(parsed.effectiveRows).toEqual([]);
    expect(parsed.diagnostics[0]).toMatchObject({ severity: 'ERROR' });
  });

  it('bloqueia limites de abas, linhas, colunas e tamanho de célula', () => {
    const tooManySheets = XLSX.utils.book_new();
    for (let index = 0; index <= 20; index += 1) {
      XLSX.utils.book_append_sheet(
        tooManySheets,
        XLSX.utils.aoa_to_sheet([['Cód', 'Razão Social']]),
        `Aba ${index + 1}`,
      );
    }
    expect(
      parseCustomerImportWorkbook(
        XLSX.write(tooManySheets, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
      ).diagnostics,
    ).toContainEqual(expect.objectContaining({ code: 'TOO_MANY_SHEETS' }));

    const rowsSheet = XLSX.utils.aoa_to_sheet([['Cód', 'Razão Social']]);
    rowsSheet['!ref'] = 'A1:B10002';
    const rowsWorkbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(rowsWorkbook, rowsSheet, 'Clientes');
    expect(
      parseCustomerImportWorkbook(
        XLSX.write(rowsWorkbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
      ).diagnostics,
    ).toContainEqual(expect.objectContaining({ code: 'TOO_MANY_ROWS' }));

    const columnsSheet = XLSX.utils.aoa_to_sheet([['Cód', 'Razão Social']]);
    columnsSheet['!ref'] = `A1:${XLSX.utils.encode_col(100)}2`;
    const columnsWorkbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(columnsWorkbook, columnsSheet, 'Clientes');
    expect(
      parseCustomerImportWorkbook(
        XLSX.write(columnsWorkbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
      ).diagnostics,
    ).toContainEqual(expect.objectContaining({ code: 'TOO_MANY_COLUMNS' }));

    const cellWorkbook = workbookBuffer([
      ['Cód', 'Razão Social'],
      ['C1', 'x'.repeat(10_001)],
    ]);
    expect(parseCustomerImportWorkbook(cellWorkbook).diagnostics).toContainEqual(
      expect.objectContaining({ code: 'CELL_TOO_LARGE', row: 2 }),
    );
  });
});

describe('prévia do arquivo inicial', () => {
  it('reconcilia os totais conhecidos sem gravar e sem expor documentos nas amostras', async () => {
    const file = fs.readFileSync(path.resolve('excel-exemplo/clientes.xlsx'));
    const classification = (code: string) => ({ id: `id-${code}`, code, name: code, active: true });
    const repository = {
      importContext: async () => ({
        customerClasses: ['RESELLER', 'IMPLEMENTER', 'END_CONSUMER', 'EXPORT'].map(classification),
        customerSegments: [
          'AUTO_PARTS',
          'AUTHORIZED',
          'END_CONSUMER',
          'DISTRIBUTOR',
          'FLEET_OWNER',
          'IMPLEMENTER',
          'SERVICE_STATION',
          'EXPORT',
        ].map(classification),
        customers: [],
      }),
    } as unknown as CustomersRepository;

    const result = await new CustomersService(repository).previewImport(
      uploadedSpreadsheet(file, 'clientes.xlsx'),
    );
    const preview = result.data.preview;
    expect(preview).toMatchObject({
      valid: true,
      sourceRowCount: 1_633,
      effectiveRowCount: 1_630,
      createCount: 1_630,
      updateCount: 0,
      unchangedCount: 0,
      duplicateCodeCount: 3,
      duplicateTaxIdCount: 3,
      unclassifiedCount: 6,
    });
    expect(preview.diagnosticCount).toBeGreaterThan(preview.diagnosticsTruncated ? 200 : 0);
    expect(JSON.stringify(preview.changes)).not.toMatch(/\d{11,14}/);
  });

  it('limita a lista de diagnósticos sem perder os totais', async () => {
    const rows: string[][] = [['Cód', 'Razão Social', 'Classe', 'Segmento']];
    for (let index = 1; index <= 205; index += 1)
      rows.push([`C${index}`, `Cliente ${index}`, '', '']);
    const file = workbookBuffer(rows);
    const repository = {
      importContext: async () => ({ customerClasses: [], customerSegments: [], customers: [] }),
    } as unknown as CustomersRepository;
    const preview = (
      await new CustomersService(repository).previewImport(
        uploadedSpreadsheet(file, 'clientes.xlsx'),
      )
    ).data.preview;
    expect(preview).toMatchObject({
      valid: true,
      sourceRowCount: 205,
      effectiveRowCount: 205,
      warningCount: 410,
      diagnosticCount: 410,
      diagnosticsTruncated: true,
    });
    expect(preview.warnings).toHaveLength(200);
  });
});
