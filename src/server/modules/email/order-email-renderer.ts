export const ORDER_EMAIL_TEMPLATE_VERSION = 'order-v1';

import type { AppliedTaxComponentSnapshot } from '../../../shared/tax-components.js';

export interface OrderEmailRenderInput {
  number: string;
  submittedAt: Date;
  customer: { code: string; name: string; city: string | null; state: string | null };
  creator: { name: string; email: string };
  note: string | null;
  totalQuantity: string;
  totalAmount: string;
  items: Array<{
    code: string;
    description: string;
    reference: string | null;
    quantity: string;
    unit: string | null;
    negotiatedUnitPrice: string;
    finalUnitPrice?: string;
    taxes?: {
      pis: { selected: boolean; rate: string; unitAmount: string };
      cofins: { selected: boolean; rate: string; unitAmount: string };
      icms: { selected: boolean; rate: string; unitAmount: string };
      ipi: { selected: boolean; rate: string; unitAmount: string };
      totalUnitAmount: string;
    } | null;
    taxComponents?: AppliedTaxComponentSnapshot[];
    subtotal: string;
  }>;
}

export interface RenderedOrderEmail {
  subject: string;
  html: string;
  text: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function cleanText(value: string): string {
  return [...value]
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127);
    })
    .join('')
    .trim();
}

function cleanHeader(value: string): string {
  return cleanText(value)
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 180);
}

function formatQuantity(value: string): string {
  const [whole = '0', fraction = ''] = value.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const significantFraction = fraction.replace(/0+$/, '');
  return `${grouped}${significantFraction ? `,${significantFraction}` : ''}`;
}

function formatMoney(value: string): string {
  return `R$ ${Number(value).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDateTime(value: Date): string {
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value ?? '';
  return `${part('day')}/${part('month')}/${part('year')} as ${part('hour')}:${part('minute')}h`;
}

function taxDescription(item: OrderEmailRenderInput['items'][number]): string {
  const components = item.taxComponents ?? [];
  if (components.length) {
    const pis = components.find((component) => component.code === 'PIS');
    const cofins = components.find((component) => component.code === 'COFINS');
    const displayComponents =
      pis && cofins
        ? [
            ...components.filter(
              (component) => component.code !== 'PIS' && component.code !== 'COFINS',
            ),
            {
              ...pis,
              code: 'PIS_COFINS' as const,
              selected: pis.selected || cofins.selected,
              rate:
                pis.rate === null && cofins.rate === null
                  ? null
                  : String(Number(pis.rate ?? 0) + Number(cofins.rate ?? 0)),
              unitAmount: String(Number(pis.unitAmount) + Number(cofins.unitAmount)),
              includedInPrice: pis.includedInPrice && cofins.includedInPrice,
              displayOrder: Math.min(pis.displayOrder, cofins.displayOrder),
            },
          ].sort((left, right) => left.displayOrder - right.displayOrder)
        : components;
    return displayComponents
      .map((component) => {
        const rate = component.rate ? ` ${Number(component.rate).toLocaleString('pt-BR')}%` : '';
        const status = !component.selected
          ? 'não selecionado'
          : component.includedInPrice
            ? `incluído (${formatMoney(component.unitAmount)})`
            : formatMoney(component.unitAmount);
        const label = component.code === 'PIS_COFINS' ? 'PIS/COFINS' : component.code;
        return `${label}${rate}: ${status}`;
      })
      .join(' · ');
  }
  return '';
}

export class OrderEmailRenderer {
  readonly version = ORDER_EMAIL_TEMPLATE_VERSION;

  render(input: OrderEmailRenderInput): RenderedOrderEmail {
    const subject = cleanHeader(`Pedido ${input.number} - ${input.customer.name}`);
    const rows = input.items
      .map(
        (item) => `<tr>
<td style="padding:8px;border:1px solid #d7dde5">${escapeHtml(cleanText(item.code))}</td>
<td style="padding:8px;border:1px solid #d7dde5">${escapeHtml(cleanText(item.description))}</td>
<td style="padding:8px;border:1px solid #d7dde5">${escapeHtml(cleanText(item.reference || '—'))}</td>
<td style="padding:8px;border:1px solid #d7dde5;text-align:right">${escapeHtml(formatQuantity(item.quantity))}${item.unit ? ` ${escapeHtml(cleanText(item.unit))}` : ''}</td>
<td style="padding:8px;border:1px solid #d7dde5;text-align:right">${escapeHtml(formatMoney(item.negotiatedUnitPrice))}</td>
<td style="width:145px;padding:8px;border:1px solid #d7dde5;text-align:right">${escapeHtml(formatMoney(item.finalUnitPrice ?? item.negotiatedUnitPrice))}${taxDescription(item) ? `<br><small>${escapeHtml(taxDescription(item))}</small>` : ''}</td>
<td style="width:165px;padding:8px;border:1px solid #d7dde5;text-align:right;white-space:nowrap">${escapeHtml(formatMoney(item.subtotal))}</td>
</tr>`,
      )
      .join('');
    const location = [input.customer.city, input.customer.state].filter(Boolean).join(' / ');
    const note = input.note ? cleanText(input.note) : 'Sem observação.';
    const summaryRow = `<tr>
<td colspan="5" style="padding:8px;border:1px solid #d7dde5;background:#f8fafc"></td>
<td style="width:145px;padding:10px 8px;border:1px solid #d7dde5;background:#f8fafc;text-align:right;vertical-align:middle;white-space:nowrap"><strong>Total de itens:</strong> ${escapeHtml(formatQuantity(input.totalQuantity))}</td>
<td style="width:165px;padding:10px 8px;border:1px solid #d7dde5;background:#f8fafc;text-align:right;vertical-align:middle;white-space:nowrap"><strong>Valor Total:</strong> <span style="font-size:18px;font-weight:700;color:#182230">${escapeHtml(formatMoney(input.totalAmount))}</span></td>
</tr>`;
    const html = `<!doctype html><html lang="pt-BR"><body style="font-family:Arial,sans-serif;color:#182230">
<main style="max-width:900px;margin:auto"><h1 style="font-size:22px">Pedido ${escapeHtml(input.number)}</h1>
<p><strong>Cliente:</strong> ${escapeHtml(cleanText(input.customer.code))} - ${escapeHtml(cleanText(input.customer.name))}${location ? `<br><strong>Local:</strong> ${escapeHtml(cleanText(location))}` : ''}</p>
<p><strong>Emissor:</strong> ${escapeHtml(cleanText(input.creator.name))} (${escapeHtml(cleanText(input.creator.email))})<br><strong>Data:</strong> ${escapeHtml(formatDateTime(input.submittedAt))}</p>
<table style="width:100%;border-collapse:collapse"><thead><tr><th style="padding:8px;border:1px solid #d7dde5">Codigo</th><th style="padding:8px;border:1px solid #d7dde5">Descricao</th><th style="padding:8px;border:1px solid #d7dde5">Referência</th><th style="padding:8px;border:1px solid #d7dde5">Quantidade</th><th style="padding:8px;border:1px solid #d7dde5">Preço unitário</th><th style="width:145px;padding:8px;border:1px solid #d7dde5;white-space:nowrap">Preço com impostos</th><th style="width:165px;padding:8px;border:1px solid #d7dde5;white-space:nowrap">Subtotal</th></tr></thead><tbody>${rows}${summaryRow}</tbody></table>
<p><strong>Observação:</strong><br>${escapeHtml(note).replaceAll('\n', '<br>')}</p></main></body></html>`;
    const itemLines = input.items.map(
      (item) =>
        `- ${cleanText(item.code)} | ${cleanText(item.description)} | Referência: ${cleanText(item.reference || '—')} | ${formatQuantity(item.quantity)}${item.unit ? ` ${cleanText(item.unit)}` : ''} | Preço unitário: ${formatMoney(item.negotiatedUnitPrice)} | Preço com impostos: ${formatMoney(item.finalUnitPrice ?? item.negotiatedUnitPrice)}${taxDescription(item) ? ` | Tributos: ${taxDescription(item)}` : ''} | Subtotal: ${formatMoney(item.subtotal)}`,
    );
    const text = [
      `Pedido ${input.number}`,
      `Cliente: ${cleanText(input.customer.code)} - ${cleanText(input.customer.name)}`,
      ...(location ? [`Local: ${cleanText(location)}`] : []),
      `Emissor: ${cleanText(input.creator.name)} (${cleanText(input.creator.email)})`,
      `Data: ${formatDateTime(input.submittedAt)}`,
      '',
      'Itens:',
      ...itemLines,
      '',
      `Total de itens: ${formatQuantity(input.totalQuantity)}`,
      `Valor Total: ${formatMoney(input.totalAmount)}`,
      `Observação: ${note}`,
    ].join('\n');
    return { subject, html, text };
  }
}
