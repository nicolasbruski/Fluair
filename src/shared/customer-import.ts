export type CustomerImportDiagnosticSeverity = 'ERROR' | 'WARNING';

export interface CustomerImportDiagnostic {
  severity: CustomerImportDiagnosticSeverity;
  code: string;
  message: string;
  sheet?: string;
  row?: number;
  field?: string;
  value?: string;
}

export type CustomerImportChangeAction = 'create' | 'update' | 'unchanged';

export interface CustomerImportChangeSample {
  action: CustomerImportChangeAction;
  code: string;
  legalName: string;
  changedFields: string[];
}

export interface CustomerImportPreview {
  fileName: string;
  fileSize: number;
  fileHash: string;
  sheetName: string | null;
  valid: boolean;
  sourceRowCount: number;
  effectiveRowCount: number;
  createCount: number;
  updateCount: number;
  unchangedCount: number;
  duplicateCodeCount: number;
  duplicateTaxIdCount: number;
  unclassifiedCount: number;
  errorCount: number;
  warningCount: number;
  diagnosticCount: number;
  diagnosticsTruncated: boolean;
  errors: CustomerImportDiagnostic[];
  warnings: CustomerImportDiagnostic[];
  changes: CustomerImportChangeSample[];
}

export interface CustomerImportPreviewEnvelope {
  data: { preview: CustomerImportPreview };
}

export interface CustomerImportResult {
  fileName: string;
  fileHash: string;
  createdCount: number;
  updatedCount: number;
  unchangedCount: number;
  warningCount: number;
}

export interface CustomerImportEnvelope {
  data: { imported: CustomerImportResult };
}
