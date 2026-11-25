import { randomUUID } from 'node:crypto';

import { Prisma, type PrismaClient } from '@prisma/client';
import { parseFiscalDocument } from '../../../shared/fiscal-document.js';

import type { AuditInput } from '../auth/auth.types.js';
import type {
  CreateCustomerInput,
  CustomerClassificationsResult,
  CustomerClassificationLookup,
  CustomerListQuery,
  CustomerListResult,
  CustomerImportContext,
  CustomerImportCommitInput,
  CustomerImportCommitResult,
  CustomerImportRowData,
  CustomerMutationResult,
  CustomerRecord,
  CustomersRepository,
  SetCustomerActiveInput,
  UpdateCustomerInput,
} from './customers.types.js';

const customerRelations = {
  customerClass: true,
  customerSegment: true,
} satisfies Prisma.CustomerInclude;

function where(query: Omit<CustomerListQuery, 'page' | 'pageSize'>): Prisma.CustomerWhereInput {
  const parsedSearch = query.search ? parseFiscalDocument(query.search) : null;
  const taxIdSearch =
    parsedSearch?.valid && parsedSearch.value ? parsedSearch.value : (query.search ?? '');
  return {
    ...(query.status === 'all' ? {} : { active: query.status === 'active' }),
    ...(query.customerClassId ? { customerClassId: query.customerClassId } : {}),
    ...(query.customerSegmentId ? { customerSegmentId: query.customerSegmentId } : {}),
    ...(query.segment ? { segment: query.segment } : {}),
    ...(query.seller ? { seller: query.seller } : {}),
    ...(query.directOnly
      ? { representative: null }
      : query.representative
        ? { representative: query.representative }
        : {}),
    ...(query.search
      ? {
          OR: [
            { code: { contains: query.search } },
            { legalName: { contains: query.search } },
            { taxId: { contains: taxIdSearch } },
            { city: { contains: query.search } },
            { state: { contains: query.search } },
            { segment: { contains: query.search } },
            { seller: { contains: query.search } },
            { representative: { contains: query.search } },
          ],
        }
      : {}),
  };
}

function auditData(audit: AuditInput, entityId: string) {
  return {
    actorUserId: audit.actorUserId,
    action: audit.action,
    entityType: audit.entityType,
    entityId,
    requestId: audit.requestId,
    ...(audit.metadata ? { metadata: audit.metadata } : {}),
  };
}

function codeConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function importConflict(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === 'P2002' || error.code === 'P2034') return true;
  if (error.code !== 'P2010') return false;
  const metaCode = error.meta?.code;
  const databaseCode =
    typeof metaCode === 'string' || typeof metaCode === 'number' ? String(metaCode) : '';
  return ['1062', '1205', '1213'].includes(databaseCode);
}

function importFieldsChanged(
  current: {
    legalName: string;
    taxId: string | null;
    city: string | null;
    state: string | null;
    segment: string | null;
    customerClassId: string | null;
    customerSegmentId: string | null;
  },
  row: CustomerImportRowData,
): boolean {
  return (
    current.legalName !== row.legalName ||
    current.taxId !== row.taxId ||
    current.city !== row.city ||
    current.state !== row.state ||
    current.segment !== row.segment ||
    current.customerClassId !== row.customerClassId ||
    current.customerSegmentId !== row.customerSegmentId
  );
}

function batches<T>(items: T[], size = 200): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size)
    result.push(items.slice(index, index + size));
  return result;
}

async function facets(prisma: PrismaClient): Promise<CustomerListResult['filters']> {
  const [segments, sellers, representatives] = await Promise.all([
    prisma.customer.findMany({
      where: { segment: { not: null } },
      distinct: ['segment'],
      select: { segment: true },
      orderBy: { segment: 'asc' },
    }),
    prisma.customer.findMany({
      where: { seller: { not: null } },
      distinct: ['seller'],
      select: { seller: true },
      orderBy: { seller: 'asc' },
    }),
    prisma.customer.findMany({
      where: { representative: { not: null } },
      distinct: ['representative'],
      select: { representative: true },
      orderBy: { representative: 'asc' },
    }),
  ]);
  return {
    segments: segments.flatMap((item) => (item.segment ? [item.segment] : [])),
    sellers: sellers.flatMap((item) => (item.seller ? [item.seller] : [])),
    representatives: representatives.flatMap((item) =>
      item.representative ? [item.representative] : [],
    ),
  };
}

export class PrismaCustomersRepository implements CustomersRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listActiveClassifications(): Promise<CustomerClassificationsResult> {
    const select = { id: true, code: true, name: true, active: true } as const;
    const [customerClasses, customerSegments] = await Promise.all([
      this.prisma.customerClass.findMany({
        where: { active: true },
        select,
        orderBy: [{ name: 'asc' }, { code: 'asc' }],
      }),
      this.prisma.customerSegment.findMany({
        where: { active: true },
        select,
        orderBy: [{ name: 'asc' }, { code: 'asc' }],
      }),
    ]);
    return { customerClasses, customerSegments };
  }

  async findCustomerClass(reference: CustomerClassificationLookup) {
    return this.prisma.customerClass.findUnique({
      where: 'id' in reference ? { id: reference.id } : { code: reference.code },
    });
  }

  async findCustomerSegment(reference: CustomerClassificationLookup) {
    return this.prisma.customerSegment.findUnique({
      where: 'id' in reference ? { id: reference.id } : { code: reference.code },
    });
  }

  async findById(id: string): Promise<CustomerRecord | null> {
    return this.prisma.customer.findUnique({ where: { id }, include: customerRelations });
  }

  async importContext(codes: string[], taxIds: string[]): Promise<CustomerImportContext> {
    const customerMatches: Prisma.CustomerWhereInput[] = [
      ...(codes.length ? [{ code: { in: codes } }] : []),
      ...(taxIds.length ? [{ taxId: { in: taxIds } }] : []),
    ];
    const [customerClasses, customerSegments, customers] = await Promise.all([
      this.prisma.customerClass.findMany({ orderBy: { code: 'asc' } }),
      this.prisma.customerSegment.findMany({ orderBy: { code: 'asc' } }),
      this.prisma.customer.findMany({
        where: customerMatches.length ? { OR: customerMatches } : { id: { in: [] } },
        include: customerRelations,
      }),
    ]);
    return { customerClasses, customerSegments, customers };
  }

  async commitImport(input: CustomerImportCommitInput): Promise<CustomerImportCommitResult> {
    try {
      return await this.prisma.$transaction(
        async (transaction) => {
          const current = await transaction.customer.findMany({
            where: { code: { in: input.rows.map((row) => row.code) } },
            select: {
              code: true,
              legalName: true,
              taxId: true,
              city: true,
              state: true,
              segment: true,
              customerClassId: true,
              customerSegmentId: true,
            },
          });
          const currentByCode = new Map(current.map((customer) => [customer.code, customer]));
          const creates = input.rows.filter((row) => !currentByCode.has(row.code));
          const updates = input.rows.filter((row) => {
            const customer = currentByCode.get(row.code);
            return customer ? importFieldsChanged(customer, row) : false;
          });
          const changed = [...creates, ...updates];

          for (const batch of batches(changed)) {
            const values = batch.map(
              (row) =>
                Prisma.sql`(${randomUUID()}, ${row.code}, ${row.legalName}, ${row.taxId}, ${row.city}, ${row.state}, ${row.segment}, ${row.customerClassId}, ${row.customerSegmentId}, TRUE, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
            );
            await transaction.$executeRaw(Prisma.sql`
              INSERT INTO customers
                (id, code, legal_name, cnpj, city, state, segment, customer_class_id,
                 customer_segment_id, active, created_at, updated_at)
              VALUES ${Prisma.join(values)}
              ON DUPLICATE KEY UPDATE
                legal_name = VALUES(legal_name),
                cnpj = VALUES(cnpj),
                city = VALUES(city),
                state = VALUES(state),
                segment = VALUES(segment),
                customer_class_id = VALUES(customer_class_id),
                customer_segment_id = VALUES(customer_segment_id),
                updated_at = VALUES(updated_at)
            `);
          }

          const createdCount = creates.length;
          const updatedCount = updates.length;
          const unchangedCount = input.rows.length - createdCount - updatedCount;
          await transaction.auditLog.create({
            data: auditData(
              {
                ...input.audit,
                metadata: {
                  ...input.audit.metadata,
                  createdCount,
                  updatedCount,
                  unchangedCount,
                },
              },
              input.audit.entityId ?? input.audit.requestId,
            ),
          });
          return { outcome: 'success', createdCount, updatedCount, unchangedCount } as const;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 5_000,
          timeout: 60_000,
        },
      );
    } catch (error) {
      if (importConflict(error)) return { outcome: 'code_conflict' };
      throw error;
    }
  }

  async list(query: CustomerListQuery): Promise<CustomerListResult> {
    const criteria = where(query);
    const [customers, total, filters] = await Promise.all([
      this.prisma.customer.findMany({
        where: criteria,
        include: customerRelations,
        orderBy: [{ active: 'desc' }, { legalName: 'asc' }, { code: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.customer.count({ where: criteria }),
      facets(this.prisma),
    ]);
    return { customers, total, filters };
  }

  async listForExport(
    query: Omit<CustomerListQuery, 'page' | 'pageSize'>,
  ): Promise<CustomerRecord[]> {
    return this.prisma.customer.findMany({
      where: where(query),
      include: customerRelations,
      orderBy: [{ legalName: 'asc' }, { code: 'asc' }],
    });
  }

  async calculationLinks(id: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { id },
      select: {
        id: true,
        code: true,
        legalName: true,
        calculationLinks: {
          orderBy: { createdAt: 'desc' },
          select: {
            createdAt: true,
            classNameSnapshot: true,
            linkedBy: { select: { name: true } },
            calculationVersion: {
              select: {
                id: true,
                version: true,
                current: true,
                kitDescription: true,
                series: { select: { kit: { select: { code: true } }, priceList: true } },
                orderItems: {
                  where: { order: { customerId: id, status: 'SUBMITTED' } },
                  orderBy: [{ order: { submittedAt: 'desc' } }, { lineNumber: 'desc' }],
                  take: 1,
                  select: {
                    negotiatedUnitPrice: true,
                    order: {
                      select: { id: true, number: true, submittedAt: true },
                    },
                  },
                },
                items: {
                  orderBy: { lineNumber: 'asc' },
                  select: {
                    id: true,
                    productCode: true,
                    description: true,
                    quantity: true,
                    unit: true,
                    minimumUnitPrice: true,
                    normalUnitPrice: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!customer) return null;
    return {
      customer: { id: customer.id, code: customer.code, legalName: customer.legalName },
      calculations: customer.calculationLinks.map((link) => ({
        calculationId: link.calculationVersion.id,
        version: link.calculationVersion.version,
        current: link.calculationVersion.current,
        kitCode: link.calculationVersion.series.kit.code,
        kitDescription: link.calculationVersion.kitDescription,
        priceListName: link.calculationVersion.series.priceList.name,
        className: link.classNameSnapshot,
        linkedAt: link.createdAt.toISOString(),
        linkedBy: link.linkedBy.name,
        lastOrderPrice: link.calculationVersion.orderItems[0]
          ? {
              unitPrice: link.calculationVersion.orderItems[0].negotiatedUnitPrice.toFixed(4),
              orderId: link.calculationVersion.orderItems[0].order.id,
              orderNumber: link.calculationVersion.orderItems[0].order.number,
              orderedAt: link.calculationVersion.orderItems[0].order.submittedAt.toISOString(),
            }
          : null,
        items: link.calculationVersion.items.map((item) => ({
          id: item.id,
          code: item.productCode,
          description: item.description,
          quantity: item.quantity.toString(),
          unit: item.unit,
          minimumUnitPrice: item.minimumUnitPrice.toFixed(4),
          normalUnitPrice: item.normalUnitPrice.toFixed(4),
        })),
      })),
    };
  }

  async create(input: CreateCustomerInput): Promise<CustomerMutationResult> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const customer = await transaction.customer.create({
          data: {
            code: input.code,
            legalName: input.legalName,
            taxId: input.taxId,
            city: input.city,
            state: input.state,
            segment: input.segment,
            customerClassId: input.customerClassId ?? null,
            customerSegmentId: input.customerSegmentId ?? null,
            seller: input.seller,
            representative: input.representative,
            internalNote: input.internalNote,
            orderNote: input.orderNote,
          },
          include: customerRelations,
        });
        await transaction.auditLog.create({ data: auditData(input.audit, customer.id) });
        return { outcome: 'success', customer } as const;
      });
    } catch (error) {
      if (codeConflict(error)) return { outcome: 'code_conflict' };
      throw error;
    }
  }

  async update(input: UpdateCustomerInput): Promise<CustomerMutationResult> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const current = await transaction.customer.findUnique({ where: { id: input.id } });
        if (!current) return { outcome: 'not_found' } as const;
        const customer = await transaction.customer.update({
          where: { id: input.id },
          data: {
            code: input.code,
            legalName: input.legalName,
            taxId: input.taxId,
            city: input.city,
            state: input.state,
            segment: input.segment,
            ...(input.customerClassId !== undefined
              ? { customerClassId: input.customerClassId }
              : {}),
            ...(input.customerSegmentId !== undefined
              ? { customerSegmentId: input.customerSegmentId }
              : {}),
            seller: input.seller,
            representative: input.representative,
            internalNote: input.internalNote,
            orderNote: input.orderNote,
          },
          include: customerRelations,
        });
        await transaction.auditLog.create({ data: auditData(input.audit, customer.id) });
        return { outcome: 'success', customer } as const;
      });
    } catch (error) {
      if (codeConflict(error)) return { outcome: 'code_conflict' };
      throw error;
    }
  }

  async setActive(input: SetCustomerActiveInput): Promise<CustomerMutationResult> {
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.customer.findUnique({
        where: { id: input.id },
        include: customerRelations,
      });
      if (!current) return { outcome: 'not_found' } as const;
      if (current.active === input.active)
        return { outcome: 'success', customer: current } as const;
      const customer = await transaction.customer.update({
        where: { id: input.id },
        data: { active: input.active },
        include: customerRelations,
      });
      await transaction.auditLog.create({ data: auditData(input.audit, customer.id) });
      return { outcome: 'success', customer } as const;
    });
  }
}
