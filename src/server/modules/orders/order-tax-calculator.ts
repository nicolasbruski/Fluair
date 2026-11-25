import { Prisma } from '@prisma/client';

import type {
  AppliedTaxComponentSnapshot,
  PriceListTaxComponentSnapshot,
  TaxComponentCode,
} from '../../../shared/tax-components.js';

const LEGACY_SCALE = 8;
const APPROVED_SOURCE_SCALE = 2;

export interface OrderTaxCalculation {
  components: AppliedTaxComponentSnapshot[];
  totalTaxUnitAmount: string;
  additiveTaxUnitAmount: string;
  finalUnitPrice: string;
}

function decimal(value: string | null, field: string): Prisma.Decimal | null {
  if (value === null) return null;
  try {
    const parsed = new Prisma.Decimal(value);
    if (!parsed.isFinite() || parsed.isNegative()) throw new Error('invalid');
    return parsed;
  } catch {
    throw new Error(`Componente fiscal inválido: ${field}.`);
  }
}

function rounded(value: Prisma.Decimal, scale: number): Prisma.Decimal {
  return value.toDecimalPlaces(scale, Prisma.Decimal.ROUND_HALF_UP);
}

/**
 * Interpreta uma fotografia fiscal persistida. O navegador escolhe somente os
 * códigos; base, modo, alíquota e valor de origem continuam sendo autoridade do backend.
 */
export function calculateOrderTaxes(input: {
  referenceUnitPrice: string | Prisma.Decimal;
  negotiatedUnitPrice: string | Prisma.Decimal;
  components: readonly PriceListTaxComponentSnapshot[];
  selectedCodes?: readonly TaxComponentCode[];
}): OrderTaxCalculation {
  const referenceUnitPrice = new Prisma.Decimal(input.referenceUnitPrice);
  const negotiatedUnitPrice = new Prisma.Decimal(input.negotiatedUnitPrice);
  // Componentes do catálogo comercial preservam o valor monetário recebido em
  // sourceUnitAmount. Isso distingue a política aprovada (duas casas por
  // componente/unidade) dos snapshots legados que só possuem alíquotas e não
  // podem mudar de resultado retroativamente.
  const scale = input.components.some(({ sourceUnitAmount }) => sourceUnitAmount !== null)
    ? APPROVED_SOURCE_SCALE
    : LEGACY_SCALE;
  const selected = input.selectedCodes ? new Set(input.selectedCodes) : null;
  const seen = new Set<TaxComponentCode>();
  let total = new Prisma.Decimal(0);
  let additive = new Prisma.Decimal(0);

  const components = [...input.components]
    .sort(
      (left, right) =>
        left.displayOrder - right.displayOrder || left.code.localeCompare(right.code),
    )
    .map((component): AppliedTaxComponentSnapshot => {
      if (seen.has(component.code))
        throw new Error(`Componente fiscal duplicado: ${component.code}.`);
      seen.add(component.code);
      const isSelected = selected?.has(component.code) ?? true;
      const rate = decimal(component.rate, `${component.code}.rate`);
      const sourceUnitAmount = decimal(
        component.sourceUnitAmount,
        `${component.code}.sourceUnitAmount`,
      );
      const sourceTaxBase = decimal(component.sourceTaxBase, `${component.code}.sourceTaxBase`);
      let taxBase: Prisma.Decimal | null = null;
      let amount = new Prisma.Decimal(0);

      if (isSelected) {
        switch (component.calculationMode) {
          case 'RATE_ON_UNIT_PRICE':
            if (rate === null)
              throw new Error(`Componente fiscal sem alíquota: ${component.code}.`);
            taxBase = negotiatedUnitPrice;
            amount = rounded(taxBase.mul(rate).div(100), scale);
            break;
          case 'FIXED_SOURCE_UNIT_AMOUNT':
            if (sourceUnitAmount === null)
              throw new Error(`Componente fiscal sem valor de origem: ${component.code}.`);
            amount = rounded(sourceUnitAmount, scale);
            break;
          case 'RATE_ON_SOURCE_TAX_BASE':
            if (rate === null || sourceTaxBase === null)
              throw new Error(`Componente fiscal sem base ou alíquota: ${component.code}.`);
            taxBase = sourceTaxBase;
            amount = rounded(sourceTaxBase.mul(rate).div(100), scale);
            break;
          case 'INCLUDED_IN_PRICE':
            taxBase = sourceTaxBase ?? referenceUnitPrice;
            if (sourceUnitAmount !== null) amount = rounded(sourceUnitAmount, scale);
            else if (rate !== null) amount = rounded(taxBase.mul(rate).div(100), scale);
            break;
        }
      }

      total = total.add(amount);
      const includedInPrice =
        component.includedInPrice || component.calculationMode === 'INCLUDED_IN_PRICE';
      if (!includedInPrice) additive = additive.add(amount);
      return {
        code: component.code,
        calculationMode: component.calculationMode,
        selected: isSelected,
        rate: rate?.toFixed(scale) ?? null,
        sourceUnitAmount: sourceUnitAmount?.toFixed(scale) ?? null,
        taxBase: taxBase?.toFixed(scale) ?? null,
        unitAmount: amount.toFixed(scale),
        includedInPrice,
        displayOrder: component.displayOrder,
      };
    });

  return {
    components,
    totalTaxUnitAmount: rounded(total, scale).toFixed(scale),
    additiveTaxUnitAmount: rounded(additive, scale).toFixed(scale),
    finalUnitPrice: rounded(negotiatedUnitPrice.add(additive), scale).toFixed(
      scale === APPROVED_SOURCE_SCALE ? APPROVED_SOURCE_SCALE : 4,
    ),
  };
}
