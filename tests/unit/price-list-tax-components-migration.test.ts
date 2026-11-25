import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

const migrationPath = 'prisma/migrations/20261120120000_price_list_tax_components/migration.sql';

describe('price-list tax components migration', () => {
  it('is additive and does not reinterpret historical fiscal values', async () => {
    const migration = await readFile(migrationPath, 'utf8');

    expect(migration).not.toMatch(/\bDROP\s+(?:TABLE|COLUMN)\b/i);
    expect(migration).not.toMatch(
      /\bUPDATE\s+`?(?:price_list_items|order_items|order_price_approval_items)`?/i,
    );
    expect(migration).toContain("DEFAULT 'LEGACY_UNKNOWN'");
    expect(migration).toContain('`technical_information` VARCHAR(2000) NULL');
    expect(migration).toContain('`commercially_available` BOOLEAN NULL');
    expect(migration).toContain('`version_image_id` CHAR(36) NULL');
  });

  it('stores version and immutable snapshot components with sufficient precision', async () => {
    const migration = await readFile(migrationPath, 'utf8');

    expect(migration).toContain('CREATE TABLE `price_list_item_tax_components`');
    expect(migration).toContain('CREATE TABLE `order_item_tax_components`');
    expect(migration).toContain('CREATE TABLE `order_price_approval_item_tax_components`');
    expect(migration).toContain('`rate` DECIMAL(15, 8) NULL');
    expect(migration).toContain('`source_unit_amount` DECIMAL(25, 8) NULL');
    expect(migration).toContain('`tax_base` DECIMAL(25, 8) NULL');
    expect(migration).toContain('`source_tax_base` DECIMAL(25, 8) NULL');
    expect(migration).toContain('ON DELETE CASCADE ON UPDATE CASCADE');
  });

  it('prevents duplicate tax codes within each owning item', async () => {
    const migration = await readFile(migrationPath, 'utf8');

    expect(migration).toMatch(
      /UNIQUE INDEX `price_list_item_tax_components_price_list_item_id_code_key` \(`price_list_item_id`, `code`\)/,
    );
    expect(migration).toMatch(
      /UNIQUE INDEX `order_item_tax_components_order_item_id_code_key` \(`order_item_id`, `code`\)/,
    );
    expect(migration).toMatch(
      /UNIQUE INDEX `approval_item_tax_code_uq` \(`order_approval_item_id`, `code`\)/,
    );
  });
});
