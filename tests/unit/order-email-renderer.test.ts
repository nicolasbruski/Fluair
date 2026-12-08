import { describe, expect, it } from 'vitest';

import { OrderEmailRenderer } from '../../src/server/modules/email/order-email-renderer.js';

describe('OrderEmailRenderer', () => {
  it('escapa conteudo variavel no HTML e preserva os dados essenciais no texto', () => {
    const rendered = new OrderEmailRenderer().render({
      number: 'PED-2026-000001',
      submittedAt: new Date('2026-09-29T18:00:00.000Z'),
      customer: { code: 'CLI-1', name: '<script>cliente</script>', city: 'Curitiba', state: 'PR' },
      creator: { name: 'Ana & Cia', email: 'ana@example.com' },
      note: '<img src=x onerror=alert(1)>\nLinha 2',
      totalQuantity: '2.0000',
      totalAmount: '1234.5000',
      items: [
        {
          code: 'P-1',
          description: '<b>Produto</b>',
          reference: 'REF&1',
          quantity: '2.0000',
          unit: 'UN',
          negotiatedUnitPrice: '617.2500',
          subtotal: '1234.5000',
        },
      ],
    });

    expect(rendered.subject).not.toContain('\n');
    expect(rendered.html).toContain('&lt;script&gt;cliente&lt;/script&gt;');
    expect(rendered.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).not.toContain('javascript:');
    expect(rendered.text).toContain('PED-2026-000001');
    expect(rendered.text).toContain('P-1 | <b>Produto</b>');
    expect(rendered.text).toContain('Data: 29/09/2026 as 15:00h');
    expect(rendered.text).toContain(
      'P-1 | <b>Produto</b> | Referência: REF&1 | 2 UN | Preço unitário: R$ 617,25 | Preço com impostos: R$ 617,25 | Subtotal: R$ 1.234,50',
    );
    expect(rendered.html).toContain(
      '<th style="padding:8px;border:1px solid #d7dde5">Referência</th>',
    );
    expect(rendered.html).toContain('REF&amp;1');
    expect(rendered.text).toContain('Total de itens: 2');
    expect(rendered.text).toContain('Valor Total: R$ 1.234,50');
    expect(rendered.html).not.toContain('Quantidade total:');
    expect(rendered.html).toMatch(
      /<tbody>[\s\S]*<tr>[\s\S]*<td colspan="5"[\s\S]*<td[^>]*white-space:nowrap[^>]*><strong>Total de itens:<\/strong> 2<\/td>[\s\S]*<td[^>]*white-space:nowrap[^>]*><strong>Valor Total:<\/strong> <span[^>]*font-size:18px[^>]*>R\$ 1\.234,50<\/span><\/td>[\s\S]*<\/tr><\/tbody>/,
    );
    expect(rendered.html).toContain(
      'width:145px;padding:8px;border:1px solid #d7dde5;white-space:nowrap">Preço com impostos',
    );
    expect(rendered.html).toContain(
      'width:165px;padding:8px;border:1px solid #d7dde5;white-space:nowrap">Subtotal',
    );
    expect(rendered.html).not.toMatch(/<\/table>\s*<p><strong>Total de itens:/);
    expect(rendered.html).not.toMatch(/<img|<script|attachment/i);
  });

  it('converte a data UTC para o horario de Sao Paulo', () => {
    const rendered = new OrderEmailRenderer().render({
      number: 'PED-2026-000002',
      submittedAt: new Date('2026-10-02T15:14:37.148Z'),
      customer: { code: 'CLI-2', name: 'Cliente', city: null, state: null },
      creator: { name: 'Ana', email: 'ana@example.com' },
      note: null,
      totalQuantity: '1.5000',
      totalAmount: '277.0000',
      items: [
        {
          code: 'P-2',
          description: 'Produto',
          reference: null,
          quantity: '1.5000',
          unit: null,
          negotiatedUnitPrice: '135.0000',
          subtotal: '202.5000',
        },
      ],
    });

    expect(rendered.text).toContain('Data: 02/10/2026 as 12:14h');
    expect(rendered.text).toContain(
      'P-2 | Produto | Referência: — | 1,5 | Preço unitário: R$ 135,00 | Preço com impostos: R$ 135,00 | Subtotal: R$ 202,50',
    );
    expect(rendered.text).toContain('Total de itens: 1,5');
    expect(rendered.text).toContain('Valor Total: R$ 277,00');
  });

  it('separa o preço-base do valor com impostos sem exibir o detalhamento tributário', () => {
    const rendered = new OrderEmailRenderer().render({
      number: 'PED-2026-000003',
      submittedAt: new Date('2026-10-07T12:00:00.000Z'),
      customer: { code: 'CLI-3', name: 'Cliente', city: null, state: null },
      creator: { name: 'Ana', email: 'ana@example.com' },
      note: null,
      totalQuantity: '1.0000',
      totalAmount: '118.5000',
      items: [
        {
          code: 'P-3',
          description: 'Produto tributado',
          reference: 'VRE-9932',
          quantity: '1.0000',
          unit: 'UN',
          negotiatedUnitPrice: '100.0000',
          finalUnitPrice: '118.5000',
          taxes: {
            pis: { selected: true, rate: '1.6500', unitAmount: '1.6500' },
            cofins: { selected: true, rate: '7.6000', unitAmount: '7.6000' },
            icms: { selected: false, rate: '18.0000', unitAmount: '0.0000' },
            ipi: { selected: true, rate: '9.2500', unitAmount: '9.2500' },
            totalUnitAmount: '18.5000',
          },
          subtotal: '118.5000',
        },
      ],
    });

    expect(rendered.html).toContain('Preço unitário');
    expect(rendered.html).toContain('Referência');
    expect(rendered.html).toContain('VRE-9932');
    expect(rendered.html).toContain('Preço com impostos');
    expect(rendered.html).toContain('R$ 100,00');
    expect(rendered.html).toContain('R$ 118,50');
    expect(rendered.html).not.toContain('PIS');
    expect(rendered.html).not.toContain('COFINS');
    expect(rendered.html).not.toContain('IPI');
    expect(rendered.html).not.toContain('1.6500%');
    expect(rendered.text).toContain('Preço unitário: R$ 100,00');
    expect(rendered.text).toContain('Referência: VRE-9932');
    expect(rendered.text).toContain('Preço com impostos: R$ 118,50');
    expect(rendered.text).not.toContain('PIS');
  });

  it('renderiza o snapshot normalizado sem consultar a lista atual', () => {
    const rendered = new OrderEmailRenderer().render({
      number: 'PED-2026-000004',
      submittedAt: new Date('2026-11-20T12:00:00.000Z'),
      customer: { code: 'CLI-4', name: 'Cliente', city: null, state: null },
      creator: { name: 'Ana', email: 'ana@example.com' },
      note: null,
      totalQuantity: '1.0000',
      totalAmount: '113.2500',
      items: [
        {
          code: 'P-4',
          description: 'Produto com fotografia fiscal',
          reference: null,
          quantity: '1.0000',
          unit: 'UN',
          negotiatedUnitPrice: '100.0000',
          finalUnitPrice: '113.2500',
          taxComponents: [
            {
              code: 'PIS_COFINS',
              calculationMode: 'RATE_ON_UNIT_PRICE',
              selected: true,
              rate: '9.25000000',
              sourceUnitAmount: '9.25000000',
              taxBase: '100.00000000',
              unitAmount: '9.25000000',
              includedInPrice: false,
              displayOrder: 1,
            },
            {
              code: 'IPI',
              calculationMode: 'FIXED_SOURCE_UNIT_AMOUNT',
              selected: true,
              rate: '3.25000000',
              sourceUnitAmount: '4.00000000',
              taxBase: null,
              unitAmount: '4.00000000',
              includedInPrice: false,
              displayOrder: 2,
            },
          ],
          subtotal: '113.2500',
        },
      ],
    });

    expect(rendered.html).toContain('PIS/COFINS 9,25%: R$ 9,25');
    expect(rendered.html).toContain('IPI 3,25%: R$ 4,00');
    expect(rendered.text).toContain('Tributos: PIS/COFINS 9,25%: R$ 9,25 · IPI 3,25%: R$ 4,00');
  });

  it('agrupa PIS e COFINS legados em uma unica informacao no e-mail', () => {
    const rendered = new OrderEmailRenderer().render({
      number: 'PED-2026-000005',
      submittedAt: new Date('2026-11-20T12:00:00.000Z'),
      customer: { code: 'CLI-5', name: 'Cliente', city: null, state: null },
      creator: { name: 'Ana', email: 'ana@example.com' },
      note: null,
      totalQuantity: '1.0000',
      totalAmount: '109.2500',
      items: [
        {
          code: 'P-5',
          description: 'Produto com tributos legados',
          reference: null,
          quantity: '1.0000',
          unit: 'UN',
          negotiatedUnitPrice: '100.0000',
          finalUnitPrice: '109.2500',
          taxComponents: [
            {
              code: 'PIS',
              calculationMode: 'RATE_ON_UNIT_PRICE',
              selected: true,
              rate: '1.65000000',
              sourceUnitAmount: null,
              taxBase: '100.00000000',
              unitAmount: '1.65000000',
              includedInPrice: false,
              displayOrder: 1,
            },
            {
              code: 'COFINS',
              calculationMode: 'RATE_ON_UNIT_PRICE',
              selected: true,
              rate: '7.60000000',
              sourceUnitAmount: null,
              taxBase: '100.00000000',
              unitAmount: '7.60000000',
              includedInPrice: false,
              displayOrder: 2,
            },
          ],
          subtotal: '109.2500',
        },
      ],
    });

    expect(rendered.html).toContain('PIS/COFINS 9,25%: R$ 9,25');
    expect(rendered.text).toContain('Tributos: PIS/COFINS 9,25%: R$ 9,25');
    expect(rendered.html).not.toContain('PIS 1,65%');
    expect(rendered.html).not.toContain('COFINS 7,6%');
  });
});
