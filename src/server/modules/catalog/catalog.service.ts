import type { PrismaClient } from '@prisma/client';

import type {
  CatalogEnvelope,
  CatalogItem,
  CatalogOrigin,
  CatalogProductOffer,
} from '../../../shared/catalog.js';
import { imageReference } from '../../../shared/media.js';
import type { TaxCalculationMode, TaxComponentCode } from '../../../shared/tax-components.js';
import type { CatalogQuery } from './catalog.schemas.js';

const imageSelect = { id: true, width: true, height: true, createdAt: true } as const;

function uniqueOrigins(origins: CatalogOrigin[]): CatalogOrigin[] {
  return [...new Map(origins.map((origin) => [origin.id, origin])).values()].sort((a, b) =>
    a.name.localeCompare(b.name, 'pt-BR'),
  );
}

function productOffer(offer: {
  unitPrice: { toString(): string } | null;
  commerciallyAvailable: boolean | null;
  priceListVersion: {
    id: string;
    version: number;
    priceList: {
      id: string;
      code: string;
      name: string;
      minimumOrderQuantity: number | null;
      maximumOrderQuantity: number | null;
    };
  };
  taxComponents: Array<{
    code: string;
    calculationMode: string;
    rate: { toString(): string } | null;
    sourceUnitAmount: { toString(): string } | null;
    sourceTaxBase: { toString(): string } | null;
    includedInPrice: boolean;
    sourceLabel: string | null;
    sourceColumn: number | null;
    displayOrder: number;
  }>;
}): CatalogProductOffer {
  const unitPrice = offer.unitPrice?.toString() ?? null;
  return {
    priceList: offer.priceListVersion.priceList,
    version: { id: offer.priceListVersion.id, version: offer.priceListVersion.version },
    unitPrice,
    commerciallyAvailable:
      offer.commerciallyAvailable ?? (unitPrice !== null && Number(unitPrice) > 0),
    taxComponents: (offer.taxComponents ?? []).map((component) => ({
      code: component.code as TaxComponentCode,
      calculationMode: component.calculationMode as TaxCalculationMode,
      rate: component.rate?.toString() ?? null,
      sourceUnitAmount: component.sourceUnitAmount?.toString() ?? null,
      sourceTaxBase: component.sourceTaxBase?.toString() ?? null,
      includedInPrice: component.includedInPrice,
      sourceLabel: component.sourceLabel,
      sourceColumn: component.sourceColumn,
      displayOrder: component.displayOrder,
    })),
  };
}

export class CatalogService {
  constructor(private readonly prisma: PrismaClient) {}

  async list(query: CatalogQuery): Promise<CatalogEnvelope> {
    const includeKits =
      query.filter === 'ALL' || query.filter === 'KITS' || query.filter === 'WITHOUT_IMAGE';
    const includeProducts =
      query.filter === 'ALL' || query.filter === 'PRODUCTS' || query.filter === 'WITHOUT_IMAGE';
    const search = query.search.trim();

    const [offers, kits] = await Promise.all([
      includeProducts
        ? this.prisma.priceListItem.findMany({
            where: {
              priceListVersion: {
                activeForLists: { some: { active: true, type: 'STANDALONE_PRODUCT' } },
              },
            },
            orderBy: [{ productCode: 'asc' }, { priceListVersion: { createdAt: 'desc' } }],
            select: {
              productCode: true,
              unitPrice: true,
              commerciallyAvailable: true,
              taxComponents: {
                orderBy: [{ displayOrder: 'asc' }, { code: 'asc' }],
                select: {
                  code: true,
                  calculationMode: true,
                  rate: true,
                  sourceUnitAmount: true,
                  sourceTaxBase: true,
                  includedInPrice: true,
                  sourceLabel: true,
                  sourceColumn: true,
                  displayOrder: true,
                },
              },
              priceListVersion: {
                select: {
                  id: true,
                  version: true,
                  priceList: {
                    select: {
                      id: true,
                      code: true,
                      name: true,
                      minimumOrderQuantity: true,
                      maximumOrderQuantity: true,
                    },
                  },
                },
              },
            },
          })
        : Promise.resolve([]),
      includeKits
        ? this.prisma.kit.findMany({
            where: {
              ...(query.filter === 'WITHOUT_IMAGE' ? { currentImageId: null } : {}),
              ...(search
                ? {
                    OR: [
                      { code: { contains: search } },
                      { description: { contains: search } },
                      { reference: { contains: search } },
                      {
                        calculationSeries: {
                          some: {
                            calculations: {
                              some: {
                                current: true,
                                catalogVisible: true,
                                catalogDescription: { contains: search },
                              },
                            },
                          },
                        },
                      },
                    ],
                  }
                : {}),
              calculationSeries: {
                some: {
                  priceList: { active: true, type: 'KIT_COMPONENT' },
                  calculations: { some: { current: true, catalogVisible: true } },
                },
              },
            },
            orderBy: { code: 'asc' },
            select: {
              id: true,
              code: true,
              description: true,
              reference: true,
              currentImage: { select: imageSelect },
              calculationSeries: {
                where: {
                  priceList: { active: true, type: 'KIT_COMPONENT' },
                  calculations: { some: { current: true, catalogVisible: true } },
                },
                orderBy: { priceList: { name: 'asc' } },
                select: {
                  priceList: { select: { id: true, code: true, name: true } },
                  calculations: {
                    where: { current: true, catalogVisible: true },
                    orderBy: { createdAt: 'desc' },
                    take: 1,
                    select: { id: true, catalogScope: true, catalogDescription: true },
                  },
                },
              },
            },
          })
        : Promise.resolve([]),
    ]);

    const offersByProduct = new Map<string, CatalogProductOffer[]>();
    for (const offer of offers) {
      const productOffers = offersByProduct.get(offer.productCode) ?? [];
      productOffers.push(productOffer(offer));
      offersByProduct.set(offer.productCode, productOffers);
    }

    const products =
      includeProducts && offersByProduct.size
        ? await this.prisma.product.findMany({
            where: {
              code: { in: [...offersByProduct.keys()] },
              ...(query.filter === 'WITHOUT_IMAGE' ? { currentImageId: null } : {}),
              ...(search
                ? {
                    OR: [
                      { code: { contains: search } },
                      { description: { contains: search } },
                      { reference: { contains: search } },
                    ],
                  }
                : {}),
            },
            orderBy: { code: 'asc' },
            select: {
              id: true,
              code: true,
              description: true,
              reference: true,
              technicalInformation: true,
              currentImage: { select: imageSelect },
            },
          })
        : [];

    const items: CatalogItem[] = [
      ...kits.flatMap((kit): CatalogItem[] => {
        const availableSeries = kit.calculationSeries.filter((series) => series.calculations[0]);
        const calculation = availableSeries[0]?.calculations[0];
        if (!calculation) return [];
        return [
          {
            kind: 'KIT',
            entityId: kit.id,
            code: kit.code,
            description: calculation.catalogDescription ?? kit.description,
            reference: kit.reference,
            image: kit.currentImage ? imageReference(kit.currentImage) : null,
            origins: uniqueOrigins(availableSeries.map((series) => series.priceList)),
            compositionCalculationId: calculation.id,
            scope: calculation.catalogScope,
          },
        ];
      }),
      ...products.map((product): CatalogItem => {
        const productOffers = offersByProduct.get(product.code) ?? [];
        return {
          kind: 'PRODUCT',
          entityId: product.id,
          code: product.code,
          description: product.description,
          reference: product.reference,
          technicalInformation: product.technicalInformation,
          image: product.currentImage ? imageReference(product.currentImage) : null,
          origins: uniqueOrigins(productOffers.map(({ priceList }) => priceList)),
          offers: productOffers,
          commerciallyAvailable: productOffers.some(
            ({ commerciallyAvailable }) => commerciallyAvailable,
          ),
        };
      }),
    ].sort((a, b) => a.code.localeCompare(b.code, 'pt-BR') || a.kind.localeCompare(b.kind));

    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
    const page = Math.min(query.page, totalPages);
    const start = (page - 1) * query.pageSize;
    return {
      data: { items: items.slice(start, start + query.pageSize) },
      pagination: { page, pageSize: query.pageSize, total, totalPages },
    };
  }
}
