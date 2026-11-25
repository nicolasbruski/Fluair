import { describe, expect, it } from 'vitest';

import {
  fiscalDocumentType,
  formatFiscalDocument,
  parseFiscalDocument,
} from '../../src/shared/fiscal-document.js';

describe('documento fiscal compartilhado', () => {
  it.each([
    ['52998224725', '52998224725', 'CPF'],
    ['529.982.247-25', '52998224725', 'CPF'],
    ['04.252.011/0001-10', '04252011000110', 'CNPJ'],
    ['00.000.000/E08G-12', '00000000E08G12', 'CNPJ'],
    ['00.000.000/e08g-12', '00000000E08G12', 'CNPJ'],
  ] as const)('normaliza e valida %s', (input, value, type) => {
    expect(parseFiscalDocument(input)).toEqual({ valid: true, value, type });
    expect(fiscalDocumentType(input)).toBe(type);
  });

  it.each(['52998224724', '11111111111', '04252011000111', '00000000000000'])(
    'rejeita documento inválido %s',
    (input) => expect(parseFiscalDocument(input).valid).toBe(false),
  );

  it.each(['00.000.000/E08G-1A', '00．000．000／E08G‐12', '00_000_000_E08G_12'])(
    'rejeita caracteres ou formato não permitido em %s',
    (input) => expect(parseFiscalDocument(input).valid).toBe(false),
  );

  it('trata vazio como documento ausente', () => {
    expect(parseFiscalDocument('  ')).toEqual({ valid: true, value: null, type: null });
  });

  it('formata os três formatos sem remover letras', () => {
    expect(formatFiscalDocument('52998224725')).toBe('529.982.247-25');
    expect(formatFiscalDocument('04252011000110')).toBe('04.252.011/0001-10');
    expect(formatFiscalDocument('00000000E08G12')).toBe('00.000.000/E08G-12');
  });
});
