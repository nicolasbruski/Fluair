/**
 * Tax component codes accepted by the currently known spreadsheet profiles.
 *
 * The database stores codes as text so a future component does not require a
 * column migration. Parsers and services must still validate against the
 * profile-specific allow-list instead of accepting arbitrary input.
 */
export const TAX_COMPONENT_CODES = ['PIS', 'COFINS', 'PIS_COFINS', 'ICMS', 'IPI'] as const;

export type TaxComponentCode = (typeof TAX_COMPONENT_CODES)[number];

export const TAX_CALCULATION_MODES = [
  'RATE_ON_UNIT_PRICE',
  'FIXED_SOURCE_UNIT_AMOUNT',
  'RATE_ON_SOURCE_TAX_BASE',
  'INCLUDED_IN_PRICE',
] as const;

export type TaxCalculationMode = (typeof TAX_CALCULATION_MODES)[number];

export interface PriceListTaxComponentSnapshot {
  code: TaxComponentCode;
  calculationMode: TaxCalculationMode;
  rate: string | null;
  sourceUnitAmount: string | null;
  sourceTaxBase: string | null;
  includedInPrice: boolean;
  sourceLabel: string | null;
  sourceColumn: number | null;
  displayOrder: number;
}

/** Immutable component calculated by the backend for an approval or order. */
export interface AppliedTaxComponentSnapshot {
  code: TaxComponentCode;
  calculationMode: TaxCalculationMode;
  selected: boolean;
  rate: string | null;
  sourceUnitAmount: string | null;
  taxBase: string | null;
  unitAmount: string;
  includedInPrice: boolean;
  displayOrder: number;
}

export function isTaxComponentCode(value: string): value is TaxComponentCode {
  return (TAX_COMPONENT_CODES as readonly string[]).includes(value);
}

export function isTaxCalculationMode(value: string): value is TaxCalculationMode {
  return (TAX_CALCULATION_MODES as readonly string[]).includes(value);
}
