import JSZip from 'jszip';
import * as XLSX from 'xlsx';

type FlatFormat = 'xls' | 'xlsx';

function workbook(rows: unknown[][], bookType: FlatFormat | 'ods', sheetName = 'Dados'): Buffer {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), sheetName);
  return Buffer.from(XLSX.write(book, { type: 'buffer', bookType }) as Uint8Array);
}

export function sanitizedFlatPriceList(format: FlatFormat): Buffer {
  return workbook(
    [
      ['Código', 'Descrição', 'Valor Mínimo', 'Valor Normal'],
      ['FIX-001', 'Componente sanitizado', 10, 20],
    ],
    format,
  );
}

function commercialRows(duplicate = false): unknown[][] {
  return [
    ['Catálogo sintético'],
    ['', 'IPI', 'ICMS', 'PIS/COFINS'],
    [],
    ['', '3,25%', '12%', '9,25%', 'Preço Unitário'],
    ['Imagem', 'Código', 'Descrição', 'Referência', 'Informações Técnicas'],
    ['', '702182', 'Produto sanitizado A', 'REF-A', 'Dados técnicos', 3.25, 12, 9.25, 100],
    ['', 'FIX-ZERO', 'Produto sanitizado B', 'REF-B', '', 0, 0, 0, 0],
    ...(duplicate
      ? [['', '702182', 'Duplicata intencional', 'REF-DUP', 'Fixture de erro', 3.25, 12, 9.25, 1]]
      : []),
  ];
}

export function sanitizedCommercialCatalog(options: { duplicate702182?: boolean } = {}): Buffer {
  return workbook(commercialRows(options.duplicate702182), 'ods', 'Nome não autoritativo');
}

export async function sanitizedImageContainer(
  options: {
    externalReference?: boolean;
    zipSlip?: boolean;
    expandedTextBytes?: number;
  } = {},
): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('mimetype', 'application/vnd.oasis.opendocument.spreadsheet', {
    compression: 'STORE',
  });
  const href = options.externalReference
    ? 'https://example.invalid/photo.png'
    : 'Pictures/photo.png';
  zip.file(
    'content.xml',
    `<office:document-content>${'x'.repeat(options.expandedTextBytes ?? 0)}<table:table table:name="Catálogo"><table:table-row><table:table-cell><draw:frame draw:name="Foto PNG"><draw:image xlink:href="${href}" draw:mime-type="image/png"/></draw:frame><draw:frame draw:name="Foto repetida"><draw:image xlink:href="${href}" draw:mime-type="image/png"/><draw:image xlink:href="Pictures/photo.emf" draw:mime-type="image/x-emf"/></draw:frame></table:table-cell></table:table-row></table:table></office:document-content>`,
  );
  if (!options.externalReference) zip.file('Pictures/photo.png', Buffer.from('png-sanitizado'));
  zip.file('Pictures/photo.emf', Buffer.from('emf-sanitizado'));
  if (options.zipSlip) zip.file('C:/escape.png', Buffer.from('nao-extrair'));
  return Buffer.from(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
}

export const corruptedSpreadsheet = Buffer.from('conteudo-corrompido-e-sanitizado');
