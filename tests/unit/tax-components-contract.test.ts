import { describe, expect, expectTypeOf, it } from 'vitest';

import type {
  AppliedTaxComponentSnapshot,
  PriceListTaxComponentSnapshot,
  TaxCalculationMode,
  TaxComponentCode,
} from '../../src/shared/tax-components.js';
import {
  isTaxCalculationMode,
  isTaxComponentCode,
  TAX_CALCULATION_MODES,
  TAX_COMPONENT_CODES,
} from '../../src/shared/tax-components.js';

describe('normalized tax component contracts', () => {
  it('keeps the known codes closed at the application boundary', () => {
    expect(TAX_COMPONENT_CODES).toEqual(['PIS', 'COFINS', 'PIS_COFINS', 'ICMS', 'IPI']);
    expect(isTaxComponentCode('PIS_COFINS')).toBe(true);
    expect(isTaxComponentCode('ARBITRARY_TAX')).toBe(false);
    expectTypeOf<TaxComponentCode>().toEqualTypeOf<
      'PIS' | 'COFINS' | 'PIS_COFINS' | 'ICMS' | 'IPI'
    >();
  });

  it('exposes only the calculation modes defined by the specification', () => {
    expect(TAX_CALCULATION_MODES).toEqual([
      'RATE_ON_UNIT_PRICE',
      'FIXED_SOURCE_UNIT_AMOUNT',
      'RATE_ON_SOURCE_TAX_BASE',
      'INCLUDED_IN_PRICE',
    ]);
    expect(isTaxCalculationMode('FIXED_SOURCE_UNIT_AMOUNT')).toBe(true);
    expect(isTaxCalculationMode('GUESSED_FROM_VALUES')).toBe(false);
    expectTypeOf<TaxCalculationMode>().toEqualTypeOf<
      | 'RATE_ON_UNIT_PRICE'
      | 'FIXED_SOURCE_UNIT_AMOUNT'
      | 'RATE_ON_SOURCE_TAX_BASE'
      | 'INCLUDED_IN_PRICE'
    >();
  });

  it('distinguishes source evidence from an applied order snapshot', () => {
    expectTypeOf<PriceListTaxComponentSnapshot>().toHaveProperty('sourceUnitAmount');
    expectTypeOf<PriceListTaxComponentSnapshot>().toHaveProperty('sourceTaxBase');
    expectTypeOf<AppliedTaxComponentSnapshot>().toHaveProperty('selected');
    expectTypeOf<AppliedTaxComponentSnapshot>().toHaveProperty('taxBase');
    expectTypeOf<AppliedTaxComponentSnapshot>().toHaveProperty('unitAmount');
  });
});
