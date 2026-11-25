import type { NullableImageReference } from './media.js';
import type { PriceListTaxComponentSnapshot } from './tax-components.js';

export const CATALOG_FILTERS = ['ALL', 'KITS', 'PRODUCTS', 'WITHOUT_IMAGE'] as const;
export type CatalogFilter = (typeof CATALOG_FILTERS)[number];

export interface CatalogOrigin {
  id: string;
  code: string;
  name: string;
}

export interface CatalogProductOffer {
  priceList: CatalogOrigin & {
    minimumOrderQuantity: number | null;
    maximumOrderQuantity: number | null;
  };
  version: { id: string; version: number };
  unitPrice: string | null;
  commerciallyAvailable: boolean;
  taxComponents: PriceListTaxComponentSnapshot[];
}

export type CatalogItem =
  | {
      kind: 'KIT';
      entityId: string;
      code: string;
      description: string;
      reference: string | null;
      image: NullableImageReference;
      origins: CatalogOrigin[];
      compositionCalculationId: string;
      scope: 'STANDARD' | 'CUSTOMER_SPECIFIC';
    }
  | {
      kind: 'PRODUCT';
      entityId: string;
      code: string;
      description: string;
      reference: string | null;
      technicalInformation: string | null;
      image: NullableImageReference;
      origins: CatalogOrigin[];
      offers: CatalogProductOffer[];
      commerciallyAvailable: boolean;
    };

export interface CatalogEnvelope {
  data: { items: CatalogItem[] };
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}
