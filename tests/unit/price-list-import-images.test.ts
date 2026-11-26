import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { analyzePriceListImages } from '../../src/server/modules/price-lists/price-list-import-images.js';
import type {
  ParsedPriceListWorkbook,
  StandaloneProductListItemInput,
} from '../../src/server/modules/pricing/spreadsheet-parser.js';
import { safeImageFixture } from '../fixtures/media.js';

function item(code: string, sourceRow: number): StandaloneProductListItemInput {
  return {
    code,
    description: code,
    reference: code,
    technicalInformation: null,
    unitPrice: 10,
    commerciallyAvailable: true,
    pisRate: 0,
    cofinsRate: 0,
    ipiRate: 0,
    ipiIncluded: false,
    icmsRate: 0,
    sourceRow,
    rawData: [],
    taxComponents: [],
  };
}

describe('prévia de imagens de lista ODS', () => {
  it('associa imagens aos produtos do perfil plano avulso', async () => {
    const png = await safeImageFixture('png', 20, 10);
    const parsed: ParsedPriceListWorkbook = {
      type: 'STANDALONE_PRODUCT',
      profile: 'FLAT_STANDALONE_V1',
      format: 'ODS',
      sheetName: 'Implementador',
      warnings: [],
      items: [item('FLAT-01', 3)],
      imageReferences: [
        {
          path: 'Pictures/foto.png',
          mimeType: 'image/png',
          sheetName: 'Implementador',
          row: 3,
          column: 1,
          frame: 'Foto',
          data: png,
        },
      ],
    };

    const result = await analyzePriceListImages(parsed, []);

    expect(result.errors).toEqual([]);
    expect(result.summary).toMatchObject({
      referencedCount: 1,
      validCount: 1,
      firstProductImageCount: 1,
    });
    expect(result.results).toEqual([
      expect.objectContaining({ code: 'FLAT-01', status: 'NEW_IMAGE', representation: 'PNG' }),
    ]);
    expect(result.prepared).toEqual([
      expect.objectContaining({ code: 'FLAT-01', status: 'NEW_IMAGE' }),
    ]);
  });

  it('prefere PNG ao EMF, deduplica bytes e preserva conflito manual', async () => {
    const png = await safeImageFixture('png', 20, 10);
    const hash = createHash('sha256').update(png).digest('hex');
    const parsed: ParsedPriceListWorkbook = {
      type: 'STANDALONE_PRODUCT',
      profile: 'COMMERCIAL_CATALOG_V1',
      format: 'ODS',
      sheetName: 'Catálogo',
      warnings: [],
      items: [item('MANUAL', 8), item('SAME', 9), item('NONE', 10)],
      imageReferences: [
        {
          path: 'Pictures/foto.emf',
          mimeType: 'image/x-emf',
          sheetName: 'Catálogo',
          row: 8,
          column: 1,
          frame: 'Foto 1',
          data: Buffer.from('emf'),
        },
        {
          path: 'Pictures/foto.png',
          mimeType: 'image/png',
          sheetName: 'Catálogo',
          row: 8,
          column: 1,
          frame: 'Foto 1',
          data: png,
        },
        {
          path: 'Pictures/repetida.png',
          mimeType: 'image/png',
          sheetName: 'Catálogo',
          row: 9,
          column: 1,
          frame: 'Foto 2',
          data: png,
        },
      ],
    };

    const result = await analyzePriceListImages(parsed, [
      {
        code: 'MANUAL',
        technicalInformation: null,
        currentImageId: 'manual-id',
        currentImageSourceSha256: 'f'.repeat(64),
        currentImageOrigin: 'MANUAL_UPLOAD',
      },
      {
        code: 'SAME',
        technicalInformation: null,
        currentImageId: 'same-id',
        currentImageSourceSha256: hash,
        currentImageOrigin: 'PRICE_LIST_IMPORT',
      },
    ]);

    expect(result.errors).toEqual([]);
    expect(result.summary).toMatchObject({
      referencedCount: 2,
      validCount: 2,
      missingCount: 1,
      duplicateHashCount: 1,
      reusableCurrentCount: 1,
      manualImageConflictCount: 1,
      keptCurrentCount: 1,
      uniqueSourceBytes: png.length,
    });
    expect(result.results).toEqual([
      expect.objectContaining({
        code: 'MANUAL',
        status: 'KEEP_MANUAL',
        representation: 'PNG',
        conflictPolicy: 'KEEP_CURRENT',
      }),
      expect.objectContaining({ code: 'SAME', status: 'REUSE_CURRENT' }),
      expect.objectContaining({ code: 'NONE', status: 'NO_SOURCE_IMAGE' }),
    ]);
    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'MANUAL_IMAGE_PRESERVED', row: 8 }),
        expect.objectContaining({ code: 'PRODUCT_WITHOUT_SOURCE_IMAGE', row: 10 }),
      ]),
    );
    expect(result.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  });

  it('diagnostica EMF sem alternativa, imagem corrompida, órfã e múltiplas molduras', async () => {
    const parsed: ParsedPriceListWorkbook = {
      type: 'STANDALONE_PRODUCT',
      profile: 'COMMERCIAL_CATALOG_V1',
      format: 'ODS',
      sheetName: 'Dados',
      warnings: [],
      items: [item('EMF', 2), item('BAD', 3), item('MULTI', 4)],
      imageReferences: [
        {
          path: 'Pictures/a.emf',
          sheetName: 'Dados',
          row: 2,
          frame: 'A',
          data: Buffer.from('emf'),
        },
        {
          path: 'Pictures/b.png',
          sheetName: 'Dados',
          row: 3,
          frame: 'B',
          data: Buffer.from('bad'),
        },
        {
          path: 'Pictures/c.png',
          sheetName: 'Dados',
          row: 4,
          frame: 'C',
          data: Buffer.from('bad-c'),
        },
        {
          path: 'Pictures/d.png',
          sheetName: 'Dados',
          row: 4,
          frame: 'D',
          data: Buffer.from('bad-d'),
        },
        {
          path: 'Pictures/orphan.emf',
          sheetName: 'Dados',
          row: 99,
          frame: 'E',
          data: Buffer.from('emf'),
        },
      ],
    };

    const result = await analyzePriceListImages(parsed, []);

    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'EMF_IMAGE_IGNORED', row: 2 }),
        expect.objectContaining({ code: 'IMAGE_WITHOUT_PRODUCT', row: 99 }),
      ]),
    );
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'IMAGE_FORMAT_NOT_ALLOWED', row: 3 }),
        expect.objectContaining({ code: 'MULTIPLE_PRODUCT_IMAGES', row: 4 }),
      ]),
    );
    expect(result.summary.incompatibleCount).toBe(3);
  });

  it('inclui a substituição manual explícita no resultado e no fingerprint', async () => {
    const png = await safeImageFixture('png', 20, 10);
    const parsed: ParsedPriceListWorkbook = {
      type: 'STANDALONE_PRODUCT',
      profile: 'COMMERCIAL_CATALOG_V1',
      format: 'ODS',
      sheetName: 'Catálogo',
      warnings: [],
      items: [item('MANUAL', 8)],
      imageReferences: [
        {
          path: 'Pictures/foto.png',
          mimeType: 'image/png',
          sheetName: 'Catálogo',
          row: 8,
          column: 1,
          frame: 'Foto',
          data: png,
        },
      ],
    };
    const product = {
      code: 'MANUAL',
      technicalInformation: null,
      currentImageId: 'manual-id',
      currentImageSourceSha256: 'f'.repeat(64),
      currentImageOrigin: 'MANUAL_UPLOAD' as const,
    };

    const kept = await analyzePriceListImages(parsed, [product]);
    const replaced = await analyzePriceListImages(parsed, [product], 'USE_SOURCE');

    expect(replaced.results[0]).toMatchObject({
      status: 'REPLACE_MANUAL',
      conflictPolicy: 'USE_SOURCE',
    });
    expect(replaced.summary.keptCurrentCount).toBe(0);
    expect(replaced.warnings).toContainEqual(
      expect.objectContaining({ code: 'MANUAL_IMAGE_REPLACEMENT_SELECTED', row: 8 }),
    );
    expect(replaced.fingerprint).not.toBe(kept.fingerprint);
  });
});
