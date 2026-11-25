import { describe, expect, it } from 'vitest';

import { calculateOrderTaxes } from '../../src/server/modules/orders/order-tax-calculator.js';
import type { PriceListTaxComponentSnapshot } from '../../src/shared/tax-components.js';

function component(
  input: Partial<PriceListTaxComponentSnapshot> &
    Pick<PriceListTaxComponentSnapshot, 'code' | 'calculationMode'>,
): PriceListTaxComponentSnapshot {
  return {
    rate: null,
    sourceUnitAmount: null,
    sourceTaxBase: null,
    includedInPrice: false,
    sourceLabel: input.code,
    sourceColumn: null,
    displayOrder: 1,
    ...input,
  };
}

describe('cálculo fiscal autoritativo de pedidos', () => {
  it('aplica cada modo, preserva PIS/COFINS combinado e não soma tributo incluído', () => {
    const result = calculateOrderTaxes({
      referenceUnitPrice: '100.0000',
      negotiatedUnitPrice: '80.0000',
      components: [
        component({
          code: 'PIS_COFINS',
          calculationMode: 'RATE_ON_UNIT_PRICE',
          rate: '9.25',
          displayOrder: 1,
        }),
        component({
          code: 'IPI',
          calculationMode: 'FIXED_SOURCE_UNIT_AMOUNT',
          rate: '3.25',
          sourceUnitAmount: '4.125',
          displayOrder: 2,
        }),
        component({
          code: 'ICMS',
          calculationMode: 'RATE_ON_SOURCE_TAX_BASE',
          rate: '12',
          sourceTaxBase: '50',
          includedInPrice: true,
          displayOrder: 3,
        }),
      ],
    });

    expect(result.components.map(({ code }) => code)).toEqual(['PIS_COFINS', 'IPI', 'ICMS']);
    expect(result.components[0]?.unitAmount).toBe('7.40');
    expect(result.components[1]?.unitAmount).toBe('4.13');
    expect(result.components[2]?.unitAmount).toBe('6.00');
    expect(result.totalTaxUnitAmount).toBe('17.53');
    expect(result.additiveTaxUnitAmount).toBe('11.53');
    expect(result.finalUnitPrice).toBe('91.53');
  });

  it('faz a seleção por código e a alteração muda o total', () => {
    const components = [
      component({ code: 'ICMS', calculationMode: 'RATE_ON_UNIT_PRICE', rate: '12' }),
      component({
        code: 'IPI',
        calculationMode: 'FIXED_SOURCE_UNIT_AMOUNT',
        sourceUnitAmount: '3.50',
        displayOrder: 2,
      }),
    ];
    const all = calculateOrderTaxes({
      referenceUnitPrice: '100',
      negotiatedUnitPrice: '90',
      components,
    });
    const onlyIpi = calculateOrderTaxes({
      referenceUnitPrice: '100',
      negotiatedUnitPrice: '90',
      components,
      selectedCodes: ['IPI'],
    });

    expect(all.finalUnitPrice).toBe('104.30');
    expect(onlyIpi.finalUnitPrice).toBe('93.50');
    expect(onlyIpi.components.find(({ code }) => code === 'ICMS')).toMatchObject({
      selected: false,
      unitAmount: '0.00',
    });
  });

  it('aplica a referência aprovada: ICMS e PIS/COFINS negociados, IPI fixo e todos selecionados', () => {
    const components = [
      component({
        code: 'IPI',
        calculationMode: 'FIXED_SOURCE_UNIT_AMOUNT',
        rate: '3.25',
        sourceUnitAmount: '3.25',
        displayOrder: 1,
      }),
      component({
        code: 'ICMS',
        calculationMode: 'RATE_ON_UNIT_PRICE',
        rate: '12.00',
        sourceUnitAmount: '12.00',
        displayOrder: 2,
      }),
      component({
        code: 'PIS_COFINS',
        calculationMode: 'RATE_ON_UNIT_PRICE',
        rate: '9.25',
        sourceUnitAmount: '9.25',
        displayOrder: 3,
      }),
    ];

    const all = calculateOrderTaxes({
      referenceUnitPrice: '100.00',
      negotiatedUnitPrice: '80.00',
      components,
    });
    const withoutIpi = calculateOrderTaxes({
      referenceUnitPrice: '100.00',
      negotiatedUnitPrice: '80.00',
      components,
      selectedCodes: ['ICMS', 'PIS_COFINS'],
    });

    expect(all.components).toEqual([
      expect.objectContaining({ code: 'IPI', selected: true, unitAmount: '3.25' }),
      expect.objectContaining({
        code: 'ICMS',
        selected: true,
        taxBase: '80.00',
        unitAmount: '9.60',
      }),
      expect.objectContaining({
        code: 'PIS_COFINS',
        selected: true,
        taxBase: '80.00',
        unitAmount: '7.40',
      }),
    ]);
    expect(all.additiveTaxUnitAmount).toBe('20.25');
    expect(all.finalUnitPrice).toBe('100.25');
    expect(withoutIpi.additiveTaxUnitAmount).toBe('17.00');
    expect(withoutIpi.finalUnitPrice).toBe('97.00');
  });

  it('arredonda em decimal sem usar aritmética binária do navegador', () => {
    const result = calculateOrderTaxes({
      referenceUnitPrice: '0.10',
      negotiatedUnitPrice: '0.10',
      components: [
        component({
          code: 'ICMS',
          calculationMode: 'RATE_ON_UNIT_PRICE',
          rate: '12.34567891',
          sourceUnitAmount: '0.01',
        }),
      ],
    });

    expect(result.components[0]?.unitAmount).toBe('0.01');
    expect(result.finalUnitPrice).toBe('0.11');
  });
});
