import { createHash } from 'node:crypto';
import path from 'node:path';

import type {
  ManualImageConflictPolicy,
  PriceListImportImageResult,
  PriceListImportImageSummary,
  SpreadsheetDiagnostic,
} from '../../../shared/pricing.js';
import { detectImageFormat, processImage } from '../media/image-processor.js';
import type { ProcessedMedia } from '../media/media.types.js';
import type { ParsedPriceListWorkbook } from '../pricing/spreadsheet-parser.js';
import type { WorkbookImageReference } from '../pricing/spreadsheet-workbook.js';
import type { ExistingProductForImport } from './price-list-import-analysis.js';

export const PRICE_LIST_IMAGE_LIMITS = {
  maximumCount: 1_000,
  maximumAggregateBytes: 100 * 1024 * 1024,
} as const;

export interface PriceListImageAnalysis {
  summary: PriceListImportImageSummary;
  results: PriceListImportImageResult[];
  fingerprint: string;
  errors: SpreadsheetDiagnostic[];
  warnings: SpreadsheetDiagnostic[];
  prepared: PreparedPriceListImage[];
}

export interface PreparedPriceListImage {
  code: string;
  row: number;
  status: PriceListImportImageResult['status'];
  sourceSha256: string;
  expectedCurrentImageId: string | null;
  media: ProcessedMedia;
}

interface SelectedReference {
  reference: WorkbookImageReference;
  representation: PriceListImportImageResult['representation'];
}

function representation(reference: WorkbookImageReference): SelectedReference['representation'] {
  const extension = path.extname(reference.path).toLocaleLowerCase('en-US');
  if (extension === '.png' || reference.mimeType === 'image/png') return 'PNG';
  if (['.jpg', '.jpeg'].includes(extension) || reference.mimeType === 'image/jpeg') return 'JPEG';
  if (extension === '.webp' || reference.mimeType === 'image/webp') return 'WEBP';
  if (extension === '.emf' || reference.mimeType === 'image/x-emf') return 'EMF';
  return 'UNKNOWN';
}

function contentType(value: SelectedReference['representation']): string {
  if (value === 'PNG') return 'image/png';
  if (value === 'JPEG') return 'image/jpeg';
  if (value === 'WEBP') return 'image/webp';
  return 'application/octet-stream';
}

function selectFrameReference(references: WorkbookImageReference[]): SelectedReference {
  const choices = references.map((reference) => ({
    reference,
    representation: representation(reference),
  }));
  return (
    choices.find(({ representation }) => representation === 'PNG') ??
    choices.find(({ representation }) => representation === 'JPEG') ??
    choices.find(({ representation }) => representation === 'WEBP') ??
    choices.find(({ representation }) => representation === 'EMF') ??
    choices[0]!
  );
}

function emptySummary(): PriceListImportImageSummary {
  return {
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
  };
}

function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

export async function analyzePriceListImages(
  parsed: ParsedPriceListWorkbook,
  existingProducts: readonly ExistingProductForImport[],
  manualConflictPolicy: ManualImageConflictPolicy = 'KEEP_CURRENT',
): Promise<PriceListImageAnalysis> {
  const summary = emptySummary();
  const results: PriceListImportImageResult[] = [];
  const errors: SpreadsheetDiagnostic[] = [];
  const warnings: SpreadsheetDiagnostic[] = [];
  if (parsed.profile !== 'COMMERCIAL_CATALOG_V1' || parsed.format !== 'ODS') {
    return { summary, results, fingerprint: sha256('NO_IMAGES'), errors, warnings, prepared: [] };
  }
  const sheetName = parsed.sheetName ?? 'Planilha';

  const existingByCode = new Map(existingProducts.map((product) => [product.code, product]));
  const itemsByRow = new Map(parsed.items.map((item) => [item.sourceRow, item]));
  const frameGroups = new Map<string, WorkbookImageReference[]>();
  for (const reference of parsed.imageReferences ?? []) {
    if (reference.sheetName !== sheetName || reference.row === undefined) continue;
    const frameKey = `${reference.sheetName}:${reference.row}:${reference.column ?? 0}:${reference.frame ?? reference.path}`;
    const group = frameGroups.get(frameKey) ?? [];
    group.push(reference);
    frameGroups.set(frameKey, group);
  }
  const selectedByRow = new Map<number, SelectedReference[]>();
  for (const group of frameGroups.values()) {
    const selected = selectFrameReference(group);
    const row = selected.reference.row!;
    const rowGroup = selectedByRow.get(row) ?? [];
    rowGroup.push(selected);
    selectedByRow.set(row, rowGroup);
  }
  summary.referencedCount = selectedByRow.size;
  if (frameGroups.size > PRICE_LIST_IMAGE_LIMITS.maximumCount) {
    errors.push({
      severity: 'ERROR',
      code: 'IMAGE_COUNT_LIMIT_EXCEEDED',
      message: `A planilha excede o limite de ${PRICE_LIST_IMAGE_LIMITS.maximumCount} imagens.`,
      sheet: sheetName,
    });
  }

  for (const [row] of selectedByRow) {
    if (!itemsByRow.has(row)) {
      warnings.push({
        severity: 'WARNING',
        code: 'IMAGE_WITHOUT_PRODUCT',
        message: 'Uma imagem foi ignorada porque a linha não possui produto válido.',
        sheet: sheetName,
        row,
        field: 'image',
      });
    }
  }

  const processedBySourceHash = new Map<string, ReturnType<typeof processImage>>();
  const prepared: PreparedPriceListImage[] = [];
  const countedSourceHashes = new Set<string>();
  for (const item of parsed.items) {
    const candidates = selectedByRow.get(item.sourceRow) ?? [];
    if (candidates.length === 0) {
      summary.missingCount += 1;
      results.push({
        code: item.code,
        row: item.sourceRow,
        status: 'NO_SOURCE_IMAGE',
        sourceSha256: null,
        representation: null,
        conflictPolicy: null,
      });
      warnings.push({
        severity: 'WARNING',
        code: 'PRODUCT_WITHOUT_SOURCE_IMAGE',
        message: `O produto ${item.code} não possui imagem na planilha; a foto atual será preservada.`,
        sheet: sheetName,
        row: item.sourceRow,
        field: 'image',
      });
      continue;
    }
    const uniqueCandidates = [
      ...new Map(
        candidates.map((candidate) => [
          candidate.reference.data ? sha256(candidate.reference.data) : candidate.reference.path,
          candidate,
        ]),
      ).values(),
    ];
    if (uniqueCandidates.length > 1) {
      summary.incompatibleCount += 1;
      errors.push({
        severity: 'ERROR',
        code: 'MULTIPLE_PRODUCT_IMAGES',
        message: `O produto ${item.code} possui mais de uma imagem candidata na mesma linha.`,
        sheet: sheetName,
        row: item.sourceRow,
        field: 'image',
      });
      results.push({
        code: item.code,
        row: item.sourceRow,
        status: 'INCOMPATIBLE',
        sourceSha256: null,
        representation: uniqueCandidates[0]?.representation ?? null,
        conflictPolicy: null,
      });
      continue;
    }

    const candidate = uniqueCandidates[0]!;
    if (candidate.representation === 'EMF') {
      summary.incompatibleCount += 1;
      warnings.push({
        severity: 'WARNING',
        code: 'EMF_IMAGE_IGNORED',
        message: `A imagem EMF do produto ${item.code} foi ignorada porque não há representação PNG nem conversor seguro configurado.`,
        sheet: sheetName,
        row: item.sourceRow,
        field: 'image',
      });
      results.push({
        code: item.code,
        row: item.sourceRow,
        status: 'INCOMPATIBLE',
        sourceSha256: null,
        representation: 'EMF',
        conflictPolicy: null,
      });
      continue;
    }
    const data = candidate.reference.data;
    if (!data) {
      summary.incompatibleCount += 1;
      errors.push({
        severity: 'ERROR',
        code: 'IMAGE_ARCHIVE_ENTRY_MISSING',
        message: `O conteúdo da imagem do produto ${item.code} não foi encontrado no ODS.`,
        sheet: sheetName,
        row: item.sourceRow,
        field: 'image',
      });
      continue;
    }
    summary.sourceBytes += data.length;
    const sourceHash = sha256(data);
    if (countedSourceHashes.has(sourceHash)) summary.duplicateHashCount += 1;
    else {
      countedSourceHashes.add(sourceHash);
      summary.uniqueSourceBytes += data.length;
    }
    if (summary.uniqueSourceBytes > PRICE_LIST_IMAGE_LIMITS.maximumAggregateBytes) {
      errors.push({
        severity: 'ERROR',
        code: 'IMAGE_AGGREGATE_LIMIT_EXCEEDED',
        message: 'As imagens únicas da planilha excedem o limite agregado de 100 MB.',
        sheet: sheetName,
      });
      break;
    }
    if (!detectImageFormat(data)) {
      summary.incompatibleCount += 1;
      errors.push({
        severity: 'ERROR',
        code: 'IMAGE_FORMAT_NOT_ALLOWED',
        message: `A imagem do produto ${item.code} possui conteúdo inválido ou incompatível.`,
        sheet: sheetName,
        row: item.sourceRow,
        field: 'image',
      });
      continue;
    }
    try {
      let processing = processedBySourceHash.get(sourceHash);
      if (!processing) {
        processing = processImage({
          data,
          fileName: path.basename(candidate.reference.path),
          contentType: contentType(candidate.representation),
        });
        processedBySourceHash.set(sourceHash, processing);
      }
      await processing;
      summary.validCount += 1;
    } catch (error) {
      summary.incompatibleCount += 1;
      errors.push({
        severity: 'ERROR',
        code: (error as { code?: string }).code ?? 'IMAGE_DECODE_FAILED',
        message: `A imagem do produto ${item.code} está corrompida ou excede os limites permitidos.`,
        sheet: sheetName,
        row: item.sourceRow,
        field: 'image',
      });
      continue;
    }

    const current = existingByCode.get(item.code);
    let result: PriceListImportImageResult;
    if (!current?.currentImageId) {
      summary.firstProductImageCount += 1;
      result = {
        code: item.code,
        row: item.sourceRow,
        status: 'NEW_IMAGE',
        sourceSha256: sourceHash,
        representation: candidate.representation,
        conflictPolicy: 'USE_SOURCE',
      };
    } else if (current.currentImageSourceSha256 === sourceHash) {
      summary.reusableCurrentCount += 1;
      result = {
        code: item.code,
        row: item.sourceRow,
        status: 'REUSE_CURRENT',
        sourceSha256: sourceHash,
        representation: candidate.representation,
        conflictPolicy: 'KEEP_CURRENT',
      };
    } else if (current.currentImageOrigin === 'PRICE_LIST_IMPORT') {
      summary.currentImageConflictCount += 1;
      summary.importedImageConflictCount += 1;
      result = {
        code: item.code,
        row: item.sourceRow,
        status: 'REPLACE_IMPORTED',
        sourceSha256: sourceHash,
        representation: candidate.representation,
        conflictPolicy: 'REPLACE_IMPORTED',
      };
    } else {
      summary.currentImageConflictCount += 1;
      summary.manualImageConflictCount += 1;
      if (manualConflictPolicy === 'USE_SOURCE') {
        result = {
          code: item.code,
          row: item.sourceRow,
          status: 'REPLACE_MANUAL',
          sourceSha256: sourceHash,
          representation: candidate.representation,
          conflictPolicy: 'USE_SOURCE',
        };
        warnings.push({
          severity: 'WARNING',
          code: 'MANUAL_IMAGE_REPLACEMENT_SELECTED',
          message: `A foto atual manual do produto ${item.code} será substituída pela imagem da planilha.`,
          sheet: sheetName,
          row: item.sourceRow,
          field: 'image',
        });
      } else {
        summary.keptCurrentCount += 1;
        result = {
          code: item.code,
          row: item.sourceRow,
          status: 'KEEP_MANUAL',
          sourceSha256: sourceHash,
          representation: candidate.representation,
          conflictPolicy: 'KEEP_CURRENT',
        };
        warnings.push({
          severity: 'WARNING',
          code: 'MANUAL_IMAGE_PRESERVED',
          message: `A foto atual manual do produto ${item.code} será preservada por padrão.`,
          sheet: sheetName,
          row: item.sourceRow,
          field: 'image',
        });
      }
    }
    results.push(result);
    prepared.push({
      code: item.code,
      row: item.sourceRow,
      status: result.status,
      sourceSha256: sourceHash,
      expectedCurrentImageId: current?.currentImageId ?? null,
      media: await processedBySourceHash.get(sourceHash)!,
    });
  }

  const fingerprint = sha256(
    results
      .map(
        ({ code, row, sourceSha256, conflictPolicy }) =>
          `${code}:${row}:${sourceSha256 ?? '-'}:${conflictPolicy ?? '-'}`,
      )
      .sort()
      .join('|'),
  );
  return { summary, results, fingerprint, errors, warnings, prepared };
}
