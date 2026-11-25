export type FiscalDocumentType = 'CPF' | 'CNPJ';

export type FiscalDocumentResult =
  | { valid: true; value: string | null; type: FiscalDocumentType | null }
  | {
      valid: false;
      value: null;
      type: null;
      code: 'INVALID_CHARACTERS' | 'INVALID_FORMAT' | 'INVALID_CHECK_DIGITS';
      message: string;
    };

const ALLOWED_INPUT = /^[A-Za-z0-9./ -]*$/;
const SEPARATORS = /[./ -]/g;

function checkDigit(value: string, weights: readonly number[]): number {
  const total = [...value].reduce(
    (sum, character, index) => sum + (character.charCodeAt(0) - 48) * (weights[index] ?? 0),
    0,
  );
  const remainder = total % 11;
  return remainder < 2 ? 0 : 11 - remainder;
}

function validCpf(value: string): boolean {
  if (/^(\d)\1{10}$/.test(value)) return false;
  const first = checkDigit(value.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = checkDigit(`${value.slice(0, 9)}${first}`, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return value.endsWith(`${first}${second}`);
}

function validCnpj(value: string): boolean {
  if (/^(\d)\1{13}$/.test(value)) return false;
  const base = value.slice(0, 12);
  const first = checkDigit(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = checkDigit(`${base}${first}`, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return value.endsWith(`${first}${second}`);
}

export function parseFiscalDocument(input: string | null | undefined): FiscalDocumentResult {
  const text = input?.trim() ?? '';
  if (!text) return { valid: true, value: null, type: null };
  if (!ALLOWED_INPUT.test(text)) {
    return {
      valid: false,
      value: null,
      type: null,
      code: 'INVALID_CHARACTERS',
      message: 'CPF/CNPJ contém caracteres não permitidos.',
    };
  }

  const value = text.replace(SEPARATORS, '').toUpperCase();
  const type: FiscalDocumentType | null = /^\d{11}$/.test(value)
    ? 'CPF'
    : /^[A-Z0-9]{12}\d{2}$/.test(value)
      ? 'CNPJ'
      : null;
  if (!type) {
    return {
      valid: false,
      value: null,
      type: null,
      code: 'INVALID_FORMAT',
      message: 'Informe um CPF com 11 dígitos ou CNPJ com 14 posições.',
    };
  }
  if (!(type === 'CPF' ? validCpf(value) : validCnpj(value))) {
    return {
      valid: false,
      value: null,
      type: null,
      code: 'INVALID_CHECK_DIGITS',
      message: `${type} inválido. Confira os dígitos verificadores.`,
    };
  }
  return { valid: true, value, type };
}

export function fiscalDocumentType(value: string | null | undefined): FiscalDocumentType | null {
  const result = parseFiscalDocument(value);
  return result.valid ? result.type : null;
}

export function formatFiscalDocument(value: string | null | undefined): string {
  const normalized = value?.replace(SEPARATORS, '').toUpperCase().slice(0, 14) ?? '';
  if (normalized.length <= 11 && /^\d*$/.test(normalized)) {
    return normalized
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/^(\d{3})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3-$4');
  }
  return normalized
    .replace(/^([A-Z0-9]{2})([A-Z0-9])/, '$1.$2')
    .replace(/^([A-Z0-9]{2})\.([A-Z0-9]{3})([A-Z0-9])/, '$1.$2.$3')
    .replace(/^([A-Z0-9]{2})\.([A-Z0-9]{3})\.([A-Z0-9]{3})([A-Z0-9])/, '$1.$2.$3/$4')
    .replace(/^([A-Z0-9]{2})\.([A-Z0-9]{3})\.([A-Z0-9]{3})\/([A-Z0-9]{4})(\d)/, '$1.$2.$3/$4-$5');
}

export function sanitizeFiscalDocumentInput(value: string): string {
  return formatFiscalDocument(value.replace(/[^A-Za-z0-9./ -]/g, ''));
}
