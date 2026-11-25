import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';

import type { AuthenticatedUser } from '../../../shared/auth.js';
import type {
  CustomerImportChangeSample,
  CustomerImportDiagnostic,
  CustomerImportEnvelope,
  CustomerImportPreviewEnvelope,
} from '../../../shared/customer-import.js';
import type {
  Customer,
  CustomerClassificationsEnvelope,
  CustomerCalculationLinksEnvelope,
  CustomerEnvelope,
  CustomersEnvelope,
  CustomersExportEnvelope,
} from '../../../shared/customers.js';
import { legacyCustomerSegmentLabel } from '../../../shared/customers.js';
import { parseFiscalDocument } from '../../../shared/fiscal-document.js';
import { AppError } from '../../errors/app-error.js';
import type { UploadedSpreadsheet } from '../pricing/upload.js';
import {
  ACCEPTED_CUSTOMER_CLASSES,
  ACCEPTED_CUSTOMER_SEGMENTS,
  customerClassCode,
  customerSegmentCode,
} from './customer-import-classifications.js';
import { parseCustomerImportWorkbook } from './customer-import-parser.js';
import type {
  CustomerCommandData,
  CustomerClassificationLookup,
  CustomerListQuery,
  CustomerImportRowData,
  CustomerMutationResult,
  CustomerPreRegistrationData,
  CustomerRecord,
  CustomerWriteData,
  CustomersRepository,
} from './customers.types.js';

export interface CustomerMutationContext {
  actor: AuthenticatedUser;
  requestId: string;
}

function safePreviewText(value: string): string {
  return value
    .slice(0, 160)
    .replace(/\d{11,14}/g, (match) => `${match.slice(0, 3)}***${match.slice(-2)}`);
}

function publicCustomer(customer: CustomerRecord): Customer {
  return {
    ...customer,
    cnpj: customer.taxId,
    customerClass: customer.customerClass
      ? {
          id: customer.customerClass.id,
          code: customer.customerClass.code,
          name: customer.customerClass.name,
          active: customer.customerClass.active,
        }
      : null,
    customerSegment: customer.customerSegment
      ? {
          id: customer.customerSegment.id,
          code: customer.customerSegment.code,
          name: customer.customerSegment.name,
          active: customer.customerSegment.active,
        }
      : null,
    createdAt: customer.createdAt.toISOString(),
    updatedAt: customer.updatedAt.toISOString(),
  };
}

function mutationError(result: Exclude<CustomerMutationResult, { outcome: 'success' }>): AppError {
  return result.outcome === 'not_found'
    ? new AppError(404, 'CUSTOMER_NOT_FOUND', 'Cliente não encontrado.')
    : new AppError(409, 'CUSTOMER_CODE_ALREADY_USED', 'Já existe um cliente com este código.', {
        code: ['Este código já está sendo utilizado.'],
      });
}

function normalize(input: CustomerCommandData): CustomerWriteData {
  const optional = (value: string | null | undefined): string | null => value?.trim() || null;
  const document = parseFiscalDocument(input.taxId);
  if (!document.valid) {
    throw new AppError(422, 'CUSTOMER_TAX_ID_INVALID', document.message, {
      taxId: [document.message],
    });
  }
  return {
    code: input.code.trim().toUpperCase(),
    legalName: input.legalName.trim(),
    taxId: document.value,
    city: optional(input.city),
    state: optional(input.state)?.toUpperCase() ?? null,
    segment: optional(input.segment),
    seller: optional(input.seller),
    representative: optional(input.representative),
    internalNote: optional(input.internalNote),
    orderNote: optional(input.orderNote),
  };
}

function normalizeSearch<T extends { search?: string | undefined }>(query: T): T {
  if (!query.search) return query;
  const document = parseFiscalDocument(query.search);
  return document.valid && document.value ? { ...query, search: document.value } : query;
}

type ClassificationKind = 'class' | 'segment';

function classificationError(
  kind: ClassificationKind,
  state: 'not_found' | 'inactive',
  field: string,
): AppError {
  const label = kind === 'class' ? 'Classe' : 'Segmento';
  return new AppError(
    422,
    `CUSTOMER_${kind === 'class' ? 'CLASS' : 'SEGMENT'}_${state === 'not_found' ? 'NOT_FOUND' : 'INACTIVE'}`,
    state === 'not_found'
      ? `${label} de cliente não encontrado.`
      : `${label} de cliente está inativo.`,
    { [field]: [state === 'not_found' ? `${label} inexistente.` : `${label} inativo.`] },
  );
}

export class CustomersService {
  constructor(
    private readonly repository: CustomersRepository,
    private readonly logger?: Logger,
  ) {}

  private async resolveClassification(
    kind: ClassificationKind,
    id: string | null | undefined,
    code: string | null | undefined,
  ): Promise<string | null | undefined> {
    const hasReference = id !== undefined || code !== undefined;
    const reference: CustomerClassificationLookup | null = id
      ? { id }
      : code
        ? { code: code.trim().toUpperCase() }
        : null;
    if (!reference) return hasReference ? null : undefined;

    const classification =
      kind === 'class'
        ? await this.repository.findCustomerClass(reference)
        : await this.repository.findCustomerSegment(reference);
    const field = id
      ? `customer${kind === 'class' ? 'Class' : 'Segment'}Id`
      : `customer${kind === 'class' ? 'Class' : 'Segment'}Code`;
    if (!classification) throw classificationError(kind, 'not_found', field);
    if (!classification.active) throw classificationError(kind, 'inactive', field);
    return classification.id;
  }

  private async normalizeAndResolve(input: CustomerCommandData): Promise<CustomerWriteData> {
    const normalized = normalize(input);
    const [customerClassId, customerSegmentId] = await Promise.all([
      this.resolveClassification('class', input.customerClassId, input.customerClassCode),
      this.resolveClassification('segment', input.customerSegmentId, input.customerSegmentCode),
    ]);

    return {
      ...normalized,
      ...(customerClassId !== undefined ? { customerClassId } : {}),
      ...(customerSegmentId !== undefined ? { customerSegmentId } : {}),
    };
  }

  async classifications(): Promise<CustomerClassificationsEnvelope> {
    const classifications = await this.repository.listActiveClassifications();
    return { data: classifications };
  }

  private async prepareImport(upload: UploadedSpreadsheet): Promise<{
    envelope: CustomerImportPreviewEnvelope;
    rows: CustomerImportRowData[];
    diagnostics: CustomerImportDiagnostic[];
  }> {
    const parsed = parseCustomerImportWorkbook(upload.buffer);
    const diagnostics = [...parsed.diagnostics];
    const taxIds = parsed.effectiveRows.flatMap((row) => (row.taxId ? [row.taxId] : []));
    const context = await this.repository.importContext(
      parsed.effectiveRows.map((row) => row.code),
      [...new Set(taxIds)],
    );
    const classes = new Map(context.customerClasses.map((item) => [item.code, item]));
    const segments = new Map(context.customerSegments.map((item) => [item.code, item]));
    const existingByCode = new Map(context.customers.map((item) => [item.code, item]));
    const rowsByTaxId = new Map<string, typeof parsed.effectiveRows>();
    for (const row of parsed.effectiveRows) {
      if (row.taxId) rowsByTaxId.set(row.taxId, [...(rowsByTaxId.get(row.taxId) ?? []), row]);
    }

    const duplicateTaxIds = new Set(parsed.duplicateTaxIds);
    for (const [taxId, rows] of rowsByTaxId) {
      const databaseCodes = context.customers
        .filter((customer) => customer.taxId === taxId)
        .map((customer) => customer.code);
      const allCodes = new Set([...rows.map((row) => row.code), ...databaseCodes]);
      if (allCodes.size <= 1) continue;
      const alreadyDiagnosed = duplicateTaxIds.has(taxId);
      duplicateTaxIds.add(taxId);
      if (alreadyDiagnosed) continue;
      for (const row of rows) {
        diagnostics.push({
          severity: 'WARNING',
          code: 'DUPLICATE_TAX_ID',
          message: 'O CPF/CNPJ também está associado a outro código; os clientes não serão unidos.',
          sheet: row.sheet,
          row: row.row,
          field: 'taxId',
          value: `${taxId.slice(0, 3)}***${taxId.slice(-2)}`,
        });
      }
    }

    let createCount = 0;
    let updateCount = 0;
    let unchangedCount = 0;
    const changes: CustomerImportChangeSample[] = [];
    const unclassifiedCodes = new Set<string>();
    const importRows: CustomerImportRowData[] = [];

    for (const row of parsed.effectiveRows) {
      const classResult = this.resolveImportClassification(
        'class',
        row.customerClassLabel,
        row,
        classes,
        diagnostics,
      );
      const segmentResult = this.resolveImportClassification(
        'segment',
        row.customerSegmentLabel,
        row,
        segments,
        diagnostics,
      );
      importRows.push({
        code: row.code,
        legalName: row.legalName,
        taxId: row.taxId,
        city: row.city,
        state: row.state,
        segment: segmentResult.legacyLabel,
        customerClassId: classResult.id,
        customerSegmentId: segmentResult.id,
      });
      if (!row.customerClassLabel || !row.customerSegmentLabel) unclassifiedCodes.add(row.code);
      const existing = existingByCode.get(row.code);
      if (!existing) {
        createCount += 1;
        if (changes.length < 50)
          changes.push({
            action: 'create',
            code: row.code,
            legalName: safePreviewText(row.legalName),
            changedFields: [],
          });
        continue;
      }
      const fields: string[] = [];
      if (existing.legalName !== row.legalName) fields.push('legalName');
      if (existing.taxId !== row.taxId) fields.push('taxId');
      if (existing.city !== row.city) fields.push('city');
      if (existing.state !== row.state) fields.push('state');
      if ((existing.customerClass?.id ?? null) !== classResult.id) fields.push('customerClass');
      if ((existing.customerSegment?.id ?? null) !== segmentResult.id)
        fields.push('customerSegment');
      if (existing.segment !== segmentResult.legacyLabel) fields.push('segment');
      if (fields.length) {
        updateCount += 1;
        if (changes.length < 50)
          changes.push({
            action: 'update',
            code: row.code,
            legalName: safePreviewText(row.legalName),
            changedFields: fields,
          });
      } else {
        unchangedCount += 1;
        if (changes.length < 50)
          changes.push({
            action: 'unchanged',
            code: row.code,
            legalName: safePreviewText(row.legalName),
            changedFields: [],
          });
      }
    }

    const errorCount = diagnostics.filter((item) => item.severity === 'ERROR').length;
    const warningCount = diagnostics.length - errorCount;
    const returned = diagnostics.slice(0, 200);
    return {
      rows: importRows,
      diagnostics,
      envelope: {
        data: {
          preview: {
            fileName: upload.fileName,
            fileSize: upload.buffer.length,
            fileHash: upload.fileHash,
            sheetName: parsed.sheetName,
            valid: errorCount === 0,
            sourceRowCount: parsed.sourceRowCount,
            effectiveRowCount: parsed.effectiveRows.length,
            createCount,
            updateCount,
            unchangedCount,
            duplicateCodeCount: parsed.duplicateCodeCount,
            duplicateTaxIdCount: duplicateTaxIds.size,
            unclassifiedCount: unclassifiedCodes.size,
            errorCount,
            warningCount,
            diagnosticCount: diagnostics.length,
            diagnosticsTruncated: diagnostics.length > returned.length,
            errors: returned.filter((item) => item.severity === 'ERROR'),
            warnings: returned.filter((item) => item.severity === 'WARNING'),
            changes,
          },
        },
      },
    };
  }

  async previewImport(upload: UploadedSpreadsheet): Promise<CustomerImportPreviewEnvelope> {
    return (await this.prepareImport(upload)).envelope;
  }

  async confirmImport(
    expectedFileHash: string,
    upload: UploadedSpreadsheet,
    context: CustomerMutationContext,
  ): Promise<CustomerImportEnvelope> {
    if (upload.fileHash !== expectedFileHash) {
      throw new AppError(
        409,
        'CUSTOMER_IMPORT_PREVIEW_HASH_MISMATCH',
        'O arquivo mudou desde a prévia. Gere uma nova prévia antes de confirmar.',
      );
    }

    const startedAt = Date.now();
    this.logger?.info(
      { requestId: context.requestId, fileHash: upload.fileHash },
      'Confirmação da importação de clientes iniciada.',
    );
    const prepared = await this.prepareImport(upload);
    const preview = prepared.envelope.data.preview;
    if (!preview.valid) {
      const fieldErrors: Record<string, string[]> = {};
      for (const diagnostic of prepared.diagnostics.filter((item) => item.severity === 'ERROR')) {
        const field = diagnostic.field ?? 'file';
        (fieldErrors[field] ??= []).push(diagnostic.message);
      }
      throw new AppError(
        422,
        'CUSTOMER_IMPORT_INVALID',
        'A planilha possui erros e não pode ser confirmada.',
        fieldErrors,
      );
    }

    const warningCodeCounts = new Map<string, number>();
    for (const warning of prepared.diagnostics.filter((item) => item.severity === 'WARNING')) {
      warningCodeCounts.set(warning.code, (warningCodeCounts.get(warning.code) ?? 0) + 1);
    }
    const sanitizedFileName = upload.fileName
      .replaceAll('\\', '/')
      .split('/')
      .at(-1)!
      .split('')
      .filter((character) => character >= ' ' && character !== '\u007f')
      .join('')
      .slice(0, 255);
    const result = await this.repository.commitImport({
      rows: prepared.rows,
      audit: {
        actorUserId: context.actor.id,
        action: 'CUSTOMERS_IMPORTED',
        entityType: 'customer_import',
        entityId: upload.fileHash,
        requestId: context.requestId,
        metadata: {
          fileName: sanitizedFileName,
          fileHash: upload.fileHash,
          sourceRowCount: preview.sourceRowCount,
          effectiveRowCount: preview.effectiveRowCount,
          createdCount: preview.createCount,
          updatedCount: preview.updateCount,
          unchangedCount: preview.unchangedCount,
          warningCount: preview.warningCount,
          warningCodeCounts: JSON.stringify(Object.fromEntries(warningCodeCounts)),
        },
      },
    });
    if (result.outcome === 'code_conflict') {
      throw new AppError(
        409,
        'CUSTOMER_IMPORT_CODE_CONFLICT',
        'A base de clientes mudou durante a importação. Gere uma nova prévia e tente novamente.',
      );
    }
    const imported = {
      fileName: sanitizedFileName,
      fileHash: upload.fileHash,
      createdCount: result.createdCount,
      updatedCount: result.updatedCount,
      unchangedCount: result.unchangedCount,
      warningCount: preview.warningCount,
    };
    this.logger?.info(
      {
        requestId: context.requestId,
        ...imported,
        durationMs: Date.now() - startedAt,
      },
      'Importação de clientes concluída.',
    );
    return { data: { imported } };
  }

  private resolveImportClassification(
    kind: 'class' | 'segment',
    label: string | null,
    row: { sheet: string; row: number },
    available: Map<string, { id: string; code: string; name: string; active: boolean }>,
    diagnostics: CustomerImportDiagnostic[],
  ): { id: string | null; legacyLabel: string | null } {
    const field = kind === 'class' ? 'customerClass' : 'customerSegment';
    if (!label) {
      diagnostics.push({
        severity: 'WARNING',
        code: 'CLASSIFICATION_EMPTY',
        message: `${kind === 'class' ? 'Classe' : 'Segmento'} vazio; o cliente ficará sem essa classificação.`,
        sheet: row.sheet,
        row: row.row,
        field,
      });
      return { id: null, legacyLabel: null };
    }
    const code = kind === 'class' ? customerClassCode(label) : customerSegmentCode(label);
    if (!code) {
      diagnostics.push({
        severity: 'ERROR',
        code: 'CLASSIFICATION_UNKNOWN',
        message: `${kind === 'class' ? 'Classe' : 'Segmento'} desconhecido. Valores aceitos: ${(kind === 'class' ? ACCEPTED_CUSTOMER_CLASSES : ACCEPTED_CUSTOMER_SEGMENTS).join(', ')}.`,
        sheet: row.sheet,
        row: row.row,
        field,
        value: label.slice(0, 160),
      });
      return { id: null, legacyLabel: null };
    }
    const classification = available.get(code);
    if (!classification || !classification.active) {
      diagnostics.push({
        severity: 'ERROR',
        code: classification ? 'CLASSIFICATION_INACTIVE' : 'CLASSIFICATION_NOT_CONFIGURED',
        message: classification
          ? 'A classificação correspondente está inativa.'
          : 'A classificação correspondente não está cadastrada no sistema.',
        sheet: row.sheet,
        row: row.row,
        field,
        value: label.slice(0, 160),
      });
      return { id: null, legacyLabel: null };
    }
    return {
      id: classification.id,
      legacyLabel: kind === 'segment' ? legacyCustomerSegmentLabel(classification) : null,
    };
  }

  async list(query: CustomerListQuery): Promise<CustomersEnvelope> {
    const normalizedQuery = normalizeSearch(query);
    const result = await this.repository.list(normalizedQuery);
    return {
      data: {
        customers: result.customers.map(publicCustomer),
        filters: result.filters,
        pagination: {
          page: normalizedQuery.page,
          pageSize: normalizedQuery.pageSize,
          total: result.total,
          totalPages: Math.max(1, Math.ceil(result.total / normalizedQuery.pageSize)),
        },
      },
    };
  }

  async get(id: string): Promise<CustomerEnvelope> {
    const customer = await this.repository.findById(id);
    if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Cliente não encontrado.');
    return { data: { customer: publicCustomer(customer) } };
  }

  async export(
    query: Omit<CustomerListQuery, 'page' | 'pageSize'>,
  ): Promise<CustomersExportEnvelope> {
    const customers = await this.repository.listForExport(normalizeSearch(query));
    return { data: { customers: customers.map(publicCustomer) } };
  }

  async calculationLinks(id: string): Promise<CustomerCalculationLinksEnvelope> {
    const data = await this.repository.calculationLinks(id);
    if (!data) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Cliente não encontrado.');
    return { data };
  }

  async create(
    command: CustomerCommandData,
    context: CustomerMutationContext,
  ): Promise<CustomerEnvelope> {
    const data = await this.normalizeAndResolve(command);
    const result = await this.repository.create({
      ...data,
      audit: {
        actorUserId: context.actor.id,
        action: 'CUSTOMER_CREATED',
        entityType: 'customer',
        entityId: null,
        metadata: {
          code: data.code,
          customerClassId: data.customerClassId ?? null,
          customerSegmentId: data.customerSegmentId ?? null,
        },
        requestId: context.requestId,
      },
    });
    if (result.outcome !== 'success') throw mutationError(result);
    return { data: { customer: publicCustomer(result.customer) } };
  }

  async preRegister(
    input: CustomerPreRegistrationData,
    context: CustomerMutationContext,
  ): Promise<CustomerEnvelope> {
    const provisionalCode = `PRE-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`;
    const data = await this.normalizeAndResolve({
      code: provisionalCode,
      legalName: input.legalName,
      taxId: null,
      city: null,
      state: null,
      segment: null,
      customerClassId: input.customerClassId,
      customerSegmentId: input.customerSegmentId,
      seller: null,
      representative: null,
      internalNote: null,
      orderNote: null,
    });
    const result = await this.repository.create({
      ...data,
      audit: {
        actorUserId: context.actor.id,
        action: 'CUSTOMER_PRE_REGISTERED',
        entityType: 'customer',
        entityId: null,
        metadata: {
          code: data.code,
          customerClassId: data.customerClassId ?? null,
          customerSegmentId: data.customerSegmentId ?? null,
        },
        requestId: context.requestId,
      },
    });
    if (result.outcome !== 'success') throw mutationError(result);
    return { data: { customer: publicCustomer(result.customer) } };
  }

  async update(
    id: string,
    command: CustomerCommandData,
    context: CustomerMutationContext,
  ): Promise<CustomerEnvelope> {
    const data = await this.normalizeAndResolve(command);
    const result = await this.repository.update({
      id,
      ...data,
      audit: {
        actorUserId: context.actor.id,
        action: 'CUSTOMER_UPDATED',
        entityType: 'customer',
        entityId: id,
        metadata: {
          code: data.code,
          ...(data.customerClassId !== undefined ? { customerClassId: data.customerClassId } : {}),
          ...(data.customerSegmentId !== undefined
            ? { customerSegmentId: data.customerSegmentId }
            : {}),
        },
        requestId: context.requestId,
      },
    });
    if (result.outcome !== 'success') throw mutationError(result);
    return { data: { customer: publicCustomer(result.customer) } };
  }

  async setActive(
    id: string,
    active: boolean,
    context: CustomerMutationContext,
  ): Promise<CustomerEnvelope> {
    const result = await this.repository.setActive({
      id,
      active,
      audit: {
        actorUserId: context.actor.id,
        action: active ? 'CUSTOMER_ACTIVATED' : 'CUSTOMER_DEACTIVATED',
        entityType: 'customer',
        entityId: id,
        metadata: { active },
        requestId: context.requestId,
      },
    });
    if (result.outcome !== 'success') throw mutationError(result);
    return { data: { customer: publicCustomer(result.customer) } };
  }
}
