import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';

import { PrismaCustomersRepository } from '../../src/server/modules/customers/prisma-customers.repository.js';
import type { CustomerImportRowData } from '../../src/server/modules/customers/customers.types.js';

const row = (code: string, legalName = `Cliente ${code}`): CustomerImportRowData => ({
  code,
  legalName,
  taxId: null,
  city: null,
  state: null,
  segment: null,
  customerClassId: null,
  customerSegmentId: null,
});

describe('persistência da importação de clientes', () => {
  it('recalcula o plano na transação, grava em lotes e audita os totais efetivos', async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        ...row('IGUAL'),
      },
      {
        ...row('ALTERADO', 'Nome anterior'),
      },
    ]);
    const executeRaw = vi.fn().mockResolvedValue(0);
    const auditCreate = vi.fn().mockResolvedValue({});
    const transaction = {
      customer: { findMany },
      $executeRaw: executeRaw,
      auditLog: { create: auditCreate },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
      ),
    } as unknown as PrismaClient;
    const repository = new PrismaCustomersRepository(prisma);
    const rows = [row('IGUAL'), row('ALTERADO', 'Nome novo')];
    for (let index = 0; index < 201; index += 1) rows.push(row(`NOVO-${index}`));

    const result = await repository.commitImport({
      rows,
      audit: {
        actorUserId: '00000000-0000-4000-8000-000000000001',
        action: 'CUSTOMERS_IMPORTED',
        entityType: 'customer_import',
        entityId: 'a'.repeat(64),
        requestId: 'request-import',
        metadata: { fileName: 'clientes.xlsx', fileHash: 'a'.repeat(64) },
      },
    });

    expect(result).toEqual({
      outcome: 'success',
      createdCount: 201,
      updatedCount: 1,
      unchangedCount: 1,
    });
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(executeRaw).toHaveBeenCalledTimes(2);
    expect(auditCreate).toHaveBeenCalledTimes(1);
    const auditArgument: unknown = auditCreate.mock.calls[0]?.[0];
    expect(auditArgument).toEqual({
      data: {
        actorUserId: '00000000-0000-4000-8000-000000000001',
        action: 'CUSTOMERS_IMPORTED',
        entityType: 'customer_import',
        entityId: 'a'.repeat(64),
        requestId: 'request-import',
        metadata: {
          fileName: 'clientes.xlsx',
          fileHash: 'a'.repeat(64),
          createdCount: 201,
          updatedCount: 1,
          unchangedCount: 1,
        },
      },
    });
  });

  it('não executa escrita de cliente nem altera updatedAt quando tudo está inalterado', async () => {
    const unchanged = row('IGUAL');
    const executeRaw = vi.fn();
    const auditCreate = vi.fn().mockResolvedValue({});
    const transaction = {
      customer: { findMany: vi.fn().mockResolvedValue([unchanged]) },
      $executeRaw: executeRaw,
      auditLog: { create: auditCreate },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
      ),
    } as unknown as PrismaClient;

    const result = await new PrismaCustomersRepository(prisma).commitImport({
      rows: [unchanged],
      audit: {
        actorUserId: null,
        action: 'CUSTOMERS_IMPORTED',
        entityType: 'customer_import',
        entityId: 'b'.repeat(64),
        requestId: 'request-unchanged',
      },
    });

    expect(result).toMatchObject({ createdCount: 0, updatedCount: 0, unchangedCount: 1 });
    expect(executeRaw).not.toHaveBeenCalled();
    expect(auditCreate).toHaveBeenCalledTimes(1);
  });
});
