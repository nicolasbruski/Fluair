import { describe, expect, it } from 'vitest';

import { uploadedSpreadsheet } from '../../src/server/modules/pricing/upload.js';
import {
  parseKitComponentWorkbook,
  parsePriceListWorkbook,
  SpreadsheetError,
} from '../../src/server/modules/pricing/spreadsheet-parser.js';
import { validateSpreadsheetContainer } from '../../src/server/modules/pricing/spreadsheet-workbook.js';
import {
  corruptedSpreadsheet,
  sanitizedCommercialCatalog,
  sanitizedFlatPriceList,
  sanitizedImageContainer,
} from '../fixtures/price-list-workbooks.js';

function expectErrorCode(operation: () => unknown, code: string): void {
  try {
    operation();
    expect.fail(`Era esperado o erro ${code}.`);
  } catch (error) {
    expect(error).toMatchObject({ code });
  }
}

describe('fixtures sanitizadas da importação de listas', () => {
  it.each(['xls', 'xlsx'] as const)('mantém o formato plano válido em %s', (format) => {
    const buffer = sanitizedFlatPriceList(format);
    expect(uploadedSpreadsheet(buffer, `lista.${format}`).format).toBe(format.toUpperCase());
    expect(parseKitComponentWorkbook(buffer).items).toEqual([
      expect.objectContaining({ code: 'FIX-001', minimumPrice: 10, normalPrice: 20 }),
    ]);
  });

  it('cobre catálogo corrigido, preço zero e informação técnica ausente', () => {
    const parsed = parsePriceListWorkbook('STANDALONE_PRODUCT', sanitizedCommercialCatalog());
    expect(parsed.items).toEqual([
      expect.objectContaining({ code: '702182', commerciallyAvailable: true }),
      expect.objectContaining({
        code: 'FIX-ZERO',
        technicalInformation: null,
        unitPrice: 0,
        commerciallyAvailable: false,
      }),
    ]);
    expect(parsed.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'ZERO_PRICE_ITEM' }),
        expect.objectContaining({ code: 'TECHNICAL_INFORMATION_MISSING' }),
      ]),
    );
  });

  it('preserva a fixture inválida com duas linhas para o código 702182', () => {
    expect(() =>
      parsePriceListWorkbook(
        'STANDALONE_PRODUCT',
        sanitizedCommercialCatalog({ duplicate702182: true }),
      ),
    ).toThrowError(SpreadsheetError);
    try {
      parsePriceListWorkbook(
        'STANDALONE_PRODUCT',
        sanitizedCommercialCatalog({ duplicate702182: true }),
      );
    } catch (error) {
      expect(error).toMatchObject({ code: 'DUPLICATE_PRODUCT_CODE' });
    }
  });

  it('cobre PNG, EMF, reutilização, referência externa, Zip Slip e expansão', async () => {
    const valid = validateSpreadsheetContainer(await sanitizedImageContainer());
    expect(
      valid.imageReferences.filter((reference) => reference.path.endsWith('photo.png')),
    ).toHaveLength(2);
    expect(valid.imageReferences).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'Pictures/photo.png' }),
        expect.objectContaining({ path: 'Pictures/photo.emf' }),
      ]),
    );

    const external = await sanitizedImageContainer({ externalReference: true });
    expectErrorCode(() => validateSpreadsheetContainer(external), 'IMAGE_REFERENCE_INVALID');
    const zipSlip = await sanitizedImageContainer({ zipSlip: true });
    expectErrorCode(
      () => uploadedSpreadsheet(zipSlip, 'malicioso.ods'),
      'INVALID_SPREADSHEET_SIGNATURE',
    );
    expect(() => uploadedSpreadsheet(corruptedSpreadsheet, 'corrompido.xlsx')).toThrow();

    const expanded = await sanitizedImageContainer({ expandedTextBytes: 2_000 });
    expect(() => validateSpreadsheetContainer(expanded, { maxExpandedBytes: 500 })).toThrow();
  });
});
