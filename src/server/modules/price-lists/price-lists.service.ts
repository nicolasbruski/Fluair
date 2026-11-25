import type {
  CreatePriceListInput,
  ManualImageConflictPolicy,
  PriceListDto,
  PriceListEnvelope,
  PriceListImportEnvelope,
  PriceListImportPreview,
  PriceListImportPreviewEnvelope,
  PriceListStructureEnvelope,
  PriceListsEnvelope,
  PriceListTypeCode,
  SpreadsheetDiagnostic,
  UpdatePriceListInput,
} from '../../../shared/pricing.js';
import { isOrderQuantityInRange } from '../../../shared/order-quantity.js';
import { AppError } from '../../errors/app-error.js';
import { parsePriceListWorkbook, SpreadsheetError } from '../pricing/spreadsheet-parser.js';
import type { UploadedSpreadsheet } from '../pricing/upload.js';
import { analyzePriceListImport, taxPolicyForProfile } from './price-list-import-analysis.js';
import { analyzePriceListImages, type PriceListImageAnalysis } from './price-list-import-images.js';
import type {
  PriceListMutationContext,
  PriceListRecord,
  PriceListsRepository,
} from './price-lists.types.js';

export interface PriceListAudienceInput {
  customerClassIds: readonly string[];
  customerSegmentIds: readonly string[];
}

export interface PriceListPolicyInput {
  id?: string;
  type: PriceListTypeCode;
  active: boolean;
  minimumOrderQuantity: number | null;
  maximumOrderQuantity: number | null;
  activeVersionId: string | null;
  customerClassIds: readonly string[];
  customerSegmentIds: readonly string[];
}

function unique(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

function toDto(record: PriceListRecord): PriceListDto {
  const versions = record.versions.map(versionToDto);
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    type: record.type,
    active: record.active,
    minimumOrderQuantity: record.minimumOrderQuantity,
    maximumOrderQuantity: record.maximumOrderQuantity,
    customerClasses: record.classes,
    customerSegments: record.segments,
    activeVersion: versions.find(({ id }) => id === record.activeVersionId) ?? null,
    versions,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function versionToDto(version: PriceListRecord['versions'][number]) {
  return {
    id: version.id,
    version: version.version,
    fileName: version.fileName,
    fileSize: version.fileSize,
    fileHash: version.fileHash,
    itemCount: version.itemCount,
    importedBy: version.importedBy.name,
    createdAt: version.createdAt.toISOString(),
  };
}

function spreadsheetFieldErrors(diagnostics: SpreadsheetDiagnostic[]): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const diagnostic of diagnostics) {
    const location = diagnostic.row ? `row${diagnostic.row}` : 'file';
    const field = diagnostic.field ? `${location}.${diagnostic.field}` : location;
    (fields[field] ??= []).push(diagnostic.message);
  }
  return fields;
}

function confirmationFingerprint(input: {
  list: PriceListRecord;
  fileHash: string;
  profile: string | undefined;
  taxPolicy: unknown;
  imageFingerprint: string | undefined;
}): string {
  const { list } = input;
  return createHash('sha256')
    .update(
      JSON.stringify({
        fileHash: input.fileHash,
        profile: input.profile ?? null,
        taxPolicy: input.taxPolicy ?? null,
        imageFingerprint: input.imageFingerprint ?? null,
        list: {
          id: list.id,
          type: list.type,
          active: list.active,
          activeVersionId: list.activeVersionId,
          minimumOrderQuantity: list.minimumOrderQuantity,
          maximumOrderQuantity: list.maximumOrderQuantity,
          classes: list.classes.map(({ id }) => id).sort(),
          segments: list.segments.map(({ id }) => id).sort(),
          updatedAt: list.updatedAt.toISOString(),
        },
      }),
    )
    .digest('hex');
}

export class PriceListsService {
  constructor(
    private readonly repository?: PriceListsRepository,
    private readonly resolveTaxPolicy: typeof taxPolicyForProfile = taxPolicyForProfile,
  ) {}

  validateAudience(type: PriceListTypeCode, audience: PriceListAudienceInput): void {
    if (type === 'KIT_COMPONENT' && audience.customerSegmentIds.length > 0) {
      throw new AppError(
        422,
        'PRICE_LIST_SEGMENTS_NOT_ALLOWED',
        'Listas de componentes podem ser associadas somente a classes de clientes.',
        { customerSegmentIds: ['Remova os segmentos da lista de componentes.'] },
      );
    }

    if (type === 'STANDALONE_PRODUCT' && audience.customerClassIds.length > 0) {
      throw new AppError(
        422,
        'PRICE_LIST_CLASSES_NOT_ALLOWED',
        'Listas de produtos avulsos podem ser associadas somente a segmentos de clientes.',
        { customerClassIds: ['Remova as classes da lista de produtos avulsos.'] },
      );
    }
  }

  validateRange(minimum: number | null, maximum: number | null): void {
    if ((minimum !== null && minimum < 0) || (maximum !== null && maximum < 0)) {
      throw new AppError(422, 'PRICE_LIST_RANGE_NEGATIVE', 'A faixa não pode ser negativa.');
    }
    if (minimum !== null && maximum !== null && minimum > maximum) {
      throw new AppError(
        422,
        'PRICE_LIST_RANGE_INVERTED',
        'A quantidade mínima não pode superar a máxima.',
      );
    }
  }

  assertUsable(
    list: PriceListPolicyInput | null,
    options: { expectedType?: PriceListTypeCode; requireActiveVersion?: boolean } = {},
  ): asserts list is PriceListPolicyInput {
    if (!list) throw new AppError(404, 'PRICE_LIST_NOT_FOUND', 'Lista de preço não encontrada.');
    if (options.expectedType && list.type !== options.expectedType) {
      throw new AppError(422, 'PRICE_LIST_TYPE_MISMATCH', 'A lista não possui o tipo exigido.');
    }
    if (!list.active) {
      throw new AppError(422, 'PRICE_LIST_INACTIVE', 'A lista de preço está inativa.');
    }
    if (options.requireActiveVersion && !list.activeVersionId) {
      throw new AppError(
        422,
        'PRICE_LIST_ACTIVE_VERSION_REQUIRED',
        'A lista não possui versão ativa.',
      );
    }
  }

  assertQuantityAllowed(list: PriceListPolicyInput, totalQuantity: number): void {
    if (!Number.isInteger(totalQuantity) || totalQuantity < 0) {
      throw new AppError(
        422,
        'PRICE_LIST_QUANTITY_INVALID',
        'A quantidade total deve ser um inteiro não negativo.',
      );
    }
    if (
      !isOrderQuantityInRange(totalQuantity, list.minimumOrderQuantity, list.maximumOrderQuantity)
    ) {
      throw new AppError(
        422,
        'PRICE_LIST_QUANTITY_OUT_OF_RANGE',
        'A quantidade total não pertence à faixa da lista selecionada.',
      );
    }
  }

  assertClassAllowed(list: PriceListPolicyInput, customerClassId: string | null): void {
    if (!customerClassId) {
      throw new AppError(422, 'CUSTOMER_CLASS_REQUIRED', 'O cliente não possui classe definida.');
    }
    if (!list.customerClassIds.includes(customerClassId)) {
      throw new AppError(
        422,
        'PRICE_LIST_CLASS_NOT_ALLOWED',
        'A classe do cliente não está autorizada para esta lista.',
      );
    }
  }

  assertSegmentAllowed(list: PriceListPolicyInput, customerSegmentId: string | null): void {
    if (!customerSegmentId) {
      throw new AppError(
        422,
        'CUSTOMER_SEGMENT_REQUIRED',
        'O cliente não possui segmento definido.',
      );
    }
    if (!list.customerSegmentIds.includes(customerSegmentId)) {
      throw new AppError(
        422,
        'PRICE_LIST_SEGMENT_NOT_ALLOWED',
        'O segmento do cliente não está autorizado para esta lista.',
      );
    }
  }

  async list(): Promise<PriceListsEnvelope> {
    return { data: { priceLists: (await this.requireRepository().list()).map(toDto) } };
  }

  async structure(
    id: string,
    query: { search: string; page: number; pageSize: number },
  ): Promise<PriceListStructureEnvelope> {
    const list = await this.requireList(id);
    if (!list.activeVersionId) {
      throw new AppError(
        422,
        'PRICE_LIST_ACTIVE_VERSION_REQUIRED',
        'A lista não possui versão ativa para visualizar.',
      );
    }
    const version = list.versions.find(({ id: versionId }) => versionId === list.activeVersionId);
    if (!version) {
      throw new AppError(404, 'PRICE_LIST_VERSION_NOT_FOUND', 'Versão ativa não encontrada.');
    }
    const result = await this.requireRepository().listVersionItems(list.activeVersionId, query);
    return {
      data: {
        priceList: { id: list.id, code: list.code, name: list.name, type: list.type },
        version: versionToDto(version),
        items: result.items.map((item) => ({
          code: item.productCode,
          description: item.description ?? '',
          minimumPrice: item.minimumPrice?.toString() ?? null,
          normalPrice: item.normalPrice?.toString() ?? null,
          reference: item.reference,
          technicalInformation: item.technicalInformation,
          unitPrice: item.unitPrice?.toString() ?? null,
          commerciallyAvailable:
            item.commerciallyAvailable ??
            (item.unitPrice === null ? null : Number(item.unitPrice.toString()) > 0),
          pisRate: item.pisRate.toString(),
          cofinsRate: item.cofinsRate.toString(),
          ipiRate: item.ipiRate?.toString() ?? null,
          ipiIncluded: item.ipiIncluded,
          icmsRate: item.icmsRate.toString(),
          sourceRow: item.sourceRow,
          versionImage: item.versionImage,
          taxComponents: item.taxComponents,
        })),
      },
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total: result.total,
        totalPages: Math.max(1, Math.ceil(result.total / query.pageSize)),
      },
    };
  }

  async create(
    input: CreatePriceListInput,
    context: PriceListMutationContext,
  ): Promise<PriceListEnvelope> {
    const repository = this.requireRepository();
    const customerClassIds = unique(input.customerClassIds ?? []);
    const customerSegmentIds = unique(input.customerSegmentIds ?? []);
    this.validateAudience(input.type, { customerClassIds, customerSegmentIds });
    this.validateRange(input.minimumOrderQuantity ?? null, input.maximumOrderQuantity ?? null);
    await this.validateClassifications(customerClassIds, customerSegmentIds);
    const id = await repository.create(
      {
        code: input.code,
        name: input.name,
        type: input.type,
        active: input.active ?? true,
        minimumOrderQuantity: input.minimumOrderQuantity ?? null,
        maximumOrderQuantity: input.maximumOrderQuantity ?? null,
        customerClassIds,
        customerSegmentIds,
      },
      context,
    );
    return { data: { priceList: toDto(await this.requireList(id)) } };
  }

  async update(
    id: string,
    input: UpdatePriceListInput,
    context: PriceListMutationContext,
  ): Promise<PriceListEnvelope> {
    const current = await this.requireList(id);
    const customerClassIds = input.customerClassIds
      ? unique(input.customerClassIds)
      : current.classes.map(({ id: classId }) => classId);
    const customerSegmentIds = input.customerSegmentIds
      ? unique(input.customerSegmentIds)
      : current.segments.map(({ id: segmentId }) => segmentId);
    const minimum =
      input.minimumOrderQuantity === undefined
        ? current.minimumOrderQuantity
        : input.minimumOrderQuantity;
    const maximum =
      input.maximumOrderQuantity === undefined
        ? current.maximumOrderQuantity
        : input.maximumOrderQuantity;
    this.validateAudience(current.type, { customerClassIds, customerSegmentIds });
    this.validateRange(minimum, maximum);
    await this.validateClassifications(
      input.customerClassIds ? customerClassIds : [],
      input.customerSegmentIds ? customerSegmentIds : [],
    );
    await this.requireRepository().update(id, input, context);
    return { data: { priceList: toDto(await this.requireList(id)) } };
  }

  async setActive(
    id: string,
    active: boolean,
    context: PriceListMutationContext,
  ): Promise<PriceListEnvelope> {
    await this.requireList(id);
    await this.requireRepository().setActive(id, active, context);
    return { data: { priceList: toDto(await this.requireList(id)) } };
  }

  async setActiveVersion(
    id: string,
    versionId: string | null,
    context: PriceListMutationContext,
  ): Promise<PriceListEnvelope> {
    await this.requireList(id);
    if (versionId) {
      const version = await this.requireRepository().findVersion(versionId);
      if (!version) {
        throw new AppError(422, 'PRICE_LIST_VERSION_NOT_FOUND', 'Versão da lista não encontrada.');
      }
      if (version.priceListId !== id) {
        throw new AppError(
          422,
          'PRICE_LIST_VERSION_MISMATCH',
          'A versão informada pertence a outra lista.',
        );
      }
    }
    await this.requireRepository().setActiveVersion(id, versionId, context);
    return { data: { priceList: toDto(await this.requireList(id)) } };
  }

  async previewImport(
    id: string,
    upload: UploadedSpreadsheet,
    manualImageConflictPolicy: ManualImageConflictPolicy = 'KEEP_CURRENT',
  ): Promise<PriceListImportPreviewEnvelope> {
    const list = await this.requireList(id);
    let itemCount = 0;
    let skippedRowCount = 0;
    let warnings: SpreadsheetDiagnostic[] = [];
    let errors: SpreadsheetDiagnostic[] = [];
    let profile: PriceListImportPreview['profile'];
    let sheetName: string | undefined;
    let format: PriceListImportPreview['format'] = upload.format;
    let diagnosticsTruncated = false;
    let diagnosticTotal = 0;
    let analysis: ReturnType<typeof analyzePriceListImport> | undefined;
    let imageAnalysis: PriceListImageAnalysis | undefined;
    try {
      const parsed = parsePriceListWorkbook(list.type, upload.buffer, { skipInvalidRows: true });
      const products =
        list.type === 'STANDALONE_PRODUCT'
          ? await this.requireRepository().findProductsByCodes([
              ...new Set(parsed.items.map(({ code }) => code)),
            ])
          : [];
      analysis = analyzePriceListImport(parsed, products, this.resolveTaxPolicy(parsed.profile));
      imageAnalysis = await analyzePriceListImages(parsed, products, manualImageConflictPolicy);
      analysis.imageSummary = imageAnalysis.summary;
      itemCount = parsed.items.length;
      skippedRowCount = parsed.skippedRowCount ?? 0;
      warnings = [...analysis.warnings, ...imageAnalysis.warnings];
      errors = [...analysis.errors, ...imageAnalysis.errors];
      profile = parsed.profile;
      sheetName = parsed.sheetName;
      format = parsed.format;
      diagnosticsTruncated =
        (parsed.diagnosticsTruncated ?? false) || analysis.diagnosticsTruncated;
      diagnosticTotal =
        analysis.diagnosticTotal + imageAnalysis.errors.length + imageAnalysis.warnings.length;
    } catch (error) {
      if (!(error instanceof SpreadsheetError)) throw error;
      errors = error.diagnostics;
      diagnosticsTruncated = error.diagnosticsTruncated;
      diagnosticTotal = error.diagnosticTotal;
      const partial = error.analysis;
      if (partial?.items) {
        const parsed = {
          type: list.type,
          items: partial.items,
          warnings: partial.warnings ?? [],
          ...partial,
        };
        const products =
          list.type === 'STANDALONE_PRODUCT'
            ? await this.requireRepository().findProductsByCodes([
                ...new Set(parsed.items.map(({ code }) => code)),
              ])
            : [];
        analysis = analyzePriceListImport(parsed, products, this.resolveTaxPolicy(parsed.profile));
        imageAnalysis = await analyzePriceListImages(parsed, products, manualImageConflictPolicy);
        analysis.imageSummary = imageAnalysis.summary;
        itemCount = parsed.items.length;
        warnings = [...analysis.warnings, ...imageAnalysis.warnings];
        errors = [...errors, ...analysis.errors, ...imageAnalysis.errors].slice(0, 100);
        profile = parsed.profile;
        sheetName = parsed.sheetName;
        format = parsed.format ?? format;
        diagnosticTotal +=
          analysis.diagnosticTotal + imageAnalysis.errors.length + imageAnalysis.warnings.length;
        diagnosticsTruncated = diagnosticsTruncated || diagnosticTotal > 100;
      }
    }
    if (errors.length === 0) {
      const duplicate = await this.requireRepository().findVersionByHash(id, upload.fileHash);
      if (duplicate) {
        errors.push({
          severity: 'ERROR',
          code: 'PRICE_LIST_FILE_ALREADY_IMPORTED',
          message: `Este arquivo já foi importado como versão ${duplicate.version}.`,
        });
        diagnosticTotal += 1;
      }
    }
    errors = errors.slice(0, 100);
    warnings = warnings.slice(0, Math.max(0, 100 - errors.length));
    diagnosticsTruncated =
      diagnosticsTruncated || diagnosticTotal > errors.length + warnings.length;
    return {
      data: {
        preview: {
          priceList: {
            id: list.id,
            code: list.code,
            name: list.name,
            type: list.type,
            minimumOrderQuantity: list.minimumOrderQuantity,
            maximumOrderQuantity: list.maximumOrderQuantity,
            customerClasses: list.classes,
            customerSegments: list.segments,
          },
          fileName: upload.fileName,
          fileSize: upload.buffer.length,
          fileHash: upload.fileHash,
          ...(format ? { format } : {}),
          ...(sheetName ? { sheetName } : {}),
          ...(profile ? { profile } : {}),
          valid: errors.length === 0,
          itemCount,
          skippedRowCount,
          ...(analysis
            ? {
                sourceRowCount: analysis.sourceRowCount,
                effectiveRowCount: analysis.effectiveRowCount,
                uniqueCodeCount: analysis.uniqueCodeCount,
                duplicateCodeCount: analysis.duplicateCodeCount,
                zeroPriceCount: analysis.zeroPriceCount,
                missingTechnicalInformationCount: analysis.missingTechnicalInformationCount,
                recognizedColumns: analysis.recognizedColumns,
                ignoredColumns: analysis.ignoredColumns,
                taxPolicy: analysis.taxPolicy,
                taxSummary: analysis.taxSummary,
                productImpact: analysis.productImpact,
                imageSummary: analysis.imageSummary,
                ...(imageAnalysis
                  ? {
                      imageResults: imageAnalysis.results,
                      imageFingerprint: imageAnalysis.fingerprint,
                      manualImageConflictPolicy,
                      confirmationFingerprint: confirmationFingerprint({
                        list,
                        fileHash: upload.fileHash,
                        profile,
                        taxPolicy: this.resolveTaxPolicy(profile),
                        imageFingerprint: imageAnalysis.fingerprint,
                      }),
                    }
                  : {}),
              }
            : {}),
          errors,
          warnings,
          diagnosticsTruncated,
          diagnosticTotal,
          diagnosticCount: errors.length + warnings.length,
        },
      },
    };
  }

  async confirmImport(
    id: string,
    expectedFileHash: string,
    expectedPreviewFingerprint: string | undefined,
    upload: UploadedSpreadsheet,
    context: PriceListMutationContext,
    manualImageConflictPolicy: ManualImageConflictPolicy = 'KEEP_CURRENT',
  ): Promise<PriceListImportEnvelope> {
    const list = await this.requireList(id);
    if (!list.active) {
      throw new AppError(
        409,
        'PRICE_LIST_CHANGED_AFTER_PREVIEW',
        'A lista foi desativada ou alterada depois da prévia. Gere uma nova prévia.',
      );
    }
    let parsed;
    try {
      parsed = parsePriceListWorkbook(list.type, upload.buffer, { skipInvalidRows: true });
    } catch (error) {
      if (!(error instanceof SpreadsheetError)) throw error;
      throw new AppError(422, error.code, error.message, spreadsheetFieldErrors(error.diagnostics));
    }
    if (upload.fileHash !== expectedFileHash) {
      throw new AppError(
        409,
        'PRICE_LIST_PREVIEW_HASH_MISMATCH',
        'O arquivo mudou desde a prévia. Gere uma nova prévia antes de confirmar.',
      );
    }
    const products =
      list.type === 'STANDALONE_PRODUCT'
        ? await this.requireRepository().findProductsByCodes([
            ...new Set(parsed.items.map(({ code }) => code)),
          ])
        : [];
    const analysis = analyzePriceListImport(
      parsed,
      products,
      this.resolveTaxPolicy(parsed.profile),
    );
    const imageAnalysis = await analyzePriceListImages(parsed, products, manualImageConflictPolicy);
    const blockingErrors = [...analysis.errors, ...imageAnalysis.errors];
    if (blockingErrors.length > 0) {
      const first = blockingErrors[0]!;
      throw new AppError(422, first.code, first.message, spreadsheetFieldErrors(blockingErrors));
    }
    const actualPreviewFingerprint = confirmationFingerprint({
      list,
      fileHash: upload.fileHash,
      profile: parsed.profile,
      taxPolicy: this.resolveTaxPolicy(parsed.profile),
      imageFingerprint: imageAnalysis.fingerprint,
    });
    if (await this.requireRepository().findVersionByHash(id, upload.fileHash)) {
      throw new AppError(
        409,
        'PRICE_LIST_FILE_ALREADY_IMPORTED',
        'Este arquivo já foi importado para a lista.',
      );
    }
    if (!expectedPreviewFingerprint) {
      throw new AppError(
        428,
        'PRICE_LIST_PREVIEW_FINGERPRINT_REQUIRED',
        'Gere uma nova prévia antes de confirmar a importação.',
      );
    }
    if (expectedPreviewFingerprint !== actualPreviewFingerprint) {
      throw new AppError(
        409,
        'PRICE_LIST_PREVIEW_CONTEXT_MISMATCH',
        'A lista, a política ou as imagens mudaram desde a prévia. Gere uma nova prévia.',
      );
    }
    const persisted = await this.requireRepository().importVersion(
      {
        list,
        upload,
        items: parsed.items,
        warnings: [...analysis.warnings, ...imageAnalysis.warnings],
        profile: parsed.profile,
        taxPolicy: this.resolveTaxPolicy(parsed.profile),
        imageAnalysis,
        expectedListUpdatedAt: list.updatedAt,
      },
      context,
    );
    return {
      data: {
        imported: {
          priceListId: id,
          version: versionToDto(persisted.version),
          itemCount: parsed.items.length,
          skippedRowCount: parsed.skippedRowCount ?? 0,
          unavailableItemCount: persisted.unavailableItemCount,
          taxComponentCount: persisted.taxComponentCount,
          imageSummary: persisted.images,
          warnings: [...analysis.warnings, ...imageAnalysis.warnings],
        },
      },
    };
  }

  private requireRepository(): PriceListsRepository {
    if (!this.repository) throw new Error('Repositório de listas de preço não configurado.');
    return this.repository;
  }

  private async requireList(id: string): Promise<PriceListRecord> {
    const list = await this.requireRepository().findById(id);
    if (!list) throw new AppError(404, 'PRICE_LIST_NOT_FOUND', 'Lista de preço não encontrada.');
    return list;
  }

  private async validateClassifications(classIds: string[], segmentIds: string[]): Promise<void> {
    const repository = this.requireRepository();
    const [classes, segments] = await Promise.all([
      repository.findClasses(classIds),
      repository.findSegments(segmentIds),
    ]);
    if (classes.length !== classIds.length) {
      throw new AppError(422, 'PRICE_LIST_CLASS_NOT_FOUND', 'Uma classe informada não existe.');
    }
    if (classes.some(({ active }) => !active)) {
      throw new AppError(422, 'PRICE_LIST_CLASS_INACTIVE', 'Uma classe informada está inativa.');
    }
    if (segments.length !== segmentIds.length) {
      throw new AppError(422, 'PRICE_LIST_SEGMENT_NOT_FOUND', 'Um segmento informado não existe.');
    }
    if (segments.some(({ active }) => !active)) {
      throw new AppError(422, 'PRICE_LIST_SEGMENT_INACTIVE', 'Um segmento informado está inativo.');
    }
  }
}
import { createHash } from 'node:crypto';
