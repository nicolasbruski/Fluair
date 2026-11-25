import { describe, expect, it } from 'vitest';

import {
  analyzePriceListImport,
  type ImportTaxPolicy,
} from '../../src/server/modules/price-lists/price-list-import-analysis.js';
import type { ParsedPriceListWorkbook } from '../../src/server/modules/pricing/spreadsheet-parser.js';

function commercialWorkbook(): ParsedPriceListWorkbook {
  return {
    type: 'STANDALONE_PRODUCT',
    profile: 'COMMERCIAL_CATALOG_V1',
    sheetName: 'Catálogo',
    format: 'ODS',
    sourceRowCount: 12,
    effectiveRowCount: 3,
    warnings: [],
    items: [
      {
        code: 'NEW-01',
        description: 'Produto novo',
        reference: 'REF-1',
        technicalInformation: 'Nova informação',
        unitPrice: 100,
        commerciallyAvailable: true,
        pisRate: 0,
        cofinsRate: 0,
        ipiRate: 3.25,
        ipiIncluded: false,
        icmsRate: 12,
        sourceRow: 8,
        rawData: [],
        taxComponents: [
          {
            code: 'ICMS',
            calculationMode: 'FIXED_SOURCE_UNIT_AMOUNT',
            rate: 12,
            sourceUnitAmount: 12,
            sourceTaxBase: null,
            includedInPrice: false,
            sourceLabel: 'ICMS',
            sourceColumn: 7,
            displayOrder: 1,
          },
          {
            code: 'PIS_COFINS',
            calculationMode: 'FIXED_SOURCE_UNIT_AMOUNT',
            rate: 9.25,
            sourceUnitAmount: 9.25,
            sourceTaxBase: null,
            includedInPrice: false,
            sourceLabel: 'PIS/COFINS',
            sourceColumn: 8,
            displayOrder: 2,
          },
        ],
      },
      {
        code: 'OLD-01',
        description: 'Produto existente',
        reference: 'REF-2',
        technicalInformation: null,
        unitPrice: 0,
        commerciallyAvailable: false,
        pisRate: 0,
        cofinsRate: 0,
        ipiRate: 0,
        ipiIncluded: false,
        icmsRate: 12,
        sourceRow: 9,
        rawData: [],
        taxComponents: [],
      },
      {
        code: 'NEW-01',
        description: 'Produto duplicado',
        reference: 'REF-3',
        technicalInformation: 'Nova informação',
        unitPrice: 10,
        commerciallyAvailable: true,
        pisRate: 0,
        cofinsRate: 0,
        ipiRate: 0,
        ipiIncluded: false,
        icmsRate: 12,
        sourceRow: 10,
        rawData: [],
        taxComponents: [],
      },
    ],
  };
}

describe('análise server-side da importação de listas', () => {
  it('mantém totais, zero, duplicidade e impacto de produtos sem escrever', () => {
    const result = analyzePriceListImport(commercialWorkbook(), [
      {
        code: 'OLD-01',
        technicalInformation: 'Informação manual preservada',
        currentImageId: 'manual-image',
      },
    ]);

    expect(result).toMatchObject({
      sourceRowCount: 12,
      effectiveRowCount: 3,
      uniqueCodeCount: 2,
      duplicateCodeCount: 1,
      zeroPriceCount: 1,
      missingTechnicalInformationCount: 1,
      taxPolicy: {
        code: 'COMMERCIAL_CATALOG_V1_APPROVED_2026_11_21',
        status: 'RESOLVED',
        monetaryScale: 2,
        rateScale: 2,
        displayScale: 2,
        roundingScope: 'UNIT_COMPONENT',
      },
      productImpact: {
        newCount: 1,
        existingCount: 1,
        technicalInformationCreateCount: 1,
        technicalInformationPreserveCount: 1,
      },
    });
    expect(result.errors).not.toContainEqual(
      expect.objectContaining({ code: 'TAX_POLICY_UNRESOLVED' }),
    );
    expect(result.warnings).toContainEqual(expect.objectContaining({ code: 'ZERO_PRICE_ITEM' }));
  });

  it('reconcilia valores com Decimal e informa divergência acima da tolerância', () => {
    const policy: ImportTaxPolicy = {
      code: 'APPROVED_TEST_POLICY',
      status: 'RESOLVED',
      monetaryTolerance: '0.01',
      rounding: 'HALF_UP',
      monetaryScale: 2,
      rateScale: 2,
      displayScale: 2,
      roundingScope: 'UNIT_COMPONENT',
      unresolvedComponents: [],
      components: [
        {
          code: 'ICMS',
          calculationMode: 'RATE_ON_UNIT_PRICE',
          includedInPrice: false,
          required: false,
          reconcileAgainstUnitPrice: true,
        },
        {
          code: 'PIS_COFINS',
          calculationMode: 'RATE_ON_UNIT_PRICE',
          includedInPrice: false,
          required: false,
          reconcileAgainstUnitPrice: true,
        },
      ],
    };
    const parsed = commercialWorkbook();
    const first = parsed.items[0]!;
    if ('taxComponents' in first && first.taxComponents) {
      first.taxComponents[0]!.sourceUnitAmount = 12.02;
    }

    const result = analyzePriceListImport(parsed, [], policy);

    expect(result.taxSummary).toEqual([
      expect.objectContaining({ code: 'ICMS', mismatchCount: 1, reconciledCount: 0 }),
      expect.objectContaining({ code: 'PIS_COFINS', mismatchCount: 0, reconciledCount: 1 }),
    ]);
    expect(result.errors).toContainEqual(
      expect.objectContaining({ code: 'TAX_AMOUNT_MISMATCH', row: 8 }),
    );
  });
});
