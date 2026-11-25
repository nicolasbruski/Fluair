import { Prisma } from '@prisma/client';

import type {
  PriceListImportImageSummary,
  PriceListImportProductImpact,
  PriceListImportTaxPolicySummary,
  PriceListImportTaxSummary,
  PriceListImportProfile,
  SpreadsheetDiagnostic,
} from '../../../shared/pricing.js';
import type { TaxCalculationMode, TaxComponentCode } from '../../../shared/tax-components.js';
import type {
  ParsedPriceListWorkbook,
  ParsedTaxComponent,
  PriceListItemInput,
} from '../pricing/spreadsheet-parser.js';

const DIAGNOSTIC_LIMIT = 100;

export interface ExistingProductForImport {
  code: string;
  technicalInformation: string | null;
  currentImageId: string | null;
  currentImageSourceSha256?: string | null;
  currentImageOrigin?: string | null;
}

export interface ImportTaxComponentPolicy {
  code: TaxComponentCode;
  calculationMode: TaxCalculationMode;
  includedInPrice: boolean;
  required: boolean;
  reconcileAgainstUnitPrice: boolean;
}

export interface ImportTaxPolicy {
  code: string;
  status: 'RESOLVED' | 'UNRESOLVED' | 'NOT_APPLICABLE';
  monetaryTolerance: string | null;
  rounding: 'HALF_UP' | null;
  monetaryScale: number | null;
  rateScale: number | null;
  displayScale: number | null;
  roundingScope: 'UNIT_COMPONENT' | null;
  unresolvedComponents: TaxComponentCode[];
  components: ImportTaxComponentPolicy[];
}

export interface PriceListImportAnalysis {
  sourceRowCount: number;
  effectiveRowCount: number;
  uniqueCodeCount: number;
  duplicateCodeCount: number;
  zeroPriceCount: number;
  missingTechnicalInformationCount: number;
  recognizedColumns: string[];
  ignoredColumns: string[];
  taxPolicy: PriceListImportTaxPolicySummary;
  taxSummary: PriceListImportTaxSummary[];
  productImpact: PriceListImportProductImpact;
  imageSummary: PriceListImportImageSummary;
  errors: SpreadsheetDiagnostic[];
  warnings: SpreadsheetDiagnostic[];
  diagnosticTotal: number;
  diagnosticsTruncated: boolean;
}

const LEGACY_COMPONENTS: ImportTaxComponentPolicy[] = ['PIS', 'COFINS', 'ICMS', 'IPI'].map(
  (code) => ({
    code: code as TaxComponentCode,
    calculationMode: 'RATE_ON_UNIT_PRICE',
    includedInPrice: false,
    required: false,
    reconcileAgainstUnitPrice: false,
  }),
);

export function taxPolicyForProfile(profile: PriceListImportProfile | undefined): ImportTaxPolicy {
  if (profile === 'COMMERCIAL_CATALOG_V1') {
    return {
      code: 'COMMERCIAL_CATALOG_V1_APPROVED_2026_11_21',
      status: 'RESOLVED',
      monetaryTolerance: '0.01',
      rounding: 'HALF_UP',
      monetaryScale: 2,
      rateScale: 2,
      displayScale: 2,
      roundingScope: 'UNIT_COMPONENT',
      unresolvedComponents: [],
      components: [
        {
          code: 'IPI',
          calculationMode: 'FIXED_SOURCE_UNIT_AMOUNT',
          includedInPrice: false,
          required: true,
          reconcileAgainstUnitPrice: false,
        },
        {
          code: 'ICMS',
          calculationMode: 'RATE_ON_UNIT_PRICE',
          includedInPrice: false,
          required: true,
          reconcileAgainstUnitPrice: true,
        },
        {
          code: 'PIS_COFINS',
          calculationMode: 'RATE_ON_UNIT_PRICE',
          includedInPrice: false,
          required: true,
          reconcileAgainstUnitPrice: true,
        },
      ],
    };
  }
  return {
    code: 'LEGACY_IMPORT_COMPATIBILITY_V1',
    status: 'RESOLVED',
    monetaryTolerance: '0.01',
    rounding: 'HALF_UP',
    monetaryScale: 2,
    rateScale: 2,
    displayScale: 2,
    roundingScope: 'UNIT_COMPONENT',
    unresolvedComponents: [],
    components: LEGACY_COMPONENTS,
  };
}

function profileColumns(profile: PriceListImportProfile | undefined): string[] {
  switch (profile) {
    case 'FLAT_KIT_COMPONENT_V1':
      return ['code', 'description', 'minimumPrice', 'normalPrice', 'PIS', 'COFINS', 'ICMS', 'IPI'];
    case 'FLAT_STANDALONE_V1':
      return ['code', 'description', 'reference', 'unitPrice', 'PIS', 'COFINS', 'ICMS', 'IPI'];
    case 'COMMERCIAL_CATALOG_V1':
      return [
        'image',
        'code',
        'description',
        'reference',
        'technicalInformation',
        'IPI',
        'ICMS',
        'PIS_COFINS',
        'unitPrice',
      ];
    default:
      return [];
  }
}

export function taxComponentsForItem(
  item: PriceListItemInput,
  policy?: ImportTaxPolicy,
): ParsedTaxComponent[] {
  const applyPolicy = (components: ParsedTaxComponent[]): ParsedTaxComponent[] => {
    if (!policy) return components;
    const policyByCode = new Map(policy.components.map((component) => [component.code, component]));
    return components.map((component) => {
      const componentPolicy = policyByCode.get(component.code);
      return componentPolicy
        ? {
            ...component,
            calculationMode: componentPolicy.calculationMode,
            includedInPrice: componentPolicy.includedInPrice,
          }
        : component;
    });
  };
  if ('taxComponents' in item && item.taxComponents) return applyPolicy(item.taxComponents);
  const rateComponent = (
    code: TaxComponentCode,
    rate: number,
    displayOrder: number,
  ): ParsedTaxComponent => ({
    code,
    calculationMode: 'RATE_ON_UNIT_PRICE',
    rate,
    sourceUnitAmount: null,
    sourceTaxBase: null,
    includedInPrice: false,
    sourceLabel: code,
    sourceColumn: null,
    displayOrder,
  });
  return applyPolicy([
    rateComponent('PIS', item.pisRate, 1),
    rateComponent('COFINS', item.cofinsRate, 2),
    rateComponent('ICMS', item.icmsRate, 3),
    rateComponent('IPI', item.ipiRate, 4),
  ]);
}

function money(value: number): Prisma.Decimal {
  return new Prisma.Decimal(String(value));
}

function decimalString(value: Prisma.Decimal): string {
  return value.toDecimalPlaces(8).toFixed();
}

export function analyzePriceListImport(
  parsed: ParsedPriceListWorkbook,
  existingProducts: readonly ExistingProductForImport[] = [],
  policy: ImportTaxPolicy = taxPolicyForProfile(parsed.profile),
): PriceListImportAnalysis {
  const errors: SpreadsheetDiagnostic[] = [];
  const warnings = [...parsed.warnings];
  const counts = new Map<string, number>();
  for (const item of parsed.items) counts.set(item.code, (counts.get(item.code) ?? 0) + 1);
  const duplicateCodeCount = [...counts.values()].filter((count) => count > 1).length;
  const uniqueCodeCount = counts.size;
  const existingByCode = new Map(existingProducts.map((product) => [product.code, product]));

  let zeroPriceCount = 0;
  let missingTechnicalInformationCount = 0;
  let technicalInformationCreateCount = 0;
  let technicalInformationUpdateCount = 0;
  let technicalInformationPreserveCount = 0;
  const impactCodes = new Set<string>();
  for (const item of parsed.items) {
    if ('unitPrice' in item && money(item.unitPrice).isZero()) {
      zeroPriceCount += 1;
      if (
        !warnings.some((entry) => entry.code === 'ZERO_PRICE_ITEM' && entry.row === item.sourceRow)
      ) {
        warnings.push({
          severity: 'WARNING',
          code: 'ZERO_PRICE_ITEM',
          message: `O produto ${item.code} possui preço zero e ficará indisponível para venda.`,
          row: item.sourceRow,
          field: 'unitPrice',
        });
      }
    }
    if (parsed.profile === 'COMMERCIAL_CATALOG_V1') {
      if (!item.description.trim()) {
        errors.push({
          severity: 'ERROR',
          code: 'REQUIRED_PRODUCT_DESCRIPTION',
          message: `O produto ${item.code} não possui descrição.`,
          row: item.sourceRow,
          field: 'description',
        });
      }
      if ('reference' in item && !item.reference.trim()) {
        errors.push({
          severity: 'ERROR',
          code: 'REQUIRED_PRODUCT_REFERENCE',
          message: `O produto ${item.code} não possui referência.`,
          row: item.sourceRow,
          field: 'reference',
        });
      }
      if (!('technicalInformation' in item) || !item.technicalInformation) {
        missingTechnicalInformationCount += 1;
      }
    }
    if (!impactCodes.has(item.code)) {
      impactCodes.add(item.code);
      if ('technicalInformation' in item && item.technicalInformation) {
        const existing = existingByCode.get(item.code);
        if (!existing?.technicalInformation) technicalInformationCreateCount += 1;
        else if (existing.technicalInformation !== item.technicalInformation)
          technicalInformationUpdateCount += 1;
        else technicalInformationPreserveCount += 1;
      } else if (existingByCode.get(item.code)?.technicalInformation) {
        technicalInformationPreserveCount += 1;
      }
    }
  }

  if (policy.status === 'UNRESOLVED') {
    errors.push({
      severity: 'ERROR',
      code: 'TAX_POLICY_UNRESOLVED',
      message:
        'A política fiscal deste perfil ainda depende de aprovação do responsável de negócio.',
      field: 'taxPolicy',
    });
  }

  const taxSummary: PriceListImportTaxSummary[] = [];
  for (const componentPolicy of policy.components) {
    const components = parsed.items.flatMap((item) =>
      taxComponentsForItem(item)
        .filter(({ code }) => code === componentPolicy.code)
        .map((component) => ({ item, component })),
    );
    if (componentPolicy.required && components.length !== parsed.items.length) {
      errors.push({
        severity: 'ERROR',
        code: 'TAX_COMPONENT_MISSING',
        message: `O componente ${componentPolicy.code} é obrigatório para todos os itens.`,
        field: `taxComponents.${componentPolicy.code}`,
      });
    }
    let reconciledCount = 0;
    let mismatchCount = 0;
    let sourceAmountTotal: Prisma.Decimal | null = null;
    const rates = new Set<string>();
    for (const { item, component } of components) {
      if (component.rate !== null) rates.add(decimalString(money(component.rate)));
      if (component.sourceUnitAmount !== null) {
        const sourceAmount = money(component.sourceUnitAmount);
        sourceAmountTotal = (sourceAmountTotal ?? new Prisma.Decimal(0)).plus(sourceAmount);
        if (
          policy.status === 'RESOLVED' &&
          policy.monetaryTolerance !== null &&
          componentPolicy.reconcileAgainstUnitPrice &&
          component.rate !== null &&
          'unitPrice' in item
        ) {
          const expected = money(item.unitPrice)
            .mul(money(component.rate))
            .div(100)
            .toDecimalPlaces(policy.monetaryScale ?? 2, Prisma.Decimal.ROUND_HALF_UP);
          const difference = sourceAmount.minus(expected).abs();
          if (difference.greaterThan(new Prisma.Decimal(policy.monetaryTolerance))) {
            mismatchCount += 1;
            errors.push({
              severity: 'ERROR',
              code: 'TAX_AMOUNT_MISMATCH',
              message: `${componentPolicy.code} do produto ${item.code}: recebido ${decimalString(sourceAmount)}, esperado ${decimalString(expected)}.`,
              row: item.sourceRow,
              ...(component.sourceColumn === null ? {} : { column: component.sourceColumn }),
              field: `taxComponents.${componentPolicy.code}.sourceUnitAmount`,
            });
          } else {
            reconciledCount += 1;
          }
        }
      }
    }
    if (components.length > 0) {
      taxSummary.push({
        code: componentPolicy.code,
        calculationMode: componentPolicy.calculationMode,
        rate: rates.size === 1 ? [...rates][0]! : null,
        itemCount: components.length,
        reconciledCount,
        mismatchCount,
        sourceAmountTotal: sourceAmountTotal === null ? null : decimalString(sourceAmountTotal),
      });
    }
  }

  const allDiagnostics = [...errors, ...warnings];
  const referencedCount = parsed.imageReferences?.length ?? 0;
  return {
    sourceRowCount: parsed.sourceRowCount ?? parsed.items.length,
    effectiveRowCount: parsed.effectiveRowCount ?? parsed.items.length,
    uniqueCodeCount,
    duplicateCodeCount,
    zeroPriceCount,
    missingTechnicalInformationCount,
    recognizedColumns: parsed.recognizedColumns ?? profileColumns(parsed.profile),
    ignoredColumns: parsed.ignoredColumns ?? [],
    taxPolicy: {
      code: policy.code,
      status: policy.status,
      monetaryTolerance: policy.monetaryTolerance,
      rounding: policy.rounding,
      monetaryScale: policy.monetaryScale,
      rateScale: policy.rateScale,
      displayScale: policy.displayScale,
      roundingScope: policy.roundingScope,
      unresolvedComponents: policy.unresolvedComponents,
    },
    taxSummary,
    productImpact: {
      newCount: [...counts.keys()].filter((code) => !existingByCode.has(code)).length,
      existingCount: [...counts.keys()].filter((code) => existingByCode.has(code)).length,
      technicalInformationCreateCount,
      technicalInformationUpdateCount,
      technicalInformationPreserveCount,
    },
    imageSummary: {
      referencedCount,
      validCount: 0,
      incompatibleCount: 0,
      missingCount: referencedCount,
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
    errors: errors.slice(0, DIAGNOSTIC_LIMIT),
    warnings: warnings.slice(0, Math.max(0, DIAGNOSTIC_LIMIT - errors.length)),
    diagnosticTotal: allDiagnostics.length,
    diagnosticsTruncated: allDiagnostics.length > DIAGNOSTIC_LIMIT,
  };
}
