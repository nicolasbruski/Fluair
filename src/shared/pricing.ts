import type { LastOrderPrice } from './last-order-price.js';
import type { NullableImageReference } from './media.js';
import type { PriceListTaxComponentSnapshot, TaxCalculationMode } from './tax-components.js';

export const PRICE_LIST_TYPES = ['KIT_COMPONENT', 'STANDALONE_PRODUCT'] as const;
export type PriceListTypeCode = (typeof PRICE_LIST_TYPES)[number];

export const PRICE_LIST_IMPORT_PROFILES = [
  'FLAT_STANDALONE_V1',
  'FLAT_KIT_COMPONENT_V1',
  'COMMERCIAL_CATALOG_V1',
] as const;
export type PriceListImportProfile = (typeof PRICE_LIST_IMPORT_PROFILES)[number];

export const SPREADSHEET_FORMATS = ['XLS', 'XLSX', 'ODS'] as const;
export type SpreadsheetFormatCode = (typeof SPREADSHEET_FORMATS)[number];

export interface SpreadsheetDiagnostic {
  severity: 'ERROR' | 'WARNING';
  code: string;
  message: string;
  sheet?: string;
  row?: number;
  column?: number;
  field?: string;
}

export interface PriceListAudienceSummary {
  id: string;
  code: string;
  name: string;
  active: boolean;
}

export interface PriceListVersionDto {
  id: string;
  version: number;
  fileName: string;
  fileSize: number;
  fileHash: string;
  itemCount: number;
  importedBy: string;
  createdAt: string;
}

export interface PriceListDto {
  id: string;
  code: string;
  name: string;
  type: PriceListTypeCode;
  active: boolean;
  minimumOrderQuantity: number | null;
  maximumOrderQuantity: number | null;
  customerClasses: PriceListAudienceSummary[];
  customerSegments: PriceListAudienceSummary[];
  activeVersion: PriceListVersionDto | null;
  versions: PriceListVersionDto[];
  createdAt: string;
  updatedAt: string;
}

export interface PriceListsEnvelope {
  data: { priceLists: PriceListDto[]; spreadsheetMaxBytes?: number };
}

export type ManualImageConflictPolicy = 'KEEP_CURRENT' | 'USE_SOURCE';

export interface PriceListEnvelope {
  data: { priceList: PriceListDto };
}

export interface PriceListImportSummary {
  priceListId: string;
  version: PriceListVersionDto;
  itemCount: number;
  skippedRowCount?: number;
  unavailableItemCount: number;
  taxComponentCount: number;
  imageSummary: PriceListImportPersistedImageSummary;
  warnings: SpreadsheetDiagnostic[];
}

export interface PriceListImportPersistedImageSummary {
  createdCount: number;
  reusedCount: number;
  preservedCurrentCount: number;
  incompatibleCount: number;
}

export interface PriceListImportPreview {
  priceList: Pick<
    PriceListDto,
    | 'id'
    | 'code'
    | 'name'
    | 'type'
    | 'minimumOrderQuantity'
    | 'maximumOrderQuantity'
    | 'customerClasses'
    | 'customerSegments'
  >;
  fileName: string;
  fileSize: number;
  fileHash: string;
  format?: SpreadsheetFormatCode;
  sheetName?: string;
  profile?: PriceListImportProfile;
  valid: boolean;
  sourceRowCount?: number;
  effectiveRowCount?: number;
  skippedRowCount?: number;
  itemCount: number;
  uniqueCodeCount?: number;
  duplicateCodeCount?: number;
  zeroPriceCount?: number;
  missingTechnicalInformationCount?: number;
  recognizedColumns?: string[];
  ignoredColumns?: string[];
  taxPolicy?: PriceListImportTaxPolicySummary;
  taxSummary?: PriceListImportTaxSummary[];
  productImpact?: PriceListImportProductImpact;
  imageSummary?: PriceListImportImageSummary;
  imageResults?: PriceListImportImageResult[];
  imageFingerprint?: string;
  manualImageConflictPolicy?: ManualImageConflictPolicy;
  confirmationFingerprint?: string;
  errors: SpreadsheetDiagnostic[];
  warnings: SpreadsheetDiagnostic[];
  diagnosticsTruncated?: boolean;
  diagnosticTotal?: number;
  diagnosticCount?: number;
}

export interface PriceListImportTaxPolicySummary {
  code: string;
  status: 'RESOLVED' | 'UNRESOLVED' | 'NOT_APPLICABLE';
  monetaryTolerance: string | null;
  rounding: 'HALF_UP' | null;
  monetaryScale: number | null;
  rateScale: number | null;
  displayScale: number | null;
  roundingScope: 'UNIT_COMPONENT' | null;
  unresolvedComponents: string[];
}

export interface PriceListImportTaxSummary {
  code: string;
  calculationMode: TaxCalculationMode;
  rate: string | null;
  itemCount: number;
  reconciledCount: number;
  mismatchCount: number;
  sourceAmountTotal: string | null;
}

export interface PriceListImportProductImpact {
  newCount: number;
  existingCount: number;
  technicalInformationCreateCount: number;
  technicalInformationUpdateCount: number;
  technicalInformationPreserveCount: number;
}

export interface PriceListImportImageSummary {
  referencedCount: number;
  validCount: number;
  incompatibleCount: number;
  missingCount: number;
  duplicateHashCount: number;
  firstProductImageCount: number;
  currentImageConflictCount: number;
  reusableCurrentCount: number;
  importedImageConflictCount: number;
  manualImageConflictCount: number;
  keptCurrentCount: number;
  sourceBytes: number;
  uniqueSourceBytes: number;
}

export type PriceListImportImageStatus =
  | 'NEW_IMAGE'
  | 'REUSE_CURRENT'
  | 'REPLACE_IMPORTED'
  | 'REPLACE_MANUAL'
  | 'KEEP_MANUAL'
  | 'NO_SOURCE_IMAGE'
  | 'INCOMPATIBLE';

export interface PriceListImportImageResult {
  code: string;
  row: number;
  status: PriceListImportImageStatus;
  sourceSha256: string | null;
  representation: 'PNG' | 'JPEG' | 'WEBP' | 'EMF' | 'UNKNOWN' | null;
  conflictPolicy: 'KEEP_CURRENT' | 'REPLACE_IMPORTED' | 'USE_SOURCE' | null;
}

export interface PriceListImportPreviewEnvelope {
  data: { preview: PriceListImportPreview };
}

export interface PriceListImportEnvelope {
  data: { imported: PriceListImportSummary };
}

export interface PriceListStructureItem {
  code: string;
  description: string;
  minimumPrice: string | null;
  normalPrice: string | null;
  reference: string | null;
  technicalInformation?: string | null;
  unitPrice: string | null;
  commerciallyAvailable?: boolean | null;
  pisRate: string;
  cofinsRate: string;
  ipiRate: string | null;
  ipiIncluded: boolean | null;
  icmsRate: string;
  sourceRow: number;
  versionImage?: NullableImageReference;
  taxComponents?: PriceListTaxComponentSnapshot[];
}

export interface PriceListStructureEnvelope {
  data: {
    priceList: Pick<PriceListDto, 'id' | 'code' | 'name' | 'type'>;
    version: PriceListVersionDto;
    items: PriceListStructureItem[];
  };
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface CreatePriceListInput {
  code: string;
  name: string;
  type: PriceListTypeCode;
  active?: boolean | undefined;
  minimumOrderQuantity?: number | null | undefined;
  maximumOrderQuantity?: number | null | undefined;
  customerClassIds?: string[] | undefined;
  customerSegmentIds?: string[] | undefined;
}

export interface UpdatePriceListInput {
  name?: string | undefined;
  minimumOrderQuantity?: number | null | undefined;
  maximumOrderQuantity?: number | null | undefined;
  customerClassIds?: string[] | undefined;
  customerSegmentIds?: string[] | undefined;
}

export interface CalculatedItem {
  lineNumber: number;
  code: string;
  description: string;
  quantity: number;
  unit: string;
  minimumUnitPrice: number;
  normalUnitPrice: number;
  minimumTotal: number;
  normalTotal: number;
  hasPrice: boolean;
}

export interface ExistingCalculationSummary {
  id: string;
  version: number;
  priceListVersion: number;
  priceListVersionId: string;
  sourceFileHash: string;
  minimumTotal: number;
  normalTotal: number;
  createdAt: string;
  createdBy: string;
  image: NullableImageReference;
}

export interface CalculationPreview {
  kitCode: string;
  kitDescription: string;
  kitReference: string | null;
  warnings: SpreadsheetDiagnostic[];
  priceList: {
    id: string;
    code: string;
    name: string;
    customerClasses: PriceListAudienceSummary[];
  };
  priceListVersion: PriceListVersionDto;
  sourceFileHash: string;
  sourceFileName: string;
  minimumTotal: number;
  normalTotal: number;
  itemCount: number;
  missingPriceCount: number;
  items: CalculatedItem[];
  existing: ExistingCalculationSummary | null;
  currentKitImage: NullableImageReference;
  image: NullableImageReference;
}

export interface CalculationPreviewEnvelope {
  data: { preview: CalculationPreview };
}

export interface SavedCalculationSummary extends ExistingCalculationSummary {
  kitCode: string;
  kitDescription: string;
  priceListName: string;
  customerId: string | null;
  customerName: string | null;
  customerClass: PriceListAudienceSummary | null;
}

export interface CalculationSaveEnvelope {
  data: {
    calculation: SavedCalculationSummary;
    createdVersion: boolean;
    customerLinked: boolean;
  };
}

export type CalculationSearchSort =
  'code' | 'description' | 'reference' | 'priceList' | 'minimumTotal' | 'normalTotal' | 'createdAt';

export interface CalculationSearchItem {
  id: string;
  kitCode: string;
  kitDescription: string;
  reference: string | null;
  priceList: { id: string; code: string; name: string };
  minimumTotal: string;
  normalTotal: string;
  version: number;
  createdAt: string;
  createdBy: string;
  current: true;
  image: NullableImageReference;
}

export interface CalculationSearchEnvelope {
  data: {
    calculations: CalculationSearchItem[];
    filters: {
      priceLists: Array<{ id: string; code: string; name: string }>;
    };
    pagination: {
      page: number;
      pageSize: number;
      total: number;
      totalPages: number;
    };
  };
}

export interface CalculationDetailItem {
  lineNumber: number;
  code: string;
  description: string;
  quantity: string;
  unit: string;
  minimumUnitPrice: string;
  normalUnitPrice: string;
  minimumTotal: string;
  normalTotal: string;
  hasPrice: boolean;
}

export interface CalculationLinkedCustomer {
  id: string;
  code: string;
  legalName: string;
  className: string | null;
  linkedAt: string;
  linkedBy: string;
}

export interface CalculationDetail {
  id: string;
  version: number;
  current: boolean;
  kitCode: string;
  kitDescription: string;
  reference: string | null;
  priceList: { id: string; code: string; name: string };
  priceListVersion: { id: string; version: number };
  sourceFileName: string;
  sourceFileHash: string;
  minimumTotal: string;
  normalTotal: string;
  pisRate: string;
  cofinsRate: string;
  ipiRate: string;
  icmsRate: string;
  itemCount: number;
  missingPriceCount: number;
  origin: string;
  createdAt: string;
  createdBy: string;
  image: NullableImageReference;
  customers: CalculationLinkedCustomer[];
  items: CalculationDetailItem[];
}

export interface CalculationDetailEnvelope {
  data: { calculation: CalculationDetail };
}

export interface CalculationHistoryItem {
  id: string;
  version: number;
  current: boolean;
  priceListVersion: number;
  sourceFileName: string;
  sourceFileHash: string;
  minimumTotal: string;
  normalTotal: string;
  itemCount: number;
  missingPriceCount: number;
  origin: string;
  createdAt: string;
  createdBy: string;
  image: NullableImageReference;
  lastOrderPrice: LastOrderPrice | null;
}

export interface CalculationHistoryEnvelope {
  data: {
    kit: { code: string; description: string };
    priceList: { id: string; code: string; name: string };
    versions: CalculationHistoryItem[];
  };
}

export interface StandaloneProductCatalogItem {
  productId: string | null;
  code: string;
  description: string;
  reference: string;
  technicalInformation?: string | null;
  unitPrice: string;
  pisRate: string;
  cofinsRate: string;
  ipiRate: string;
  ipiIncluded: boolean;
  icmsRate: string;
  sourceRow: number;
  commerciallyAvailable?: boolean | null;
  taxComponents?: PriceListTaxComponentSnapshot[];
  image: NullableImageReference;
  versionImage?: NullableImageReference;
}

export interface StandaloneProductCatalogEnvelope {
  data: {
    priceList: Pick<
      PriceListDto,
      'id' | 'code' | 'name' | 'type' | 'minimumOrderQuantity' | 'maximumOrderQuantity'
    >;
    version: Pick<PriceListVersionDto, 'id' | 'version'>;
    products: StandaloneProductCatalogItem[];
  };
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface StandaloneProductPriceEnvelope {
  data: {
    priceList: Pick<
      PriceListDto,
      'id' | 'code' | 'name' | 'type' | 'minimumOrderQuantity' | 'maximumOrderQuantity'
    >;
    version: Pick<PriceListVersionDto, 'id' | 'version'>;
    product: StandaloneProductCatalogItem;
  };
}
