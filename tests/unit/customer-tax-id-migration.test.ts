import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

describe('migração do documento CPF/CNPJ', () => {
  it('amplia a coluna existente sem renomear, apagar dados ou recriar vínculos', async () => {
    const migration = await readFile(
      resolve(process.cwd(), 'prisma/migrations/20261119190000_customer_cpf_cnpj/migration.sql'),
      'utf8',
    );
    const schema = await readFile(resolve(process.cwd(), 'prisma/schema.prisma'), 'utf8');

    expect(migration).toMatch(/MODIFY COLUMN `cnpj` VARCHAR\(14\) NULL/i);
    expect(migration).not.toMatch(/\b(?:DROP|DELETE|TRUNCATE|RENAME)\b/i);
    expect(migration).not.toMatch(/\b(?:CREATE|DROP)\s+INDEX\b/i);
    expect(schema).toContain('taxId                 String?');
    expect(schema).toContain('@map("cnpj") @db.VarChar(14)');
    expect(schema).toContain('@@index([taxId])');
    expect(schema).not.toContain('@@unique([taxId])');
  });
});
