import { z } from 'zod';

export const customerImportExpectedHashSchema = z
  .string({ required_error: 'Informe o hash retornado pela prévia.' })
  .trim()
  .regex(/^[a-f0-9]{64}$/i, 'O hash esperado é inválido.')
  .transform((value) => value.toLowerCase());
import { parseFiscalDocument } from '../../../shared/fiscal-document.js';

const code = z
  .string()
  .trim()
  .min(1, 'Informe o código do cliente.')
  .max(20, 'O código deve possuir no máximo 20 caracteres.')
  .regex(/^[A-Za-z0-9._/-]+$/, 'Use apenas letras, números, ponto, hífen, barra ou sublinhado.')
  .transform((value) => value.toUpperCase());
const legalName = z
  .string()
  .trim()
  .min(2, 'Informe uma razão social com pelo menos 2 caracteres.')
  .max(180);
const fiscalDocument = z
  .string()
  .max(32, 'Informe um CPF/CNPJ válido.')
  .nullable()
  .optional()
  .transform((value, context) => {
    if (value === undefined) return undefined;
    const result = parseFiscalDocument(value);
    if (!result.valid) {
      context.addIssue({ code: 'custom', message: result.message });
      return z.NEVER;
    }
    return result.value;
  });
const state = z
  .string()
  .trim()
  .max(2, 'Informe a UF com 2 letras.')
  .regex(/^$|^[A-Za-z]{2}$/, 'Informe a UF com 2 letras.')
  .optional()
  .transform((value) => value?.toUpperCase() || null);
const optionalText = (maximum: number) =>
  z
    .string()
    .trim()
    .max(maximum)
    .transform((value) => value || null);
const optionalNote = z
  .string()
  .trim()
  .max(2000, 'A observação deve possuir no máximo 2.000 caracteres.')
  .optional()
  .transform((value) => value || null);
const classificationId = (label: string) =>
  z
    .union([
      z.literal('').transform(() => null),
      z.string().trim().uuid(`${label} inválido.`),
      z.null(),
    ])
    .optional();
const classificationCode = z
  .union([
    z.literal('').transform(() => null),
    z
      .string()
      .trim()
      .min(1)
      .max(64)
      .transform((value) => value.toUpperCase())
      .pipe(z.string().regex(/^[A-Z0-9_]+$/, 'Código de classificação inválido.')),
    z.null(),
  ])
  .optional();

const customerFields = {
  code,
  legalName,
  taxId: fiscalDocument,
  /** Temporary input alias used by cached versions of the web application. */
  cnpj: fiscalDocument,
  city: optionalText(120)
    .optional()
    .transform((value) => value ?? null),
  state,
  segment: optionalText(80),
  customerClassId: classificationId('Classe de cliente'),
  customerClassCode: classificationCode,
  customerSegmentId: classificationId('Segmento de cliente'),
  customerSegmentCode: classificationCode,
  seller: optionalText(120),
  representative: optionalText(120),
  internalNote: optionalNote,
  orderNote: optionalNote,
};

function uniqueClassificationReference(
  input: {
    customerClassId?: string | null | undefined;
    customerClassCode?: string | null | undefined;
    customerSegmentId?: string | null | undefined;
    customerSegmentCode?: string | null | undefined;
  },
  context: z.RefinementCtx,
): void {
  if (input.customerClassId && input.customerClassCode) {
    context.addIssue({
      code: 'custom',
      path: ['customerClassCode'],
      message: 'Informe a classe por ID ou código, não pelos dois.',
    });
  }
  if (input.customerSegmentId && input.customerSegmentCode) {
    context.addIssue({
      code: 'custom',
      path: ['customerSegmentCode'],
      message: 'Informe o segmento por ID ou código, não pelos dois.',
    });
  }
}

function validateCustomerInput(
  input: Parameters<typeof uniqueClassificationReference>[0] & {
    taxId?: string | null | undefined;
    cnpj?: string | null | undefined;
  },
  context: z.RefinementCtx,
): void {
  uniqueClassificationReference(input, context);
  if (input.taxId !== undefined && input.cnpj !== undefined && input.taxId !== input.cnpj) {
    context.addIssue({
      code: 'custom',
      path: ['cnpj'],
      message: 'CPF/CNPJ divergente do campo taxId.',
    });
  }
}

function canonicalCustomerInput<
  T extends { taxId?: string | null | undefined; cnpj?: string | null | undefined },
>(input: T): Omit<T, 'cnpj'> & { taxId: string | null } {
  const { cnpj, ...rest } = input;
  return { ...rest, taxId: input.taxId ?? cnpj ?? null };
}

export const customerIdSchema = z.object({ id: z.string().uuid('Cliente inválido.') });
export const createCustomerSchema = z
  .object(customerFields)
  .strict()
  .superRefine(validateCustomerInput)
  .transform(canonicalCustomerInput);
export const createCustomerPreRegistrationSchema = z
  .object({
    legalName,
    customerClassId: z.string().uuid('Classe de cliente inválida.'),
    customerSegmentId: z.string().uuid('Segmento de cliente inválido.'),
  })
  .strict();
export const updateCustomerSchema = z
  .object(customerFields)
  .strict()
  .superRefine(validateCustomerInput)
  .transform(canonicalCustomerInput);

export const customerListQuerySchema = z
  .object({
    search: z.string().trim().max(180).optional(),
    customerClassId: z.string().uuid('Classe de cliente inválida.').optional(),
    customerSegmentId: z.string().uuid('Segmento de cliente inválido.').optional(),
    segment: z.string().trim().max(80).optional(),
    seller: z.string().trim().max(120).optional(),
    representative: z.string().trim().max(120).optional(),
    directOnly: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    status: z.enum(['active', 'inactive', 'all']).default('active'),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(10).max(100).default(25),
  })
  .strict();

export const customerExportQuerySchema = customerListQuerySchema.omit({
  page: true,
  pageSize: true,
});
