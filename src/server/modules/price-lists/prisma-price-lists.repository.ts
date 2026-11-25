import { randomUUID } from 'node:crypto';

import { Prisma, type PrismaClient } from '@prisma/client';

import { AppError } from '../../errors/app-error.js';
import { imageReference } from '../../../shared/media.js';
import type { TaxCalculationMode, TaxComponentCode } from '../../../shared/tax-components.js';
import { createMediaAsset } from '../media/media-asset-writer.js';
import { taxComponentsForItem } from './price-list-import-analysis.js';
import type {
  CreatePriceListRecordInput,
  ImportPriceListVersionInput,
  PriceListMutationContext,
  PriceListRecord,
  PriceListsRepository,
  PriceListVersionRecord,
  PersistedPriceListImportSummary,
  UpdatePriceListRecordInput,
} from './price-lists.types.js';

const priceListInclude = {
  classes: { include: { customerClass: true } },
  segments: { include: { customerSegment: true } },
  versions: {
    orderBy: { version: 'desc' as const },
    include: { importedBy: { select: { name: true } } },
  },
} satisfies Prisma.PriceListInclude;

type PrismaPriceListRecord = Prisma.PriceListGetPayload<{ include: typeof priceListInclude }>;

const PRODUCT_IMPORT_BATCH_SIZE = 200;

function batches<T>(items: T[], size = PRODUCT_IMPORT_BATCH_SIZE): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

function mapPriceList(record: PrismaPriceListRecord): PriceListRecord {
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    type: record.type,
    active: record.active,
    minimumOrderQuantity: record.minimumOrderQuantity,
    maximumOrderQuantity: record.maximumOrderQuantity,
    activeVersionId: record.activeVersionId,
    classes: record.classes.map(({ customerClass }) => customerClass),
    segments: record.segments.map(({ customerSegment }) => customerSegment),
    versions: record.versions,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function audit(
  context: PriceListMutationContext,
  action: string,
  entityId: string,
  metadata: Prisma.InputJsonObject,
) {
  return {
    actorUserId: context.actor.id,
    action,
    entityType: 'price_list',
    entityId,
    metadata,
    requestId: context.requestId,
  };
}

function translateUnique(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    throw new AppError(409, 'PRICE_LIST_CODE_ALREADY_USED', 'O código da lista já está em uso.', {
      code: ['Escolha outro código.'],
    });
  }
  throw error;
}

export class PrismaPriceListsRepository implements PriceListsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(): Promise<PriceListRecord[]> {
    const records = await this.prisma.priceList.findMany({
      orderBy: [{ name: 'asc' }, { code: 'asc' }],
      include: priceListInclude,
    });
    return records.map(mapPriceList);
  }

  async findById(id: string): Promise<PriceListRecord | null> {
    const record = await this.prisma.priceList.findUnique({
      where: { id },
      include: priceListInclude,
    });
    return record ? mapPriceList(record) : null;
  }

  findClasses(ids: string[]) {
    return this.prisma.customerClass.findMany({ where: { id: { in: ids } } });
  }

  findSegments(ids: string[]) {
    return this.prisma.customerSegment.findMany({ where: { id: { in: ids } } });
  }

  async findVersion(id: string): Promise<PriceListVersionRecord | null> {
    return this.prisma.priceListVersion.findUnique({
      where: { id },
      include: { importedBy: { select: { name: true } } },
    });
  }

  async findVersionByHash(
    priceListId: string,
    fileHash: string,
  ): Promise<PriceListVersionRecord | null> {
    return this.prisma.priceListVersion.findUnique({
      where: { priceListId_fileHash: { priceListId, fileHash } },
      include: { importedBy: { select: { name: true } } },
    });
  }

  findProductsByCodes(codes: string[]) {
    if (codes.length === 0) return Promise.resolve([]);
    return this.prisma.product
      .findMany({
        where: { code: { in: codes } },
        select: {
          code: true,
          technicalInformation: true,
          currentImageId: true,
          currentImage: { select: { sourceSha256: true, origin: true } },
        },
      })
      .then((products) =>
        products.map(({ currentImage, ...product }) => ({
          ...product,
          currentImageSourceSha256: currentImage?.sourceSha256 ?? null,
          currentImageOrigin: currentImage?.origin ?? null,
        })),
      );
  }

  async listVersionItems(
    versionId: string,
    query: { search: string; page: number; pageSize: number },
  ) {
    const search = query.search.trim();
    const where: Prisma.PriceListItemWhereInput = {
      priceListVersionId: versionId,
      ...(search
        ? {
            OR: [
              { productCode: { contains: search } },
              { description: { contains: search } },
              { reference: { contains: search } },
            ],
          }
        : {}),
    };
    const [total, items] = await Promise.all([
      this.prisma.priceListItem.count({ where }),
      this.prisma.priceListItem.findMany({
        where,
        orderBy: [{ sourceRow: 'asc' }, { productCode: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          productCode: true,
          description: true,
          minimumPrice: true,
          normalPrice: true,
          reference: true,
          technicalInformation: true,
          unitPrice: true,
          commerciallyAvailable: true,
          pisRate: true,
          cofinsRate: true,
          ipiRate: true,
          ipiIncluded: true,
          icmsRate: true,
          sourceRow: true,
          versionImage: {
            select: { id: true, width: true, height: true, createdAt: true },
          },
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
        },
      }),
    ]);
    return {
      total,
      items: items.map(({ versionImage, taxComponents, ...item }) => ({
        ...item,
        versionImage: versionImage ? imageReference(versionImage) : null,
        taxComponents: taxComponents.map((component) => ({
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
      })),
    };
  }

  async importVersion(
    input: ImportPriceListVersionInput,
    context: PriceListMutationContext,
  ): Promise<PersistedPriceListImportSummary> {
    try {
      return await this.prisma.$transaction(
        async (transaction) => {
          await transaction.$queryRaw(
            Prisma.sql`SELECT \`id\` FROM \`price_lists\` WHERE \`id\` = ${input.list.id} FOR UPDATE`,
          );
          const lockedList = await transaction.priceList.findUnique({
            where: { id: input.list.id },
            select: { active: true, updatedAt: true },
          });
          if (
            !lockedList?.active ||
            lockedList.updatedAt.getTime() !== input.expectedListUpdatedAt.getTime()
          ) {
            throw new AppError(
              409,
              'PRICE_LIST_CHANGED_AFTER_PREVIEW',
              'A lista foi alterada depois da prévia. Gere uma nova prévia antes de confirmar.',
            );
          }
          const duplicate = await transaction.priceListVersion.findUnique({
            where: {
              priceListId_fileHash: {
                priceListId: input.list.id,
                fileHash: input.upload.fileHash,
              },
            },
            select: { version: true },
          });
          if (duplicate) {
            throw new AppError(
              409,
              'PRICE_LIST_FILE_ALREADY_IMPORTED',
              `Este arquivo já foi importado como versão ${duplicate.version}.`,
            );
          }

          const latest = await transaction.priceListVersion.aggregate({
            where: { priceListId: input.list.id },
            _max: { version: true },
          });
          const version = (latest._max.version ?? 0) + 1;
          const id = randomUUID();
          const products =
            input.list.type === 'STANDALONE_PRODUCT'
              ? await transaction.product.findMany({
                  where: { code: { in: input.items.map(({ code }) => code) } },
                  select: {
                    id: true,
                    code: true,
                    currentImageId: true,
                    currentImage: { select: { origin: true } },
                  },
                })
              : [];
          const productsByCode = new Map(products.map((product) => [product.code, product]));
          const preparedByCode = new Map(
            input.imageAnalysis.prepared.map((prepared) => [prepared.code, prepared]),
          );
          for (const prepared of input.imageAnalysis.prepared) {
            const current = productsByCode.get(prepared.code);
            if ((current?.currentImageId ?? null) !== prepared.expectedCurrentImageId) {
              throw new AppError(
                409,
                'PRICE_LIST_IMAGE_CHANGED_AFTER_PREVIEW',
                `A foto atual do produto ${prepared.code} mudou depois da prévia.`,
              );
            }
          }

          const assetByHash = new Map<string, string>();
          let createdImageCount = 0;
          let reusedImageCount = 0;
          for (const prepared of input.imageAnalysis.prepared) {
            if (assetByHash.has(prepared.sourceSha256)) continue;
            const existing = await transaction.mediaAsset.findFirst({
              where: { sourceSha256: prepared.sourceSha256 },
              select: { id: true },
              orderBy: { createdAt: 'asc' },
            });
            if (existing) {
              assetByHash.set(prepared.sourceSha256, existing.id);
              reusedImageCount += 1;
            } else {
              assetByHash.set(
                prepared.sourceSha256,
                await createMediaAsset(
                  transaction,
                  prepared.media,
                  context.actor.id,
                  'PRICE_LIST_IMPORT',
                ),
              );
              createdImageCount += 1;
            }
          }

          const itemRows = input.items.map((item) => {
            const prepared = preparedByCode.get(item.code);
            const current = productsByCode.get(item.code);
            const versionImageId = prepared
              ? prepared.status === 'REUSE_CURRENT' && current?.currentImageId
                ? current.currentImageId
                : (assetByHash.get(prepared.sourceSha256) ?? null)
              : null;
            return {
              id: randomUUID(),
              productCode: item.code,
              description: item.description,
              technicalInformation:
                'technicalInformation' in item ? (item.technicalInformation ?? null) : null,
              minimumPrice: 'minimumPrice' in item ? new Prisma.Decimal(item.minimumPrice) : null,
              normalPrice: 'normalPrice' in item ? new Prisma.Decimal(item.normalPrice) : null,
              reference: 'reference' in item ? item.reference : null,
              unitPrice: 'unitPrice' in item ? new Prisma.Decimal(item.unitPrice) : null,
              commerciallyAvailable:
                'commerciallyAvailable' in item
                  ? (item.commerciallyAvailable ?? item.unitPrice !== 0)
                  : null,
              versionImageId,
              pisRate: 'pisRate' in item ? new Prisma.Decimal(item.pisRate) : new Prisma.Decimal(0),
              cofinsRate:
                'cofinsRate' in item ? new Prisma.Decimal(item.cofinsRate) : new Prisma.Decimal(0),
              ipiRate: 'ipiRate' in item ? new Prisma.Decimal(item.ipiRate) : null,
              ipiIncluded: 'ipiIncluded' in item ? item.ipiIncluded : null,
              icmsRate:
                'icmsRate' in item ? new Prisma.Decimal(item.icmsRate) : new Prisma.Decimal(0),
              sourceRow: item.sourceRow,
              rawData: item.rawData,
            };
          });

          const taxRows = input.items.flatMap((item, index) =>
            taxComponentsForItem(item, input.taxPolicy).map((component) => ({
              id: randomUUID(),
              priceListItemId: itemRows[index]!.id,
              code: component.code,
              calculationMode: component.calculationMode,
              rate: component.rate === null ? null : new Prisma.Decimal(component.rate),
              sourceUnitAmount:
                component.sourceUnitAmount === null
                  ? null
                  : new Prisma.Decimal(component.sourceUnitAmount),
              sourceTaxBase:
                component.sourceTaxBase === null
                  ? null
                  : new Prisma.Decimal(component.sourceTaxBase),
              includedInPrice: component.includedInPrice,
              sourceLabel: component.sourceLabel,
              sourceColumn: component.sourceColumn,
              displayOrder: component.displayOrder,
            })),
          );

          if (input.list.type === 'STANDALONE_PRODUCT') {
            const productRows = input.items.map((item, index) => {
              if (!('unitPrice' in item)) {
                throw new AppError(
                  422,
                  'PRICE_LIST_ITEM_TYPE_MISMATCH',
                  'Um item não corresponde ao tipo da lista.',
                );
              }
              const prepared = preparedByCode.get(item.code);
              const current = productsByCode.get(item.code);
              const sourceAssetId = prepared
                ? (assetByHash.get(prepared.sourceSha256) ?? current?.currentImageId ?? null)
                : null;
              const replaceCurrent =
                prepared?.status === 'NEW_IMAGE' ||
                prepared?.status === 'REPLACE_IMPORTED' ||
                prepared?.status === 'REPLACE_MANUAL';
              return {
                id: randomUUID(),
                code: item.code,
                description: item.description || item.code,
                reference: item.reference || null,
                technicalInformation: item.technicalInformation ?? null,
                technicalInformationSourceItemId: item.technicalInformation
                  ? itemRows[index]!.id
                  : null,
                currentImageId: replaceCurrent ? sourceAssetId : null,
              };
            });
            for (const batch of batches(productRows)) {
              const values = batch.map(
                (row) =>
                  Prisma.sql`(${row.id}, ${row.code}, ${row.description}, ${row.reference}, NULL, ${row.technicalInformation}, ${row.technicalInformationSourceItemId}, ${row.currentImageId}, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
              );
              await transaction.$executeRaw(Prisma.sql`
              INSERT INTO products
                (id, code, description, reference, unit, technical_information,
                 technical_information_source_item_id, current_image_id, first_seen_at, last_seen_at)
              VALUES ${Prisma.join(values)}
              ON DUPLICATE KEY UPDATE
                description = VALUES(description),
                reference = VALUES(reference),
                technical_information = COALESCE(VALUES(technical_information), technical_information),
                technical_information_source_item_id = COALESCE(
                  VALUES(technical_information_source_item_id),
                  technical_information_source_item_id
                ),
                current_image_id = COALESCE(VALUES(current_image_id), current_image_id),
                last_seen_at = VALUES(last_seen_at)
            `);
            }
          }

          const created = await transaction.priceListVersion.create({
            data: {
              id,
              priceListId: input.list.id,
              version,
              fileName: input.upload.fileName,
              mimeType: input.upload.mimeType,
              fileSize: input.upload.buffer.length,
              fileHash: input.upload.fileHash,
              sourceFile: Uint8Array.from(input.upload.buffer),
              itemCount: input.items.length,
              importedByUserId: context.actor.id,
              items: { createMany: { data: itemRows } },
            },
            include: { importedBy: { select: { name: true } } },
          });
          if (taxRows.length > 0) {
            await transaction.priceListItemTaxComponent.createMany({ data: taxRows });
          }

          // Listas migradas continuam legíveis pela aplicação anterior durante o rollback.
          if (input.list.type === 'KIT_COMPONENT') {
            const legacyProfile = await transaction.priceProfile.findUnique({
              where: { id: input.list.id },
              select: { id: true },
            });
            if (legacyProfile) {
              const legacyItems = input.items.map((item, index) => {
                if (!('minimumPrice' in item)) {
                  throw new AppError(
                    422,
                    'PRICE_LIST_ITEM_TYPE_MISMATCH',
                    'Um item não corresponde ao tipo da lista.',
                  );
                }
                return {
                  id: itemRows[index]!.id,
                  productCode: item.code,
                  minimumPrice: new Prisma.Decimal(item.minimumPrice),
                  normalPrice: new Prisma.Decimal(item.normalPrice),
                  sourceRow: item.sourceRow,
                  rawData: item.rawData,
                };
              });
              await transaction.priceMatrixVersion.create({
                data: {
                  id,
                  profileId: input.list.id,
                  version,
                  fileName: input.upload.fileName,
                  mimeType: input.upload.mimeType,
                  fileSize: input.upload.buffer.length,
                  fileHash: input.upload.fileHash,
                  sourceFile: Uint8Array.from(input.upload.buffer),
                  itemCount: input.items.length,
                  importedByUserId: context.actor.id,
                  items: { createMany: { data: legacyItems } },
                },
              });
              await transaction.priceProfile.update({
                where: { id: legacyProfile.id },
                data: { activeMatrixVersionId: id },
              });
            }
          }

          await transaction.priceList.update({
            where: { id: input.list.id },
            data: { activeVersionId: id },
          });
          await transaction.auditLog.create({
            data: {
              actorUserId: context.actor.id,
              action: 'PRICE_LIST_VERSION_IMPORTED',
              entityType: 'price_list_version',
              entityId: id,
              metadata: {
                priceListId: input.list.id,
                version,
                fileHash: input.upload.fileHash,
                itemCount: input.items.length,
                warningCodes: input.warnings.map(({ code }) => code),
                unavailableItemCount: itemRows.filter(
                  ({ commerciallyAvailable }) => commerciallyAvailable === false,
                ).length,
                taxComponentCount: taxRows.length,
                imageCreatedCount: createdImageCount,
                imageReusedCount: reusedImageCount,
                imagePreservedCurrentCount: input.imageAnalysis.summary.keptCurrentCount,
                imageIncompatibleCount: input.imageAnalysis.summary.incompatibleCount,
                profile: input.profile ?? null,
                taxPolicyCode: input.taxPolicy.code,
              },
              requestId: context.requestId,
            },
          });
          return {
            version: created,
            unavailableItemCount: itemRows.filter(
              ({ commerciallyAvailable }) => commerciallyAvailable === false,
            ).length,
            taxComponentCount: taxRows.length,
            images: {
              createdCount: createdImageCount,
              reusedCount: reusedImageCount,
              preservedCurrentCount: input.imageAnalysis.summary.keptCurrentCount,
              incompatibleCount: input.imageAnalysis.summary.incompatibleCount,
            },
          };
        },
        {
          maxWait: 5_000,
          timeout: 60_000,
        },
      );
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppError(
          409,
          'PRICE_LIST_IMPORT_CONFLICT',
          'O arquivo já foi importado ou outra importação ocorreu ao mesmo tempo.',
        );
      }
      throw error;
    }
  }

  async create(
    input: CreatePriceListRecordInput,
    context: PriceListMutationContext,
  ): Promise<string> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const created = await transaction.priceList.create({
          data: {
            code: input.code,
            name: input.name,
            type: input.type,
            active: input.active,
            minimumOrderQuantity: input.minimumOrderQuantity,
            maximumOrderQuantity: input.maximumOrderQuantity,
            ...(input.customerClassIds.length > 0
              ? {
                  classes: {
                    createMany: {
                      data: input.customerClassIds.map((customerClassId) => ({ customerClassId })),
                    },
                  },
                }
              : {}),
            ...(input.customerSegmentIds.length > 0
              ? {
                  segments: {
                    createMany: {
                      data: input.customerSegmentIds.map((customerSegmentId) => ({
                        customerSegmentId,
                      })),
                    },
                  },
                }
              : {}),
          },
          select: { id: true },
        });
        await transaction.auditLog.create({
          data: audit(context, 'PRICE_LIST_CREATED', created.id, {
            code: input.code,
            type: input.type,
          }),
        });
        return created.id;
      });
    } catch (error) {
      translateUnique(error);
    }
  }

  async update(
    id: string,
    input: UpdatePriceListRecordInput,
    context: PriceListMutationContext,
  ): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      const data: Prisma.PriceListUpdateInput = {};
      if (input.name !== undefined) data.name = input.name;
      if (input.minimumOrderQuantity !== undefined)
        data.minimumOrderQuantity = input.minimumOrderQuantity;
      if (input.maximumOrderQuantity !== undefined)
        data.maximumOrderQuantity = input.maximumOrderQuantity;
      await transaction.priceList.update({ where: { id }, data });
      if (input.customerClassIds) {
        await transaction.priceListClass.deleteMany({ where: { priceListId: id } });
        if (input.customerClassIds.length > 0)
          await transaction.priceListClass.createMany({
            data: input.customerClassIds.map((customerClassId) => ({
              priceListId: id,
              customerClassId,
            })),
          });
      }
      if (input.customerSegmentIds) {
        await transaction.priceListSegment.deleteMany({ where: { priceListId: id } });
        if (input.customerSegmentIds.length > 0)
          await transaction.priceListSegment.createMany({
            data: input.customerSegmentIds.map((customerSegmentId) => ({
              priceListId: id,
              customerSegmentId,
            })),
          });
      }
      await transaction.auditLog.create({
        data: audit(context, 'PRICE_LIST_UPDATED', id, {
          fields: Object.keys(input),
        }),
      });
    });
  }

  async setActive(id: string, active: boolean, context: PriceListMutationContext): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.priceList.update({ where: { id }, data: { active } }),
      this.prisma.auditLog.create({
        data: audit(context, active ? 'PRICE_LIST_ACTIVATED' : 'PRICE_LIST_DEACTIVATED', id, {
          active,
        }),
      }),
    ]);
  }

  async setActiveVersion(
    id: string,
    versionId: string | null,
    context: PriceListMutationContext,
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.priceList.update({ where: { id }, data: { activeVersionId: versionId } }),
      this.prisma.auditLog.create({
        data: audit(context, 'PRICE_LIST_ACTIVE_VERSION_CHANGED', id, { versionId }),
      }),
    ]);
  }
}
