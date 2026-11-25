const normalize = (value: string): string =>
  value
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ');

const CLASS_ALIASES: Readonly<Record<string, string>> = {
  REVENDA: 'RESELLER',
  INDUSTRIA: 'IMPLEMENTER',
  'CONSUMIDOR FINAL': 'END_CONSUMER',
  EXPORTACAO: 'EXPORT',
};

const SEGMENT_ALIASES: Readonly<Record<string, string>> = {
  'AUTO PECAS': 'AUTO_PARTS',
  AUTOPECAS: 'AUTO_PARTS',
  AUTORIZADA: 'AUTHORIZED',
  'CONSUMIDOR FINAL': 'END_CONSUMER',
  DISTRIBUIDOR: 'DISTRIBUTOR',
  FROTISTA: 'FLEET_OWNER',
  IMPLEMENTADOR: 'IMPLEMENTER',
  'POSTO DE SERVICO': 'SERVICE_STATION',
  EXPORTACAO: 'EXPORT',
};

export function normalizeImportLabel(value: string): string {
  return normalize(value);
}

export function customerClassCode(value: string): string | null {
  return CLASS_ALIASES[normalize(value)] ?? null;
}

export function customerSegmentCode(value: string): string | null {
  return SEGMENT_ALIASES[normalize(value)] ?? null;
}

export const ACCEPTED_CUSTOMER_CLASSES = Object.keys(CLASS_ALIASES);
export const ACCEPTED_CUSTOMER_SEGMENTS = Object.keys(SEGMENT_ALIASES);
