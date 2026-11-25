import { inflateRawSync } from 'node:zlib';

import * as XLSX from 'xlsx';

import type { SpreadsheetDiagnostic } from '../../../shared/pricing.js';

export const DEFAULT_SPREADSHEET_LIMITS: SpreadsheetLimits = {
  maxFileBytes: 30 * 1024 * 1024,
  maxExpandedBytes: 150 * 1024 * 1024,
  maxArchiveEntries: 5_000,
  maxSheets: 20,
  maxRowsPerSheet: 10_000,
  maxColumnsPerSheet: 100,
  maxCells: 500_000,
  maxCellTextLength: 10_000,
  maxDiagnostics: 100,
};

export interface SpreadsheetLimits {
  maxFileBytes: number;
  maxExpandedBytes: number;
  maxArchiveEntries: number;
  maxSheets: number;
  maxRowsPerSheet: number;
  maxColumnsPerSheet: number;
  maxCells: number;
  maxCellTextLength: number;
  maxDiagnostics: number;
}

export type SpreadsheetFormat = 'XLS' | 'XLSX' | 'ODS';

export interface WorkbookImageReference {
  path: string;
  sheetName?: string;
  row?: number;
  column?: number;
  frame?: string;
  mimeType?: string;
  data?: Buffer;
}

export interface WorkbookCell {
  rawValue: string | number | boolean | Date | null;
  displayText: string;
  row: number;
  column: number;
  formulaValueOnly: boolean;
  imageReferences: WorkbookImageReference[];
}

export interface WorkbookSheet {
  name: string;
  rows: WorkbookCell[][];
  rowCount: number;
  columnCount: number;
  imageReferences: WorkbookImageReference[];
}

export interface SpreadsheetWorkbook {
  format: SpreadsheetFormat;
  sheets: WorkbookSheet[];
  imageReferences: WorkbookImageReference[];
}

export class WorkbookReadError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly diagnostics: SpreadsheetDiagnostic[] = [{ severity: 'ERROR', code, message }],
  ) {
    super(message);
    this.name = 'WorkbookReadError';
  }
}

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function xmlAttribute(attributes: string, name: string): string | undefined {
  return new RegExp(`${name}=["']([^"']*)["']`, 'i').exec(attributes)?.[1];
}

function decodeXmlText(value: string): string {
  return value
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

function positiveRepeat(attributes: string, name: string): number {
  const value = Number(xmlAttribute(attributes, name) ?? '1');
  return Number.isSafeInteger(value) && value > 0 ? value : 1;
}

function safeImagePath(rawValue: string): string {
  let imagePath: string;
  try {
    imagePath = decodeURIComponent(rawValue).replace(/^\.\//, '');
  } catch {
    throw new WorkbookReadError(
      'IMAGE_REFERENCE_INVALID',
      'A planilha contém uma referência de imagem inválida.',
    );
  }
  if (/^[a-z][a-z\d+.-]*:/i.test(imagePath) || !safeArchivePath(imagePath)) {
    throw new WorkbookReadError(
      'IMAGE_REFERENCE_INVALID',
      'A planilha contém uma referência de imagem externa ou insegura.',
    );
  }
  return imagePath;
}

function odsImageReferences(
  xml: string,
  buffer: Buffer,
  byName: Map<string, ZipEntry>,
  limits: SpreadsheetLimits,
): WorkbookImageReference[] {
  const references: WorkbookImageReference[] = [];
  const bytesByPath = new Map<string, Buffer>();
  const tablePattern = /<table:table\b([^>]*)>([\s\S]*?)<\/table:table>/gi;
  const rowPattern = /<table:table-row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:table-row>)/gi;
  const cellPattern =
    /<table:(table-cell|covered-table-cell)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:\1>)/gi;
  const framePattern = /<draw:frame\b([^>]*)>([\s\S]*?)<\/draw:frame>/gi;
  const imagePattern = /<draw:image\b([^>]*?)(?:\/>|>[\s\S]*?<\/draw:image>)/gi;

  for (const tableMatch of xml.matchAll(tablePattern)) {
    const sheetName = decodeXmlText(xmlAttribute(tableMatch[1] ?? '', 'table:name') ?? '');
    let row = 1;
    for (const rowMatch of (tableMatch[2] ?? '').matchAll(rowPattern)) {
      const rowRepeat = positiveRepeat(rowMatch[1] ?? '', 'table:number-rows-repeated');
      let column = 1;
      for (const cellMatch of (rowMatch[2] ?? '').matchAll(cellPattern)) {
        const columnRepeat = positiveRepeat(cellMatch[2] ?? '', 'table:number-columns-repeated');
        let frameIndex = 0;
        for (const frameMatch of (cellMatch[3] ?? '').matchAll(framePattern)) {
          frameIndex += 1;
          const frame =
            xmlAttribute(frameMatch[1] ?? '', 'draw:name') ??
            `${sheetName}:${row}:${column}:${frameIndex}`;
          for (const imageMatch of (frameMatch[2] ?? '').matchAll(imagePattern)) {
            const imageAttributes = imageMatch[1] ?? '';
            const href = xmlAttribute(imageAttributes, 'xlink:href');
            if (!href) continue;
            const imagePath = safeImagePath(href);
            const entry = byName.get(imagePath);
            const mimeType = xmlAttribute(imageAttributes, 'draw:mime-type');
            let data = bytesByPath.get(imagePath);
            if (!data && entry) {
              data = entryBytes(buffer, entry, limits.maxExpandedBytes);
              bytesByPath.set(imagePath, data);
            }
            references.push({
              path: imagePath,
              sheetName,
              row,
              column,
              frame,
              ...(mimeType ? { mimeType } : {}),
              ...(data ? { data } : {}),
            });
          }
        }
        column += columnRepeat;
      }
      row += rowRepeat;
    }
  }
  return references;
}

const ZIP_LOCAL_SIGNATURE = 0x04034b50;
const ZIP_CENTRAL_SIGNATURE = 0x02014b50;
const ZIP_EOCD_SIGNATURE = 0x06054b50;
const OLE_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const ODS_MIMETYPE = 'application/vnd.oasis.opendocument.spreadsheet';

function archiveError(message: string): never {
  throw new WorkbookReadError('ODS_ARCHIVE_LIMIT_EXCEEDED', message);
}

function invalidSpreadsheet(message: string): never {
  throw new WorkbookReadError('INVALID_SPREADSHEET', message);
}

function safeArchivePath(name: string): boolean {
  const normalized = name.replace(/\\/g, '/');
  const parts = normalized.replace(/\/$/, '').split('/');
  return (
    normalized.length > 0 &&
    !normalized.startsWith('/') &&
    !/^[A-Za-z]:/.test(normalized) &&
    !parts.some((part) => part === '..' || part === '')
  );
}

function zipEntries(buffer: Buffer, limits: SpreadsheetLimits): ZipEntry[] {
  const searchStart = Math.max(0, buffer.length - 65_557);
  let eocd = -1;
  for (let offset = buffer.length - 22; offset >= searchStart; offset -= 1) {
    if (buffer.readUInt32LE(offset) === ZIP_EOCD_SIGNATURE) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) invalidSpreadsheet('O contêiner ZIP da planilha está corrompido.');
  const disk = buffer.readUInt16LE(eocd + 4);
  const centralDisk = buffer.readUInt16LE(eocd + 6);
  const entryCount = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (disk !== 0 || centralDisk !== 0 || entryCount === 0xffff || centralOffset === 0xffffffff) {
    archiveError('A planilha usa uma estrutura ZIP não suportada ou acima dos limites permitidos.');
  }
  if (entryCount > limits.maxArchiveEntries) {
    archiveError(`A planilha excede o limite de ${limits.maxArchiveEntries} entradas compactadas.`);
  }
  if (centralOffset + centralSize > buffer.length) {
    invalidSpreadsheet('O diretório do contêiner ZIP está corrompido.');
  }

  const entries: ZipEntry[] = [];
  const entryNames = new Set<string>();
  let offset = centralOffset;
  let expandedBytes = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== ZIP_CENTRAL_SIGNATURE) {
      invalidSpreadsheet('Uma entrada do contêiner ZIP está corrompida.');
    }
    const method = buffer.readUInt16LE(offset + 10);
    const flags = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const end = offset + 46 + nameLength + extraLength + commentLength;
    if (end > buffer.length) invalidSpreadsheet('Uma entrada do contêiner ZIP está truncada.');
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    if (!safeArchivePath(name)) {
      throw new WorkbookReadError(
        'INVALID_SPREADSHEET_SIGNATURE',
        'A planilha contém um caminho interno inseguro.',
      );
    }
    if ((flags & 0x1) !== 0) invalidSpreadsheet('Planilhas protegidas por senha não são aceitas.');
    if (entryNames.has(name)) invalidSpreadsheet(`A entrada ${name} está duplicada no arquivo.`);
    entryNames.add(name);
    expandedBytes += uncompressedSize;
    if (expandedBytes > limits.maxExpandedBytes) {
      archiveError(
        `O conteúdo expandido excede o limite de ${Math.floor(limits.maxExpandedBytes / 1024 / 1024)} MB.`,
      );
    }
    if (![0, 8].includes(method)) invalidSpreadsheet('A planilha usa compactação não suportada.');
    entries.push({ name, method, compressedSize, uncompressedSize, localHeaderOffset });
    offset = end;
  }
  return entries;
}

function entryBytes(buffer: Buffer, entry: ZipEntry, maximum: number): Buffer {
  const offset = entry.localHeaderOffset;
  if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== ZIP_LOCAL_SIGNATURE) {
    invalidSpreadsheet(`A entrada ${entry.name} está corrompida.`);
  }
  const nameLength = buffer.readUInt16LE(offset + 26);
  const extraLength = buffer.readUInt16LE(offset + 28);
  const start = offset + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (end > buffer.length || entry.uncompressedSize > maximum) {
    archiveError(`A entrada ${entry.name} excede o limite permitido.`);
  }
  const compressed = buffer.subarray(start, end);
  try {
    const output =
      entry.method === 0
        ? Buffer.from(compressed)
        : inflateRawSync(compressed, { maxOutputLength: maximum });
    if (output.length !== entry.uncompressedSize) {
      invalidSpreadsheet(`A entrada ${entry.name} possui tamanho inconsistente.`);
    }
    return output;
  } catch (error) {
    if (error instanceof WorkbookReadError) throw error;
    invalidSpreadsheet(`Não foi possível ler a entrada ${entry.name}.`);
  }
}

function archiveFormat(
  buffer: Buffer,
  entries: ZipEntry[],
  limits: SpreadsheetLimits,
): { format: 'XLSX' | 'ODS'; imageReferences: WorkbookImageReference[] } {
  const byName = new Map(entries.map((entry) => [entry.name, entry]));
  const mimetype = byName.get('mimetype');
  if (mimetype) {
    const actual = entryBytes(buffer, mimetype, 512).toString('utf8').trim();
    if (actual !== ODS_MIMETYPE) {
      throw new WorkbookReadError(
        'INVALID_SPREADSHEET_SIGNATURE',
        'O mimetype interno não corresponde a uma planilha ODS.',
      );
    }
    const content = byName.get('content.xml');
    if (!content) invalidSpreadsheet('A planilha ODS não possui content.xml.');
    const xml = entryBytes(buffer, content, limits.maxExpandedBytes).toString('utf8');
    if (!/<office:document-content\b/.test(xml)) {
      invalidSpreadsheet('O content.xml da planilha ODS é inválido.');
    }
    const imageReferences = odsImageReferences(xml, buffer, byName, limits);
    return { format: 'ODS', imageReferences };
  }
  if (!byName.has('[Content_Types].xml') || !byName.has('xl/workbook.xml')) {
    throw new WorkbookReadError(
      'INVALID_SPREADSHEET_SIGNATURE',
      'O conteúdo do arquivo não corresponde a uma planilha XLSX ou ODS.',
    );
  }
  return {
    format: 'XLSX',
    imageReferences: entries
      .filter((entry) => /^xl\/media\//i.test(entry.name) && !entry.name.endsWith('/'))
      .map((entry) => ({ path: entry.name })),
  };
}

function detectFormat(
  buffer: Buffer,
  limits: SpreadsheetLimits,
): { format: SpreadsheetFormat; imageReferences: WorkbookImageReference[] } {
  if (buffer.length === 0) throw new WorkbookReadError('EMPTY_WORKBOOK', 'A planilha está vazia.');
  if (buffer.length > limits.maxFileBytes) {
    throw new WorkbookReadError(
      'SPREADSHEET_TOO_LARGE',
      `A planilha deve ter no máximo ${Math.floor(limits.maxFileBytes / 1024 / 1024)} MB.`,
    );
  }
  if (buffer.subarray(0, OLE_SIGNATURE.length).equals(OLE_SIGNATURE)) {
    return { format: 'XLS', imageReferences: [] };
  }
  if (buffer.length >= 4 && buffer.readUInt32LE(0) === ZIP_LOCAL_SIGNATURE) {
    const entries = zipEntries(buffer, limits);
    return archiveFormat(buffer, entries, limits);
  }
  throw new WorkbookReadError(
    'INVALID_SPREADSHEET_SIGNATURE',
    'A assinatura do arquivo não corresponde a XLS, XLSX ou ODS.',
  );
}

export function validateSpreadsheetContainer(
  buffer: Buffer,
  overrides: Partial<SpreadsheetLimits> = {},
): { format: SpreadsheetFormat; imageReferences: WorkbookImageReference[] } {
  return detectFormat(buffer, { ...DEFAULT_SPREADSHEET_LIMITS, ...overrides });
}

function rawCellValue(value: unknown): WorkbookCell['rawValue'] {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value instanceof Date
  ) {
    return value;
  }
  return null;
}

export function readSpreadsheetWorkbook(
  buffer: Buffer,
  overrides: Partial<SpreadsheetLimits> = {},
): SpreadsheetWorkbook {
  const limits = { ...DEFAULT_SPREADSHEET_LIMITS, ...overrides };
  const detected = detectFormat(buffer, limits);
  try {
    const workbook = XLSX.read(buffer, {
      type: 'buffer',
      raw: true,
      cellFormula: true,
      cellHTML: false,
      cellNF: true,
      cellText: true,
      bookVBA: false,
      bookFiles: false,
    });
    if (workbook.SheetNames.length === 0) {
      throw new WorkbookReadError('EMPTY_WORKBOOK', 'O arquivo não possui planilhas.');
    }
    if (workbook.SheetNames.length > limits.maxSheets) {
      throw new WorkbookReadError(
        'ODS_ARCHIVE_LIMIT_EXCEEDED',
        `A planilha excede o limite de ${limits.maxSheets} abas.`,
      );
    }
    let totalCells = 0;
    const sheets = workbook.SheetNames.map((name): WorkbookSheet => {
      const source = workbook.Sheets[name];
      if (!source?.['!ref'])
        return { name, rows: [], rowCount: 0, columnCount: 0, imageReferences: [] };
      const range = XLSX.utils.decode_range(source['!ref']);
      const rowCount = range.e.r - range.s.r + 1;
      const columnCount = range.e.c - range.s.c + 1;
      totalCells += rowCount * columnCount;
      if (rowCount > limits.maxRowsPerSheet) {
        throw new WorkbookReadError(
          'ODS_ARCHIVE_LIMIT_EXCEEDED',
          `A aba ${name} excede o limite de ${limits.maxRowsPerSheet} linhas.`,
        );
      }
      if (columnCount > limits.maxColumnsPerSheet) {
        throw new WorkbookReadError(
          'ODS_ARCHIVE_LIMIT_EXCEEDED',
          `A aba ${name} excede o limite de ${limits.maxColumnsPerSheet} colunas.`,
        );
      }
      if (totalCells > limits.maxCells) {
        throw new WorkbookReadError(
          'ODS_ARCHIVE_LIMIT_EXCEEDED',
          `A planilha excede o limite de ${limits.maxCells} células.`,
        );
      }
      const rows: WorkbookCell[][] = [];
      for (let row = range.s.r; row <= range.e.r; row += 1) {
        const cells: WorkbookCell[] = [];
        for (let column = range.s.c; column <= range.e.c; column += 1) {
          const cell = source[XLSX.utils.encode_cell({ r: row, c: column })] as
            XLSX.CellObject | undefined;
          const displayText = cell ? String(cell.w ?? XLSX.utils.format_cell(cell)) : '';
          if (displayText.length > limits.maxCellTextLength) {
            throw new WorkbookReadError(
              'ODS_ARCHIVE_LIMIT_EXCEEDED',
              `A célula ${XLSX.utils.encode_cell({ r: row, c: column })} da aba ${name} excede o limite de texto.`,
            );
          }
          cells[column] = {
            rawValue: rawCellValue(cell?.v),
            displayText,
            row: row + 1,
            column: column + 1,
            formulaValueOnly: Boolean(cell?.f),
            imageReferences: [],
          };
        }
        rows[row] = cells;
      }
      return { name, rows, rowCount, columnCount, imageReferences: [] };
    });
    return { format: detected.format, sheets, imageReferences: detected.imageReferences };
  } catch (error) {
    if (error instanceof WorkbookReadError) throw error;
    throw new WorkbookReadError(
      'INVALID_SPREADSHEET',
      'Não foi possível ler a planilha. Verifique se ela não está corrompida ou protegida.',
    );
  }
}
