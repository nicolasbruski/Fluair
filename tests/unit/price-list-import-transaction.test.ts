import type { PrismaClient } from '@prisma/client';
import { describe, expect, it } from 'vitest';

import { taxPolicyForProfile } from '../../src/server/modules/price-lists/price-list-import-analysis.js';
import { PrismaPriceListsRepository } from '../../src/server/modules/price-lists/prisma-price-lists.repository.js';
import type {
  ImportPriceListVersionInput,
  PriceListMutationContext,
} from '../../src/server/modules/price-lists/price-lists.types.js';

interface TransactionState {
  activeVersionId: string | null;
  versions: Array<{ id: string; version: number }>;
  items: unknown[];
  taxComponents: unknown[];
  audits: unknown[];
}

function fixture(failAudit = false) {
  const updatedAt = new Date('2026-11-20T12:00:00.000Z');
  let state: TransactionState = {
    activeVersionId: 'previous-version',
    versions: [],
    items: [],
    taxComponents: [],
    audits: [],
  };
  let transactionOptions: { maxWait?: number; timeout?: number } | undefined;
  let rawExecutionCount = 0;
  const transaction = {
    $queryRaw: async () => [{ id: 'list-1' }],
    $executeRaw: async () => {
      rawExecutionCount += 1;
      return 1;
    },
    product: { findMany: async () => [] },
    priceList: {
      findUnique: async () => ({ active: true, updatedAt }),
      update: async ({ data }: { data: { activeVersionId: string } }) => {
        state.activeVersionId = data.activeVersionId;
      },
    },
    priceListVersion: {
      findUnique: async () => null,
      aggregate: async () => ({ _max: { version: null } }),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const items = (data.items as { createMany: { data: unknown[] } }).createMany.data;
        state.versions.push({ id: data.id as string, version: data.version as number });
        state.items.push(...items);
        return {
          ...data,
          importedBy: { name: 'Administradora' },
          createdAt: new Date('2026-11-20T12:01:00.000Z'),
        };
      },
    },
    priceListItemTaxComponent: {
      createMany: async ({ data }: { data: unknown[] }) => {
        state.taxComponents.push(...data);
      },
    },
    priceProfile: { findUnique: async () => null },
    auditLog: {
      create: async ({ data }: { data: unknown }) => {
        if (failAudit) throw new Error('Falha simulada na auditoria.');
        state.audits.push(data);
      },
    },
  };
  const prisma = {
    $transaction: async <T>(
      callback: (tx: typeof transaction) => Promise<T>,
      options?: { maxWait?: number; timeout?: number },
    ) => {
      transactionOptions = options;
      const before = structuredClone(state);
      try {
        return await callback(transaction);
      } catch (error) {
        state = before;
        throw error;
      }
    },
  } as unknown as PrismaClient;
  return {
    prisma,
    state: () => state,
    transactionOptions: () => transactionOptions,
    rawExecutionCount: () => rawExecutionCount,
    updatedAt,
  };
}

function input(updatedAt: Date): ImportPriceListVersionInput {
  return {
    list: {
      id: 'list-1',
      code: 'TEST',
      name: 'Teste',
      type: 'KIT_COMPONENT',
      active: true,
      minimumOrderQuantity: null,
      maximumOrderQuantity: null,
      activeVersionId: 'previous-version',
      classes: [],
      segments: [],
      versions: [],
      createdAt: updatedAt,
      updatedAt,
    },
    upload: {
      buffer: Buffer.from('planilha'),
      fileName: 'lista.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileHash: 'a'.repeat(64),
      format: 'XLSX',
    },
    items: [
      {
        code: 'ITEM-1',
        description: 'Item',
        minimumPrice: 10,
        normalPrice: 20,
        pisRate: 1.65,
        cofinsRate: 7.6,
        ipiRate: 3.25,
        ipiIncluded: false,
        icmsRate: 12,
        sourceRow: 2,
        rawData: [],
      },
    ],
    warnings: [],
    profile: 'FLAT_KIT_COMPONENT_V1',
    taxPolicy: taxPolicyForProfile('FLAT_KIT_COMPONENT_V1'),
    imageAnalysis: {
      summary: {
        referencedCount: 0,
        validCount: 0,
        incompatibleCount: 0,
        missingCount: 0,
        duplicateHashCount: 0,
        firstProductImageCount: 0,
        currentImageConflictCount: 0,
        reusableCurrentCount: 0,
        importedImageConflictCount: 0,
        manualImageConflictCount: 0,
        keptCurrentCount: 0,
        sourceBytes: 0,
        uniqueSourceBytes: 0,
      },
      results: [],
      fingerprint: 'b'.repeat(64),
      errors: [],
      warnings: [],
      prepared: [],
    },
    expectedListUpdatedAt: updatedAt,
  };
}

const context: PriceListMutationContext = {
  actor: {
    id: 'user-1',
    name: 'Administradora',
    email: 'admin@fluair.test',
    roleCode: 'ADMINISTRATOR',
    permissions: ['matrix.manage'],
  },
  requestId: 'request-1',
};

describe('transação de confirmação da lista', () => {
  it('grava versão, item, componentes, ativação e auditoria juntos', async () => {
    const fake = fixture();
    const result = await new PrismaPriceListsRepository(fake.prisma).importVersion(
      input(fake.updatedAt),
      context,
    );

    expect(result).toMatchObject({ unavailableItemCount: 0, taxComponentCount: 4 });
    expect(fake.state().versions).toHaveLength(1);
    expect(fake.state().items).toHaveLength(1);
    expect(fake.state().taxComponents).toHaveLength(4);
    expect(fake.state().activeVersionId).toBe(result.version.id);
    expect(fake.state().audits).toHaveLength(1);
    expect(fake.transactionOptions()).toEqual({ maxWait: 5_000, timeout: 60_000 });
  });

  it('reverte todas as gravações quando a auditoria falha', async () => {
    const fake = fixture(true);
    await expect(
      new PrismaPriceListsRepository(fake.prisma).importVersion(input(fake.updatedAt), context),
    ).rejects.toThrow('Falha simulada na auditoria.');

    expect(fake.state()).toEqual({
      activeVersionId: 'previous-version',
      versions: [],
      items: [],
      taxComponents: [],
      audits: [],
    });
  });

  it('grava um catálogo comercial grande em lotes dentro da janela estendida', async () => {
    const fake = fixture();
    const catalog = input(fake.updatedAt);
    catalog.list.type = 'STANDALONE_PRODUCT';
    catalog.profile = 'COMMERCIAL_CATALOG_V1';
    catalog.taxPolicy = taxPolicyForProfile('COMMERCIAL_CATALOG_V1');
    catalog.items = Array.from({ length: 407 }, (_, index) => ({
      code: `ITEM-${String(index + 1).padStart(3, '0')}`,
      description: `Item ${index + 1}`,
      technicalInformation: `Informação ${index + 1}`,
      reference: `REF-${index + 1}`,
      unitPrice: 100,
      commerciallyAvailable: true,
      pisRate: 0,
      cofinsRate: 9.25,
      ipiRate: 3.25,
      ipiIncluded: false,
      icmsRate: 12,
      sourceRow: index + 2,
      rawData: [],
      taxComponents: [],
    }));

    const result = await new PrismaPriceListsRepository(fake.prisma).importVersion(
      catalog,
      context,
    );

    expect(result.version.itemCount).toBe(407);
    expect(fake.rawExecutionCount()).toBe(3);
    expect(fake.transactionOptions()).toEqual({ maxWait: 5_000, timeout: 60_000 });
  });
});
