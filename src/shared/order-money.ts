import type { PriceListTaxComponentSnapshot, TaxComponentCode } from './tax-components.js';

export interface OrderMoneyLine {
  price: number;
  taxRate?: number | undefined;
  taxes?:
    | {
        pis: { selected: boolean; rate: number };
        cofins: { selected: boolean; rate: number };
        icms: { selected: boolean; rate: number };
        ipi: { selected: boolean; rate: number };
      }
    | undefined;
  quantity: number;
  taxComponents?: PriceListTaxComponentSnapshot[] | undefined;
  selectedTaxCodes?: TaxComponentCode[] | undefined;
}

function money(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function orderTaxUnitAmount(
  line: Pick<OrderMoneyLine, 'price'> &
    Partial<Pick<OrderMoneyLine, 'taxes' | 'taxRate' | 'taxComponents' | 'selectedTaxCodes'>>,
): number {
  if (line.taxComponents?.length) {
    const selected = new Set(line.selectedTaxCodes ?? line.taxComponents.map(({ code }) => code));
    return money(
      line.taxComponents.reduce((total, component) => {
        if (!selected.has(component.code) || component.includedInPrice) return total;
        if (component.calculationMode === 'FIXED_SOURCE_UNIT_AMOUNT')
          return total + Number(component.sourceUnitAmount ?? 0);
        if (component.calculationMode === 'RATE_ON_SOURCE_TAX_BASE')
          return total + (Number(component.sourceTaxBase ?? 0) * Number(component.rate ?? 0)) / 100;
        if (component.calculationMode === 'INCLUDED_IN_PRICE') return total;
        return total + (line.price * Number(component.rate ?? 0)) / 100;
      }, 0),
    );
  }
  if (!line.taxes) return 0;
  const rate = Object.values(line.taxes).reduce(
    (total, tax) => total + (tax.selected ? tax.rate : 0),
    0,
  );
  return money((line.price * rate) / 100);
}

export function orderUnitAmount(
  line: Pick<OrderMoneyLine, 'price'> &
    Partial<Pick<OrderMoneyLine, 'taxes' | 'taxRate' | 'taxComponents' | 'selectedTaxCodes'>>,
): number {
  return money(line.price + orderTaxUnitAmount(line));
}

export function orderLineAmount(line: OrderMoneyLine): number {
  return money(orderUnitAmount(line) * line.quantity);
}

export function orderAmount(lines: OrderMoneyLine[]): number {
  return money(lines.reduce((total, line) => total + orderLineAmount(line), 0));
}
