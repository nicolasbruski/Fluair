import type {
  PriceListImportProfile,
  PriceListTypeCode,
  SpreadsheetDiagnostic,
  SpreadsheetFormatCode,
} from '../../../shared/pricing.js';
import type { TaxComponentCode, TaxCalculationMode } from '../../../shared/tax-components.js';
import {
  readSpreadsheetWorkbook,
  WorkbookReadError,
  type SpreadsheetWorkbook,
  type WorkbookImageReference,
  type WorkbookSheet,
} from './spreadsheet-workbook.js';

export type SpreadsheetRow = unknown[];

export interface ProcessItem {
  lineNumber: number;
  operation: string;
  condition: string;
  code: string;
  description: string;
  quantity: number;
  unit: string;
}

export interface ProcessSheet {
  kitCode: string;
  kitDescription: string;
  kitReference: string | null;
  items: ProcessItem[];
}

export interface KitComponentListItemInput {
  code: string;
  description: string;
  minimumPrice: number;
  normalPrice: number;
  pisRate: number;
  cofinsRate: number;
  ipiRate: number;
  ipiIncluded: false;
  icmsRate: number;
  sourceRow: number;
  rawData: Array<string | number | boolean | null>;
}

export type MatrixItemInput = KitComponentListItemInput;

export interface StandaloneProductListItemInput {
  code: string;
  description: string;
  reference: string;
  unitPrice: number;
  pisRate: number;
  cofinsRate: number;
  ipiRate: number;
  ipiIncluded: false;
  icmsRate: number;
  sourceRow: number;
  rawData: Array<string | number | boolean | null>;
  technicalInformation?: string | null;
  commerciallyAvailable?: boolean;
  sourceImageReferences?: WorkbookImageReference[];
  taxComponents?: ParsedTaxComponent[];
}

export interface ParsedTaxComponent {
  code: TaxComponentCode;
  calculationMode: TaxCalculationMode;
  rate: number | null;
  sourceUnitAmount: number | null;
  sourceTaxBase: number | null;
  includedInPrice: boolean;
  sourceLabel: string | null;
  sourceColumn: number | null;
  displayOrder: number;
}

export type PriceListItemInput = KitComponentListItemInput | StandaloneProductListItemInput;

export interface ParsedPriceListWorkbook<TItem extends PriceListItemInput = PriceListItemInput> {
  type: PriceListTypeCode;
  items: TItem[];
  warnings: SpreadsheetDiagnostic[];
  profile?: PriceListImportProfile;
  sheetName?: string;
  format?: SpreadsheetFormatCode;
  diagnosticsTruncated?: boolean;
  diagnosticTotal?: number;
  imageReferences?: WorkbookImageReference[];
  sourceRowCount?: number;
  effectiveRowCount?: number;
  skippedRowCount?: number;
  recognizedColumns?: string[];
  ignoredColumns?: string[];
}

export class SpreadsheetError extends Error {
  public readonly diagnosticsTruncated: boolean;
  public readonly diagnosticTotal: number;

  constructor(
    public readonly code: string,
    message: string,
    diagnostics: SpreadsheetDiagnostic[] = [{ severity: 'ERROR', code, message }],
    public readonly analysis?: Partial<ParsedPriceListWorkbook>,
  ) {
    super(message);
    this.name = 'SpreadsheetError';
    this.diagnosticTotal = diagnostics.length;
    this.diagnosticsTruncated = diagnostics.length > 100;
    this.diagnostics = diagnostics.slice(0, 100);
  }

  public readonly diagnostics: SpreadsheetDiagnostic[];
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (value instanceof Date) return value.toISOString();
  return '';
}

function normalized(value: unknown): string {
  return cellText(value)
    .replace(/\n/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function compact(value: unknown): string {
  return normalized(value).replace(/[\s.]/g, '');
}

export function numericValue(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  let text = cellText(value).replace(/R\$/gi, '').replace(/\s/g, '').trim();
  if (!text) return 0;
  const comma = text.lastIndexOf(',');
  const dot = text.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    text = comma > dot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (comma >= 0) {
    text = text.replace(',', '.');
  }
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : 0;
}

function workbookError(error: unknown): never {
  if (error instanceof SpreadsheetError) throw error;
  if (error instanceof WorkbookReadError) {
    throw new SpreadsheetError(error.code, error.message, error.diagnostics);
  }
  throw new SpreadsheetError(
    'INVALID_SPREADSHEET',
    'Não foi possível ler a planilha. Verifique se ela não está corrompida ou protegida.',
  );
}

function sheetRows(sheet: WorkbookSheet, raw = true): SpreadsheetRow[] {
  return sheet.rows.map((row) =>
    row.map((cell) => (raw ? (cell?.rawValue ?? '') : (cell?.displayText ?? ''))),
  );
}

function readWorkbook(buffer: Buffer): SpreadsheetWorkbook {
  try {
    return readSpreadsheetWorkbook(buffer);
  } catch (error) {
    workbookError(error);
  }
}

function rows(buffer: Buffer, raw = true): SpreadsheetRow[] {
  const workbook = readWorkbook(buffer);
  const sheet = workbook.sheets[0];
  if (!sheet || sheet.rowCount === 0) {
    throw new SpreadsheetError('EMPTY_WORKBOOK', 'A primeira planilha está vazia.');
  }
  return sheetRows(sheet, raw);
}

function safeRawRow(row: SpreadsheetRow): Array<string | number | boolean | null> {
  return row.map((value) => {
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    )
      return value;
    if (value === undefined) return null;
    return cellText(value);
  });
}

export function parseProcessWorkbook(buffer: Buffer): ProcessSheet {
  const source = rows(buffer);
  let headerRow = -1;
  let kitCode = '';
  let kitDescription = '';
  let kitReference: string | null = null;
  let operationColumn = 0;
  let conditionColumn = 1;
  let codeColumn = 2;
  let descriptionColumn = 3;
  let quantityColumn = 5;
  let unitColumn = 6;

  for (let index = 0; index < source.length; index += 1) {
    const row = source[index] ?? [];
    if (!kitReference) {
      for (let column = 0; column < row.length; column += 1) {
        const value = cellText(row[column]).replace(/\n/g, ' ').trim();
        const label = normalized(value);
        if (!/^(?:(?:cod|codigo)\.?\s*(?:da\s*)?)?referencia\b/.test(label)) continue;

        const inlineValue = value
          .replace(/^(?:(?:c[oó]d(?:igo)?\.?\s*(?:da\s*)?)?refer[eê]ncia)\s*[:-]?\s*/i, '')
          .trim();
        const adjacentValue = row
          .slice(column + 1)
          .map((candidate) => cellText(candidate).replace(/\n/g, ' ').trim())
          .find(Boolean);
        const reference = (inlineValue || adjacentValue || '').replace(/\s+/g, ' ').slice(0, 120);
        if (reference) kitReference = reference;
        break;
      }
    }
    if (index < 8) {
      const joined = row.map((value) => cellText(value).replace(/\n/g, ' ').trim()).join(' ');
      const codeMatch = joined
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .match(/cod\.?\s*interno:?\s*(\d+)/i);
      if (codeMatch?.[1] && !kitCode) kitCode = codeMatch[1];
      const descriptionMatch = joined
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .match(/descricao:?\s*(.+?)(?=\s+(?:(?:cod|codigo)\.?\s*(?:da\s*)?)?referencia\b|$)/i);
      if (descriptionMatch?.[1] && !kitDescription) {
        kitDescription = descriptionMatch[1].trim().replace(/\s+/g, ' ').slice(0, 255);
      }
    }

    const productHeader = row.findIndex((value) => {
      const candidate = compact(value);
      return candidate.includes('codproduto') || candidate.includes('codigoproduto');
    });
    if (productHeader < 0) continue;
    headerRow = index;
    codeColumn = productHeader;
    row.forEach((value, column) => {
      const header = normalized(value);
      if (header.includes('ope')) operationColumn = column;
      else if (header.includes('condic')) conditionColumn = column;
      else if ((header.includes('cod') || header.includes('cód')) && header.includes('prod'))
        codeColumn = column;
      else if (header.includes('desc')) descriptionColumn = column;
      else if (header.includes('qtde') || header === 'quantidade') quantityColumn = column;
      else if (header === 'um' || header === 'um.') unitColumn = column;
    });
    break;
  }

  if (headerRow < 0) {
    throw new SpreadsheetError(
      'PROCESS_HEADER_NOT_FOUND',
      'Não foi encontrado o cabeçalho de produtos da folha Korp.',
    );
  }
  if (!kitCode) {
    throw new SpreadsheetError('KIT_CODE_NOT_FOUND', 'Não foi encontrado o código interno do kit.');
  }
  if (!kitDescription) kitDescription = `Kit ${kitCode}`;

  const items: ProcessItem[] = [];
  for (let index = headerRow + 1; index < source.length; index += 1) {
    const row = source[index] ?? [];
    const code = cellText(row[codeColumn]).replace(/\n/g, '').trim();
    if (!/^\d{5,7}$/.test(code)) continue;
    const quantity = numericValue(row[quantityColumn]) || 1;
    items.push({
      lineNumber: items.length + 1,
      operation: cellText(row[operationColumn]).replace(/\n/g, '').trim() || '001',
      condition: cellText(row[conditionColumn]).replace(/\n/g, '').trim() || 'P',
      code,
      description: cellText(row[descriptionColumn]).replace(/\n/g, ' ').trim().slice(0, 255),
      quantity,
      unit: cellText(row[unitColumn]).replace(/\n/g, '').trim().slice(0, 30) || 'UNID',
    });
  }
  if (items.length === 0) {
    throw new SpreadsheetError(
      'PROCESS_ITEMS_NOT_FOUND',
      'Nenhum produto válido foi encontrado na folha Korp.',
    );
  }
  return { kitCode, kitDescription, kitReference, items };
}

interface HeaderColumns {
  headerRow: number;
  code: number;
  description: number;
}

interface KitHeaderColumns extends HeaderColumns {
  minimumPrice: number;
  normalPrice: number;
  pisRate: number | null;
  cofinsRate: number | null;
  ipiRate: number | null;
  icmsRate: number | null;
}

interface StandaloneHeaderColumns extends HeaderColumns {
  reference: number;
  unitPrice: number;
  pisRate: number | null;
  cofinsRate: number | null;
  ipiRate: number;
  icmsRate: number | null;
}

function isCodeHeader(value: unknown): boolean {
  const header = compact(value);
  return ['cod', 'codigo', 'codproduto', 'codigoproduto', 'coditem', 'codigoitem'].includes(header);
}

function isDescriptionHeader(value: unknown): boolean {
  return compact(value).startsWith('desc');
}

function isMinimumHeader(value: unknown): boolean {
  const header = normalized(value);
  return (
    header.includes('minima') ||
    header.includes('minimo') ||
    header.includes('diferenciada') ||
    compact(value) === 'tabdif'
  );
}

function isNormalHeader(value: unknown): boolean {
  const header = normalized(value);
  return header.includes('normal') || header.includes('padrao') || header.includes('maximo');
}

function findColumn(row: SpreadsheetRow, predicate: (value: unknown) => boolean): number {
  return row.findIndex(predicate);
}

function optionalTaxColumn(
  row: SpreadsheetRow,
  tax: 'pis' | 'cofins' | 'ipi' | 'icms',
): number | null {
  const column = findColumn(row, (value) => {
    const header = compact(value);
    return tax === 'pis' ? header === tax : header.includes(tax);
  });
  return column >= 0 ? column : null;
}

function findKitHeader(source: SpreadsheetRow[]): KitHeaderColumns | null {
  for (let headerRow = 0; headerRow < source.length; headerRow += 1) {
    const row = source[headerRow] ?? [];
    const minimumPrice = findColumn(row, isMinimumHeader);
    const normalPrice = findColumn(row, isNormalHeader);
    if (minimumPrice < 0 || normalPrice < 0) continue;
    const explicitCode = findColumn(row, isCodeHeader);
    const explicitDescription = findColumn(row, isDescriptionHeader);
    const code = explicitCode >= 0 ? explicitCode : minimumPrice - 2;
    const description = explicitDescription >= 0 ? explicitDescription : minimumPrice - 1;
    if (code >= 0 && description >= 0)
      return {
        headerRow,
        code,
        description,
        minimumPrice,
        normalPrice,
        pisRate: optionalTaxColumn(row, 'pis'),
        cofinsRate: optionalTaxColumn(row, 'cofins'),
        ipiRate: optionalTaxColumn(row, 'ipi'),
        icmsRate: optionalTaxColumn(row, 'icms'),
      };
  }
  return null;
}

function findStandaloneHeader(source: SpreadsheetRow[]): StandaloneHeaderColumns | null {
  for (let headerRow = 0; headerRow < source.length; headerRow += 1) {
    const row = source[headerRow] ?? [];
    const code = findColumn(row, isCodeHeader);
    const description = findColumn(row, isDescriptionHeader);
    const reference = findColumn(row, (value) => {
      const header = compact(value);
      return header === 'referencia' || header === 'ref';
    });
    const ipiRate = findColumn(row, (value) => compact(value).includes('ipi'));
    const pisColumn = findColumn(row, (value) => compact(value) === 'pis');
    const cofinsColumn = findColumn(row, (value) => compact(value).includes('cofins'));
    const icmsColumn = findColumn(row, (value) => compact(value).includes('icms'));
    const unitPrice = findColumn(row, (value) => {
      const header = compact(value);
      return ['valor', 'preco', 'valorunitario', 'precounitario'].includes(header);
    });
    if ([code, description, reference, unitPrice, ipiRate].every((column) => column >= 0)) {
      return {
        headerRow,
        code,
        description,
        reference,
        unitPrice,
        pisRate: pisColumn >= 0 ? pisColumn : null,
        cofinsRate: cofinsColumn >= 0 ? cofinsColumn : null,
        ipiRate,
        icmsRate: icmsColumn >= 0 ? icmsColumn : null,
      };
    }
  }
  return null;
}

function cleanedCode(value: unknown): string {
  return cellText(value)
    .replace(/[\r\n]+/g, '')
    .trim();
}

function cleanedText(value: unknown, maximum: number): string {
  return cellText(value)
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maximum);
}

function rowIsEmpty(row: SpreadsheetRow): boolean {
  return row.every((value) => cellText(value).trim() === '');
}

function strictNumericValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let text = cellText(value).replace(/R\$/gi, '').replace(/%/g, '').replace(/\s/g, '').trim();
  if (!text) return null;
  const comma = text.lastIndexOf(',');
  const dot = text.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    text = comma > dot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (comma >= 0) {
    text = text.replace(',', '.');
  }
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function errorDiagnostic(
  code: string,
  message: string,
  row: number,
  column: number,
  field: string,
): SpreadsheetDiagnostic {
  return { severity: 'ERROR', code, message, row, column: column + 1, field };
}

function validateCode(
  value: unknown,
  row: number,
  column: number,
  codes: Set<string>,
  errors: SpreadsheetDiagnostic[],
  skipInvalidRows: boolean,
): string | null {
  const code = cleanedCode(value);
  if (!code || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,31}$/.test(code)) {
    errors.push(
      errorDiagnostic(
        'INVALID_PRODUCT_CODE',
        'Informe um código de produto válido com até 32 caracteres.',
        row,
        column,
        'productCode',
      ),
    );
    return null;
  }
  if (codes.has(code)) {
    errors.push(
      errorDiagnostic(
        'DUPLICATE_PRODUCT_CODE',
        `O código ${code} aparece mais de uma vez na planilha.`,
        row,
        column,
        'productCode',
      ),
    );
    // Preserve the row for preview totals. The error still prevents confirmation
    // and the database uniqueness constraint remains a final guard.
    return skipInvalidRows ? null : code;
  }
  if (!skipInvalidRows) codes.add(code);
  return code;
}

function validatePrice(
  value: unknown,
  row: number,
  column: number,
  field: string,
  errors: SpreadsheetDiagnostic[],
): number | null {
  const price = strictNumericValue(value);
  if (price === null) {
    errors.push(
      errorDiagnostic('INVALID_PRICE', 'Informe um valor numérico válido.', row, column, field),
    );
    return null;
  }
  if (price < 0) {
    errors.push(
      errorDiagnostic('NEGATIVE_PRICE', 'O valor não pode ser negativo.', row, column, field),
    );
    return null;
  }
  return price;
}

function validateRate(
  value: unknown,
  row: number,
  column: number,
  field: string,
  errors: SpreadsheetDiagnostic[],
): number | null {
  const rate = validatePrice(value, row, column, field, errors);
  if (rate === null) return null;
  if (rate > 100) {
    errors.push(
      errorDiagnostic(
        'INVALID_TAX_RATE',
        'A alíquota deve estar entre 0 e 100.',
        row,
        column,
        field,
      ),
    );
    return null;
  }
  return rate;
}

function throwIfInvalid(
  errors: SpreadsheetDiagnostic[],
  analysis?: Partial<ParsedPriceListWorkbook>,
): void {
  if (errors.length === 0) return;
  const first = errors[0]!;
  throw new SpreadsheetError(
    first.code,
    `${errors.length} erro(s) bloqueiam a importação. ${first.message}`,
    errors,
    analysis,
  );
}

function finishRowValidation(
  errors: SpreadsheetDiagnostic[],
  warnings: SpreadsheetDiagnostic[],
  items: PriceListItemInput[],
  sourceRowCount: number,
  skipInvalidRows: boolean,
): number {
  if (!skipInvalidRows || items.length === 0) {
    throwIfInvalid(errors, {
      items,
      warnings,
      sourceRowCount,
      effectiveRowCount: items.length,
    });
  }
  const skippedRows = new Set(
    warnings.filter(({ code }) => code === 'PRODUCT_ROW_WITHOUT_CODE').map(({ row }) => row),
  );
  for (const error of errors) {
    skippedRows.add(error.row);
    warnings.push({ ...error, severity: 'WARNING', message: `Linha ignorada. ${error.message}` });
  }
  return skippedRows.size;
}

export function parseKitComponentWorkbook(
  buffer: Buffer,
  selectedSheet?: WorkbookSheet,
  skipInvalidRows = false,
): ParsedPriceListWorkbook<KitComponentListItemInput> {
  const source = selectedSheet ? sheetRows(selectedSheet) : rows(buffer);
  const formattedSource = selectedSheet ? sheetRows(selectedSheet, false) : rows(buffer, false);
  const columns = findKitHeader(source);
  if (!columns) {
    throw new SpreadsheetError(
      'KIT_COMPONENT_HEADER_NOT_FOUND',
      'A lista deve possuir código, descrição, valor mínimo e valor normal.',
    );
  }

  const items: KitComponentListItemInput[] = [];
  const warnings: SpreadsheetDiagnostic[] = [];
  const errors: SpreadsheetDiagnostic[] = [];
  const codes = new Set<string>();
  const expectedRates: Partial<Record<'pisRate' | 'cofinsRate' | 'ipiRate' | 'icmsRate', number>> =
    {};
  for (let index = columns.headerRow + 1; index < source.length; index += 1) {
    const row = source[index] ?? [];
    const formattedRow = formattedSource[index] ?? row;
    if (rowIsEmpty(row)) continue;
    const sourceRow = index + 1;
    const code = validateCode(row[columns.code], sourceRow, columns.code, codes, errors, skipInvalidRows);
    const minimumPrice = validatePrice(
      row[columns.minimumPrice],
      sourceRow,
      columns.minimumPrice,
      'minimumPrice',
      errors,
    );
    const normalPrice = validatePrice(
      row[columns.normalPrice],
      sourceRow,
      columns.normalPrice,
      'normalPrice',
      errors,
    );
    const rate = (
      field: 'pisRate' | 'cofinsRate' | 'ipiRate' | 'icmsRate',
      column: number | null,
    ): number | null => {
      if (column === null) return 0;
      const parsed = validateRate(formattedRow[column], sourceRow, column, field, errors);
      if (parsed === null) return null;
      const expected = expectedRates[field];
      if (expected !== undefined && expected !== parsed) {
        errors.push(
          errorDiagnostic(
            'CONFLICTING_KIT_TAX_RATE',
            'As alíquotas de uma lista com estrutura devem ser iguais em todas as linhas.',
            sourceRow,
            column,
            field,
          ),
        );
        if (skipInvalidRows) return null;
      } else if (!skipInvalidRows) {
        expectedRates[field] = parsed;
      }
      return parsed;
    };
    const pisRate = rate('pisRate', columns.pisRate);
    const cofinsRate = rate('cofinsRate', columns.cofinsRate);
    const ipiRate = rate('ipiRate', columns.ipiRate);
    const icmsRate = rate('icmsRate', columns.icmsRate);
    if (
      code === null ||
      minimumPrice === null ||
      normalPrice === null ||
      pisRate === null ||
      cofinsRate === null ||
      ipiRate === null ||
      icmsRate === null
    )
      continue;
    codes.add(code);
    Object.assign(expectedRates, { pisRate, cofinsRate, ipiRate, icmsRate });
    if (minimumPrice > normalPrice) {
      warnings.push({
        severity: 'WARNING',
        code: 'MINIMUM_PRICE_ABOVE_NORMAL',
        message: `O valor mínimo do código ${code} é maior que o valor normal.`,
        row: sourceRow,
        column: columns.minimumPrice + 1,
        field: 'minimumPrice',
      });
    }
    items.push({
      code,
      description: cleanedText(row[columns.description], 255),
      minimumPrice,
      normalPrice,
      pisRate,
      cofinsRate,
      ipiRate,
      ipiIncluded: false,
      icmsRate,
      sourceRow,
      rawData: safeRawRow(row),
    });
  }
  const skippedRowCount = finishRowValidation(errors, warnings, items, source.length, skipInvalidRows);
  if (items.length === 0) {
    throw new SpreadsheetError(
      'PRICE_LIST_ITEMS_NOT_FOUND',
      'Nenhum item válido foi encontrado na lista de componentes.',
    );
  }
  return {
    type: 'KIT_COMPONENT',
    items,
    warnings,
    ...(skipInvalidRows ? { skippedRowCount } : {}),
    sourceRowCount: source.length,
    effectiveRowCount: items.length,
  };
}

export function parseStandaloneProductWorkbook(
  buffer: Buffer,
  selectedSheet?: WorkbookSheet,
  skipInvalidRows = false,
): ParsedPriceListWorkbook<StandaloneProductListItemInput> {
  const source = selectedSheet ? sheetRows(selectedSheet) : rows(buffer);
  // O Excel armazena 3,25% como 0,0325. As células formatadas preservam a
  // escala percentual, enquanto `source` continua alimentando o rawData.
  const formattedSource = selectedSheet ? sheetRows(selectedSheet, false) : rows(buffer, false);
  const columns = findStandaloneHeader(source);
  if (!columns) {
    throw new SpreadsheetError(
      'STANDALONE_PRODUCT_HEADER_NOT_FOUND',
      'A lista deve possuir código, descrição, referência, valor e IPI.',
    );
  }

  const items: StandaloneProductListItemInput[] = [];
  const warnings: SpreadsheetDiagnostic[] = [];
  const errors: SpreadsheetDiagnostic[] = [];
  const codes = new Set<string>();
  for (let index = columns.headerRow + 1; index < source.length; index += 1) {
    const row = source[index] ?? [];
    const formattedRow = formattedSource[index] ?? [];
    if (rowIsEmpty(row)) continue;
    const sourceRow = index + 1;
    const code = validateCode(row[columns.code], sourceRow, columns.code, codes, errors, skipInvalidRows);
    const unitPrice = validatePrice(
      row[columns.unitPrice],
      sourceRow,
      columns.unitPrice,
      'unitPrice',
      errors,
    );
    const ipiRate = validateRate(
      formattedRow[columns.ipiRate],
      sourceRow,
      columns.ipiRate,
      'ipiRate',
      errors,
    );
    const pisRate =
      columns.pisRate === null
        ? 0
        : validateRate(
            formattedRow[columns.pisRate],
            sourceRow,
            columns.pisRate,
            'pisRate',
            errors,
          );
    const cofinsRate =
      columns.cofinsRate === null
        ? 0
        : validateRate(
            formattedRow[columns.cofinsRate],
            sourceRow,
            columns.cofinsRate,
            'cofinsRate',
            errors,
          );
    const icmsRate =
      columns.icmsRate === null
        ? 0
        : validateRate(
            formattedRow[columns.icmsRate],
            sourceRow,
            columns.icmsRate,
            'icmsRate',
            errors,
          );
    if (
      code === null ||
      unitPrice === null ||
      pisRate === null ||
      cofinsRate === null ||
      ipiRate === null ||
      icmsRate === null
    )
      continue;
    codes.add(code);
    items.push({
      code,
      description: cleanedText(row[columns.description], 255),
      reference: cleanedText(row[columns.reference], 120),
      unitPrice,
      pisRate,
      cofinsRate,
      ipiRate,
      ipiIncluded: false,
      icmsRate,
      sourceRow,
      rawData: safeRawRow(row),
    });
  }
  const skippedRowCount = finishRowValidation(errors, warnings, items, source.length, skipInvalidRows);
  if (items.length === 0) {
    throw new SpreadsheetError(
      'PRICE_LIST_ITEMS_NOT_FOUND',
      'Nenhum item válido foi encontrado na lista de produtos avulsos.',
    );
  }
  return {
    type: 'STANDALONE_PRODUCT',
    items,
    warnings,
    ...(skipInvalidRows ? { skippedRowCount } : {}),
    sourceRowCount: source.length,
    effectiveRowCount: items.length,
  };
}

interface CommercialHeaderColumns extends HeaderColumns {
  image: number | null;
  reference: number;
  technicalInformation: number;
  ipiAmount: number;
  icmsAmount: number;
  pisCofinsAmount: number;
  unitPrice: number;
  ipiRate: number | null;
  icmsRate: number | null;
  pisCofinsRate: number | null;
}

function rateAboveHeader(
  source: SpreadsheetRow[],
  formatted: SpreadsheetRow[],
  headerRow: number,
  label: (value: unknown) => boolean,
): number | null {
  for (let rowIndex = 0; rowIndex < headerRow; rowIndex += 1) {
    const row = source[rowIndex] ?? [];
    const column = row.findIndex(label);
    if (column < 0) continue;
    for (let candidate = headerRow - 1; candidate > rowIndex; candidate -= 1) {
      const value = strictNumericValue((formatted[candidate] ?? [])[column]);
      if (value !== null && value >= 0 && value <= 100) return value;
    }
  }
  return null;
}

function findCommercialHeader(
  source: SpreadsheetRow[],
  formatted: SpreadsheetRow[],
): CommercialHeaderColumns | null {
  for (let headerRow = 0; headerRow < source.length; headerRow += 1) {
    const row = source[headerRow] ?? [];
    for (let code = 0; code < row.length; code += 1) {
      if (!isCodeHeader(row[code])) continue;
      if (
        !isDescriptionHeader(row[code + 1]) ||
        !['referencia', 'ref'].includes(compact(row[code + 2])) ||
        !compact(row[code + 3]).startsWith('informacoestecn')
      ) {
        continue;
      }
      const hasPriceLabel = source
        .slice(0, headerRow)
        .some((candidate) => candidate.some((value) => compact(value) === 'precounitario'));
      if (!hasPriceLabel) continue;
      const ipiRate = rateAboveHeader(
        source,
        formatted,
        headerRow,
        (value) => compact(value) === 'ipi',
      );
      const icmsRate = rateAboveHeader(
        source,
        formatted,
        headerRow,
        (value) => compact(value) === 'icms',
      );
      const pisCofinsRate = rateAboveHeader(
        source,
        formatted,
        headerRow,
        (value) => compact(value).replace('/', '') === 'piscofins',
      );
      return {
        headerRow,
        image: code > 0 && compact(row[code - 1]) === 'imagem' ? code - 1 : null,
        code,
        description: code + 1,
        reference: code + 2,
        technicalInformation: code + 3,
        ipiAmount: code + 4,
        icmsAmount: code + 5,
        pisCofinsAmount: code + 6,
        unitPrice: code + 7,
        ipiRate,
        icmsRate,
        pisCofinsRate,
      };
    }
  }
  return null;
}

function warningDiagnostic(
  code: string,
  message: string,
  sheet: string,
  row?: number,
  column?: number,
  field?: string,
): SpreadsheetDiagnostic {
  return {
    severity: 'WARNING',
    code,
    message,
    sheet,
    ...(row === undefined ? {} : { row }),
    ...(column === undefined ? {} : { column }),
    ...(field === undefined ? {} : { field }),
  };
}

export function parseCommercialCatalogWorkbook(
  buffer: Buffer,
  selectedSheet?: WorkbookSheet,
  selectedWorkbook?: SpreadsheetWorkbook,
  skipInvalidRows = false,
): ParsedPriceListWorkbook<StandaloneProductListItemInput> {
  const workbook = selectedWorkbook ?? readWorkbook(buffer);
  const sheet = selectedSheet ?? workbook.sheets[0];
  if (!sheet) throw new SpreadsheetError('EMPTY_WORKBOOK', 'O arquivo não possui planilhas.');
  const source = sheetRows(sheet);
  const formatted = sheetRows(sheet, false);
  const columns = findCommercialHeader(source, formatted);
  if (!columns) {
    throw new SpreadsheetError(
      'REQUIRED_HEADER_NOT_FOUND',
      'O catálogo comercial não possui todos os cabeçalhos e alíquotas obrigatórios.',
    );
  }
  if (columns.ipiRate === null || columns.icmsRate === null || columns.pisCofinsRate === null) {
    throw new SpreadsheetError(
      'TAX_RATE_MISSING',
      'O catálogo comercial não possui todas as alíquotas globais obrigatórias.',
      [
        {
          severity: 'ERROR',
          code: 'TAX_RATE_MISSING',
          message: 'Informe as alíquotas globais de IPI, ICMS e PIS/COFINS.',
          sheet: sheet.name,
        },
      ],
    );
  }
  const ipiRate = columns.ipiRate;
  const icmsRate = columns.icmsRate;
  const pisCofinsRate = columns.pisCofinsRate;

  const items: StandaloneProductListItemInput[] = [];
  const errors: SpreadsheetDiagnostic[] = [];
  const warnings: SpreadsheetDiagnostic[] = [];
  const codes = new Set<string>();
  let unknownColumnWarning = false;
  for (let index = columns.headerRow + 1; index < source.length; index += 1) {
    const row = source[index] ?? [];
    if (rowIsEmpty(row)) continue;
    const sourceRow = index + 1;
    const rawCode = cleanedCode(row[columns.code]);
    if (!rawCode) {
      const looksLikeProduct = [
        columns.description,
        columns.reference,
        columns.technicalInformation,
      ].some((column) => cleanedText(row[column], 2).length > 0);
      if (looksLikeProduct) {
        warnings.push(
          warningDiagnostic(
            'PRODUCT_ROW_WITHOUT_CODE',
            'Uma linha com conteúdo de produto foi ignorada porque não possui código.',
            sheet.name,
            sourceRow,
            columns.code + 1,
            'productCode',
          ),
        );
      }
      continue;
    }
    const code = validateCode(row[columns.code], sourceRow, columns.code, codes, errors, skipInvalidRows);
    const unitPrice = validatePrice(
      row[columns.unitPrice],
      sourceRow,
      columns.unitPrice,
      'unitPrice',
      errors,
    );
    const taxAmount = (column: number, field: string): number | null => {
      const amount = validatePrice(row[column], sourceRow, column, field, errors);
      if (amount === null && errors.at(-1)?.code === 'INVALID_PRICE') {
        errors[errors.length - 1] = {
          ...errors[errors.length - 1]!,
          code: 'INVALID_TAX_AMOUNT',
          message: 'Informe um valor monetário de tributo válido.',
          sheet: sheet.name,
        };
      }
      return amount;
    };
    const ipiAmount = taxAmount(columns.ipiAmount, 'taxComponents.IPI.sourceUnitAmount');
    const icmsAmount = taxAmount(columns.icmsAmount, 'taxComponents.ICMS.sourceUnitAmount');
    const pisCofinsAmount = taxAmount(
      columns.pisCofinsAmount,
      'taxComponents.PIS_COFINS.sourceUnitAmount',
    );
    for (const diagnostic of errors) {
      if (diagnostic.row === sourceRow && !diagnostic.sheet) diagnostic.sheet = sheet.name;
    }
    if (
      code === null ||
      unitPrice === null ||
      ipiAmount === null ||
      icmsAmount === null ||
      pisCofinsAmount === null
    ) {
      continue;
    }
    const description = cleanedText(row[columns.description], 255);
    const reference = cleanedText(row[columns.reference], 120);
    if (skipInvalidRows && (!description || !reference)) {
      const field = description ? 'reference' : 'description';
      errors.push(
        errorDiagnostic(
          description ? 'REQUIRED_PRODUCT_REFERENCE' : 'REQUIRED_PRODUCT_DESCRIPTION',
          description ? 'Informe a referência do produto.' : 'Informe a descrição do produto.',
          sourceRow,
          columns[field],
          field,
        ),
      );
      continue;
    }
    codes.add(code);
    const technicalInformation = cleanedText(row[columns.technicalInformation], 5_000) || null;
    if (!technicalInformation) {
      warnings.push(
        warningDiagnostic(
          'TECHNICAL_INFORMATION_MISSING',
          `O produto ${code} não possui informações técnicas.`,
          sheet.name,
          sourceRow,
          columns.technicalInformation + 1,
          'technicalInformation',
        ),
      );
    }
    if (unitPrice === 0) {
      warnings.push(
        warningDiagnostic(
          'ZERO_PRICE_ITEM',
          `O produto ${code} possui preço zero e ficará indisponível para venda.`,
          sheet.name,
          sourceRow,
          columns.unitPrice + 1,
          'unitPrice',
        ),
      );
    }
    const firstRecognized = columns.image ?? columns.code;
    if (!unknownColumnWarning) {
      const unknown = row.findIndex(
        (value, column) =>
          (column < firstRecognized || column > columns.unitPrice) && cellText(value).trim() !== '',
      );
      if (unknown >= 0) {
        unknownColumnWarning = true;
        warnings.push(
          warningDiagnostic(
            'UNKNOWN_COLUMN_IGNORED',
            'Colunas auxiliares fora do bloco reconhecido foram ignoradas.',
            sheet.name,
            sourceRow,
            unknown + 1,
          ),
        );
      }
    }
    const component = (
      taxCode: TaxComponentCode,
      rate: number,
      amount: number,
      column: number,
      displayOrder: number,
    ): ParsedTaxComponent => ({
      code: taxCode,
      calculationMode: 'FIXED_SOURCE_UNIT_AMOUNT',
      rate,
      sourceUnitAmount: amount,
      sourceTaxBase: null,
      includedInPrice: false,
      sourceLabel: taxCode === 'PIS_COFINS' ? 'PIS/COFINS' : taxCode,
      sourceColumn: column + 1,
      displayOrder,
    });
    items.push({
      code,
      description,
      reference,
      technicalInformation,
      unitPrice,
      commerciallyAvailable: unitPrice !== 0,
      // O valor combinado é preservado como PIS_COFINS; não se inventa uma divisão PIS/COFINS.
      pisRate: 0,
      cofinsRate: 0,
      ipiRate,
      ipiIncluded: false,
      icmsRate,
      taxComponents: [
        component('IPI', ipiRate, ipiAmount, columns.ipiAmount, 1),
        component('ICMS', icmsRate, icmsAmount, columns.icmsAmount, 2),
        component('PIS_COFINS', pisCofinsRate, pisCofinsAmount, columns.pisCofinsAmount, 3),
      ],
      sourceImageReferences: [],
      sourceRow,
      rawData: safeRawRow(row),
    });
  }
  const skippedRowCount = finishRowValidation(errors, warnings, items, source.length, skipInvalidRows);
  if (items.length === 0) {
    throw new SpreadsheetError(
      'PRICE_LIST_ITEMS_NOT_FOUND',
      'Nenhum item válido foi encontrado no catálogo comercial.',
    );
  }
  const diagnosticTotal = warnings.length;
  return {
    type: 'STANDALONE_PRODUCT',
    profile: 'COMMERCIAL_CATALOG_V1',
    sheetName: sheet.name,
    format: workbook.format,
    items,
    warnings: skipInvalidRows ? warnings : warnings.slice(0, 100),
    diagnosticsTruncated: diagnosticTotal > 100,
    diagnosticTotal,
    imageReferences: workbook.imageReferences,
    sourceRowCount: source.length,
    effectiveRowCount: items.length,
    ...(skipInvalidRows ? { skippedRowCount } : {}),
  };
}

interface ProfileCandidate {
  profile: PriceListImportProfile;
  sheet: WorkbookSheet;
}

function profileCandidates(
  workbook: SpreadsheetWorkbook,
  type: PriceListTypeCode,
): ProfileCandidate[] {
  const candidates: ProfileCandidate[] = [];
  for (const sheet of workbook.sheets) {
    if (sheet.rowCount === 0) continue;
    const raw = sheetRows(sheet);
    const formatted = sheetRows(sheet, false);
    if (type === 'KIT_COMPONENT' && findKitHeader(raw)) {
      candidates.push({ profile: 'FLAT_KIT_COMPONENT_V1', sheet });
    }
    if (type === 'STANDALONE_PRODUCT') {
      if (findStandaloneHeader(raw)) candidates.push({ profile: 'FLAT_STANDALONE_V1', sheet });
      if (findCommercialHeader(raw, formatted)) {
        candidates.push({ profile: 'COMMERCIAL_CATALOG_V1', sheet });
      }
    }
  }
  return candidates;
}

interface PriceListParseOptions {
  skipInvalidRows?: boolean;
}

export function parsePriceListWorkbook(
  type: 'KIT_COMPONENT',
  buffer: Buffer,
  options?: PriceListParseOptions,
): ParsedPriceListWorkbook<KitComponentListItemInput>;
export function parsePriceListWorkbook(
  type: 'STANDALONE_PRODUCT',
  buffer: Buffer,
  options?: PriceListParseOptions,
): ParsedPriceListWorkbook<StandaloneProductListItemInput>;
export function parsePriceListWorkbook(
  type: PriceListTypeCode,
  buffer: Buffer,
  options?: PriceListParseOptions,
): ParsedPriceListWorkbook;
export function parsePriceListWorkbook(
  type: PriceListTypeCode,
  buffer: Buffer,
  { skipInvalidRows = false }: PriceListParseOptions = {},
): ParsedPriceListWorkbook {
  const workbook = readWorkbook(buffer);
  const candidates = profileCandidates(workbook, type);
  if (candidates.length === 0) {
    throw new SpreadsheetError(
      'IMPORT_PROFILE_NOT_FOUND',
      'Nenhum perfil de importação conhecido corresponde ao conteúdo da planilha.',
    );
  }
  if (candidates.length > 1) {
    throw new SpreadsheetError(
      'IMPORT_PROFILE_AMBIGUOUS',
      'Mais de uma aba ou perfil de importação corresponde ao conteúdo da planilha.',
      candidates.map(({ profile, sheet }) => ({
        severity: 'ERROR',
        code: 'IMPORT_PROFILE_AMBIGUOUS',
        message: `A aba ${sheet.name} corresponde ao perfil ${profile}.`,
        sheet: sheet.name,
      })),
    );
  }
  const candidate = candidates[0]!;
  let parsed: ParsedPriceListWorkbook;
  try {
    parsed =
      candidate.profile === 'FLAT_KIT_COMPONENT_V1'
        ? parseKitComponentWorkbook(buffer, candidate.sheet, skipInvalidRows)
        : candidate.profile === 'FLAT_STANDALONE_V1'
          ? parseStandaloneProductWorkbook(buffer, candidate.sheet, skipInvalidRows)
          : parseCommercialCatalogWorkbook(buffer, candidate.sheet, workbook, skipInvalidRows);
  } catch (error) {
    if (!(error instanceof SpreadsheetError)) throw error;
    for (const diagnostic of error.diagnostics) {
      if (!diagnostic.sheet) diagnostic.sheet = candidate.sheet.name;
    }
    if (error.analysis) {
      error.analysis.profile = candidate.profile;
      error.analysis.sheetName = candidate.sheet.name;
      error.analysis.format = workbook.format;
      error.analysis.imageReferences = workbook.imageReferences;
    }
    throw error;
  }
  return {
    ...parsed,
    profile: candidate.profile,
    sheetName: candidate.sheet.name,
    format: workbook.format,
    imageReferences: workbook.imageReferences,
    diagnosticsTruncated: parsed.diagnosticsTruncated ?? false,
    diagnosticTotal: parsed.diagnosticTotal ?? parsed.warnings.length,
    warnings: parsed.warnings.map((diagnostic) => ({
      ...diagnostic,
      sheet: diagnostic.sheet ?? candidate.sheet.name,
    })),
  };
}
