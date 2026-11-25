import * as XLSX from 'xlsx';

import type { CustomerImportDiagnostic } from '../../../shared/customer-import.js';
import { parseFiscalDocument } from '../../../shared/fiscal-document.js';

const MAX_SHEETS = 20;
const MAX_ROWS = 10_000;
const MAX_COLUMNS = 100;
const MAX_CELL_LENGTH = 10_000;
const MAX_DIAGNOSTIC_VALUE = 160;

export interface ParsedCustomerImportRow {
  sheet: string;
  row: number;
  code: string;
  legalName: string;
  taxId: string | null;
  city: string | null;
  state: string | null;
  customerClassLabel: string | null;
  customerSegmentLabel: string | null;
}

export interface ParsedCustomerImport {
  sheetName: string | null;
  sourceRowCount: number;
  effectiveRows: ParsedCustomerImportRow[];
  duplicateCodeCount: number;
  duplicateTaxIds: string[];
  diagnostics: CustomerImportDiagnostic[];
}

type Field =
  'code' | 'legalName' | 'taxId' | 'city' | 'state' | 'customerClass' | 'customerSegment';

const HEADER_ALIASES: Readonly<Record<string, Field>> = {
  COD: 'code',
  CODIGO: 'code',
  'RAZAO SOCIAL': 'legalName',
  CLIENTE: 'legalName',
  NOME: 'legalName',
  'CPF/CNPJ': 'taxId',
  'CPF CNPJ': 'taxId',
  DOCUMENTO: 'taxId',
  CNPJ: 'taxId',
  CPF: 'taxId',
  'CIDADE/MUNICIPIO': 'city',
  CIDADE: 'city',
  MUNICIPIO: 'city',
  UF: 'state',
  ESTADO: 'state',
  CLASSE: 'customerClass',
  SEGMENTO: 'customerSegment',
};

const normalizedHeader = (value: string): string =>
  value
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ');

const limited = (value: string): string => value.slice(0, MAX_DIAGNOSTIC_VALUE);
const optional = (value: string): string | null => value.trim() || null;

function cellText(cell: XLSX.CellObject | undefined): { text: string; formulaMissing: boolean } {
  if (!cell) return { text: '', formulaMissing: false };
  if (cell.f && (cell.v === undefined || cell.v === null || cell.v === '')) {
    return { text: '', formulaMissing: true };
  }
  const text = typeof cell.w === 'string' ? cell.w : XLSX.utils.format_cell(cell);
  return { text: text.trim(), formulaMissing: false };
}

function diagnostic(
  severity: CustomerImportDiagnostic['severity'],
  code: string,
  message: string,
  details: Partial<CustomerImportDiagnostic> = {},
): CustomerImportDiagnostic {
  return {
    severity,
    code,
    message,
    ...details,
    ...(details.value === undefined ? {} : { value: limited(details.value) }),
  };
}

function sheetRange(sheet: XLSX.WorkSheet): XLSX.Range | null {
  if (!sheet['!ref']) return null;
  try {
    return XLSX.utils.decode_range(sheet['!ref']);
  } catch {
    return null;
  }
}

function sheetCell(sheet: XLSX.WorkSheet, address: string): XLSX.CellObject | undefined {
  return sheet[address] as XLSX.CellObject | undefined;
}

function nonEmptySheet(sheet: XLSX.WorkSheet): boolean {
  const range = sheetRange(sheet);
  if (!range) return false;
  for (let row = range.s.r; row <= range.e.r; row += 1) {
    for (let column = range.s.c; column <= range.e.c; column += 1) {
      if (cellText(sheetCell(sheet, XLSX.utils.encode_cell({ r: row, c: column }))).text)
        return true;
    }
  }
  return false;
}

export function parseCustomerImportWorkbook(buffer: Buffer): ParsedCustomerImport {
  const diagnostics: CustomerImportDiagnostic[] = [];
  const isZip = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
  const isOle =
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
  const isBiff = buffer.length >= 2 && buffer[0] === 0x09 && buffer[1] === 0x08;
  if (!isZip && !isOle && !isBiff) {
    return {
      sheetName: null,
      sourceRowCount: 0,
      effectiveRows: [],
      duplicateCodeCount: 0,
      duplicateTaxIds: [],
      diagnostics: [
        diagnostic('ERROR', 'WORKBOOK_UNREADABLE', 'Não foi possível ler o arquivo Excel.'),
      ],
    };
  }
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, {
      type: 'buffer',
      cellFormula: true,
      cellNF: true,
      cellText: true,
      raw: true,
      dense: false,
    });
  } catch {
    return {
      sheetName: null,
      sourceRowCount: 0,
      effectiveRows: [],
      duplicateCodeCount: 0,
      duplicateTaxIds: [],
      diagnostics: [
        diagnostic('ERROR', 'WORKBOOK_UNREADABLE', 'Não foi possível ler o arquivo Excel.'),
      ],
    };
  }

  if (workbook.SheetNames.length > MAX_SHEETS) {
    diagnostics.push(
      diagnostic('ERROR', 'TOO_MANY_SHEETS', `A planilha excede o limite de ${MAX_SHEETS} abas.`),
    );
  }
  const populated = workbook.SheetNames.filter((name) => {
    const sheet = workbook.Sheets[name];
    return sheet ? nonEmptySheet(sheet) : false;
  });
  const exact = workbook.SheetNames.find(
    (name) => name.trim().toLocaleLowerCase('pt-BR') === 'clientes',
  );
  const sheetName =
    exact && workbook.Sheets[exact] && nonEmptySheet(workbook.Sheets[exact]) ? exact : populated[0];
  if (!sheetName) {
    diagnostics.push(
      diagnostic('ERROR', 'EMPTY_WORKBOOK', 'O arquivo não contém nenhuma aba com dados.'),
    );
    return {
      sheetName: null,
      sourceRowCount: 0,
      effectiveRows: [],
      duplicateCodeCount: 0,
      duplicateTaxIds: [],
      diagnostics,
    };
  }
  if (!exact) {
    diagnostics.push(
      diagnostic(
        'WARNING',
        'SHEET_FALLBACK',
        `A aba Clientes não foi encontrada; a aba ${sheetName} foi usada.`,
        {
          sheet: sheetName,
        },
      ),
    );
  }
  if (populated.length > 1) {
    diagnostics.push(
      diagnostic(
        'WARNING',
        'SHEETS_NOT_COMBINED',
        `Somente a aba ${sheetName} foi analisada; outras abas com conteúdo não foram combinadas.`,
        { sheet: sheetName },
      ),
    );
  }

  const sheet = workbook.Sheets[sheetName]!;
  const range = sheetRange(sheet)!;
  const rowCount = range.e.r - range.s.r;
  const columnCount = range.e.c - range.s.c + 1;
  if (rowCount > MAX_ROWS) {
    diagnostics.push(
      diagnostic(
        'ERROR',
        'TOO_MANY_ROWS',
        `A aba excede o limite de ${MAX_ROWS} linhas de dados.`,
        { sheet: sheetName },
      ),
    );
  }
  if (columnCount > MAX_COLUMNS) {
    diagnostics.push(
      diagnostic('ERROR', 'TOO_MANY_COLUMNS', `A aba excede o limite de ${MAX_COLUMNS} colunas.`, {
        sheet: sheetName,
      }),
    );
  }

  const fields = new Map<Field, number>();
  for (
    let column = range.s.c;
    column <= Math.min(range.e.c, range.s.c + MAX_COLUMNS - 1);
    column += 1
  ) {
    const position = XLSX.utils.encode_cell({ r: range.s.r, c: column });
    const header = cellText(sheetCell(sheet, position)).text;
    if (!header) continue;
    const field = HEADER_ALIASES[normalizedHeader(header)];
    if (!field) {
      diagnostics.push(
        diagnostic('WARNING', 'UNKNOWN_COLUMN', 'Coluna desconhecida ignorada.', {
          sheet: sheetName,
          row: range.s.r + 1,
          field: header,
          value: header,
        }),
      );
      continue;
    }
    if (fields.has(field)) {
      diagnostics.push(
        diagnostic('ERROR', 'DUPLICATE_HEADER', 'Mais de uma coluna corresponde ao mesmo campo.', {
          sheet: sheetName,
          row: range.s.r + 1,
          field,
          value: header,
        }),
      );
      continue;
    }
    fields.set(field, column);
  }
  for (const required of ['code', 'legalName'] as const) {
    if (!fields.has(required))
      diagnostics.push(
        diagnostic(
          'ERROR',
          'REQUIRED_HEADER_MISSING',
          `Cabeçalho obrigatório ausente: ${required === 'code' ? 'Código' : 'Razão Social'}.`,
          { sheet: sheetName, field: required },
        ),
      );
  }
  if (!fields.has('code') || !fields.has('legalName')) {
    return {
      sheetName,
      sourceRowCount: 0,
      effectiveRows: [],
      duplicateCodeCount: 0,
      duplicateTaxIds: [],
      diagnostics,
    };
  }

  const fieldsByColumn = new Map([...fields].map(([field, column]) => [column, field]));
  const candidates: ParsedCustomerImportRow[] = [];
  let sourceRowCount = 0;
  const lastRow = Math.min(range.e.r, range.s.r + MAX_ROWS);
  for (let row = range.s.r + 1; row <= lastRow; row += 1) {
    const values = new Map<Field, string>();
    let nonEmpty = false;
    for (
      let column = range.s.c;
      column <= Math.min(range.e.c, range.s.c + MAX_COLUMNS - 1);
      column += 1
    ) {
      const field = fieldsByColumn.get(column);
      const result = cellText(sheetCell(sheet, XLSX.utils.encode_cell({ r: row, c: column })));
      const diagnosticField = field ?? XLSX.utils.encode_col(column);
      if (result.formulaMissing)
        diagnostics.push(
          diagnostic(
            'ERROR',
            'FORMULA_WITHOUT_VALUE',
            'A fórmula não possui valor calculado utilizável.',
            { sheet: sheetName, row: row + 1, field: diagnosticField },
          ),
        );
      if (result.text.length > MAX_CELL_LENGTH)
        diagnostics.push(
          diagnostic(
            'ERROR',
            'CELL_TOO_LARGE',
            `A célula excede o limite de ${MAX_CELL_LENGTH} caracteres.`,
            { sheet: sheetName, row: row + 1, field: diagnosticField, value: result.text },
          ),
        );
      const text = result.text.slice(0, MAX_CELL_LENGTH);
      if (field) values.set(field, text);
      if (text || result.formulaMissing) nonEmpty = true;
    }
    if (!nonEmpty) continue;
    sourceRowCount += 1;
    const code = (values.get('code') ?? '').trim().toUpperCase();
    const legalName = (values.get('legalName') ?? '').trim();
    const city = optional(values.get('city') ?? '');
    const classLabel = optional(values.get('customerClass') ?? '');
    const segmentLabel = optional(values.get('customerSegment') ?? '');
    const codeValid = /^[A-Z0-9][A-Z0-9._/-]{0,19}$/.test(code);
    const legalNameValid = legalName.length >= 2 && legalName.length <= 180;
    if (!code)
      diagnostics.push(
        diagnostic('ERROR', 'CODE_REQUIRED', 'O código do cliente é obrigatório.', {
          sheet: sheetName,
          row: row + 1,
          field: 'code',
        }),
      );
    else if (!codeValid)
      diagnostics.push(
        diagnostic(
          'ERROR',
          'CODE_INVALID',
          'O código deve ter até 20 caracteres e usar somente letras, números, ponto, hífen, barra ou sublinhado.',
          { sheet: sheetName, row: row + 1, field: 'code', value: code },
        ),
      );
    if (!legalName)
      diagnostics.push(
        diagnostic('ERROR', 'LEGAL_NAME_REQUIRED', 'A razão social é obrigatória.', {
          sheet: sheetName,
          row: row + 1,
          field: 'legalName',
        }),
      );
    else if (!legalNameValid)
      diagnostics.push(
        diagnostic(
          'ERROR',
          'LEGAL_NAME_INVALID',
          'A razão social deve ter entre 2 e 180 caracteres.',
          { sheet: sheetName, row: row + 1, field: 'legalName', value: legalName },
        ),
      );
    if (city && city.length > 120)
      diagnostics.push(
        diagnostic('ERROR', 'CITY_TOO_LARGE', 'A cidade deve ter no máximo 120 caracteres.', {
          sheet: sheetName,
          row: row + 1,
          field: 'city',
          value: city,
        }),
      );
    if (classLabel && classLabel.length > 160)
      diagnostics.push(
        diagnostic(
          'ERROR',
          'CLASSIFICATION_TOO_LARGE',
          'A classe deve ter no máximo 160 caracteres.',
          { sheet: sheetName, row: row + 1, field: 'customerClass', value: classLabel },
        ),
      );
    if (segmentLabel && segmentLabel.length > 160)
      diagnostics.push(
        diagnostic(
          'ERROR',
          'CLASSIFICATION_TOO_LARGE',
          'O segmento deve ter no máximo 160 caracteres.',
          { sheet: sheetName, row: row + 1, field: 'customerSegment', value: segmentLabel },
        ),
      );
    const taxIdInput = values.get('taxId') ?? '';
    const parsedTaxId = parseFiscalDocument(taxIdInput);
    if (!parsedTaxId.valid)
      diagnostics.push(
        diagnostic('ERROR', 'TAX_ID_INVALID', parsedTaxId.message, {
          sheet: sheetName,
          row: row + 1,
          field: 'taxId',
          value: taxIdInput,
        }),
      );
    const state = optional(values.get('state') ?? '')?.toUpperCase() ?? null;
    if (state && !/^[A-Z]{2}$/.test(state))
      diagnostics.push(
        diagnostic('ERROR', 'STATE_INVALID', 'A UF deve conter duas letras.', {
          sheet: sheetName,
          row: row + 1,
          field: 'state',
          value: state,
        }),
      );
    if (
      !codeValid ||
      !legalNameValid ||
      !parsedTaxId.valid ||
      (state !== null && !/^[A-Z]{2}$/.test(state)) ||
      (city?.length ?? 0) > 120 ||
      (classLabel?.length ?? 0) > 160 ||
      (segmentLabel?.length ?? 0) > 160
    )
      continue;
    candidates.push({
      sheet: sheetName,
      row: row + 1,
      code,
      legalName,
      taxId: parsedTaxId.value,
      city,
      state,
      customerClassLabel: classLabel,
      customerSegmentLabel: segmentLabel,
    });
  }

  const groups = new Map<string, ParsedCustomerImportRow[]>();
  for (const row of candidates) groups.set(row.code, [...(groups.get(row.code) ?? []), row]);
  const taxIdGroups = new Map<string, ParsedCustomerImportRow[]>();
  for (const row of candidates) {
    if (row.taxId) taxIdGroups.set(row.taxId, [...(taxIdGroups.get(row.taxId) ?? []), row]);
  }
  const duplicateTaxIds: string[] = [];
  for (const [taxId, rows] of taxIdGroups) {
    if (rows.length < 2) continue;
    duplicateTaxIds.push(taxId);
    const selected = rows.at(-1)!;
    diagnostics.push(
      diagnostic(
        'WARNING',
        'DUPLICATE_TAX_ID',
        `CPF/CNPJ repetido nas linhas ${rows.map((item) => item.row).join(', ')}; os registros continuam conciliados somente pelo código.`,
        {
          sheet: selected.sheet,
          row: selected.row,
          field: 'taxId',
          value: `${taxId.slice(0, 3)}***${taxId.slice(-2)}`,
        },
      ),
    );
  }
  let duplicateCodeCount = 0;
  const effectiveRows: ParsedCustomerImportRow[] = [];
  for (const rows of groups.values()) {
    const selected = rows.at(-1)!;
    effectiveRows.push(selected);
    if (rows.length > 1) {
      duplicateCodeCount += 1;
      diagnostics.push(
        diagnostic(
          'WARNING',
          'DUPLICATE_CODE',
          `Código repetido nas linhas ${rows.map((item) => item.row).join(', ')}; a linha ${selected.row} será usada.`,
          { sheet: sheetName, row: selected.row, field: 'code', value: selected.code },
        ),
      );
    }
  }
  return {
    sheetName,
    sourceRowCount,
    effectiveRows,
    duplicateCodeCount,
    duplicateTaxIds,
    diagnostics,
  };
}
