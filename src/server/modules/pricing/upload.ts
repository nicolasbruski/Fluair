import { createHash } from 'node:crypto';

import type { Request } from 'express';

import { AppError } from '../../errors/app-error.js';
import type { SpreadsheetFormat } from './spreadsheet-workbook.js';
import {
  DEFAULT_SPREADSHEET_LIMITS,
  validateSpreadsheetContainer,
  WorkbookReadError,
} from './spreadsheet-workbook.js';

export const DEFAULT_MAX_SPREADSHEET_SIZE = DEFAULT_SPREADSHEET_LIMITS.maxFileBytes;

export interface UploadedSpreadsheet {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  fileHash: string;
  format?: SpreadsheetFormat;
}

export function spreadsheetSizeLabel(maximumBytes: number): string {
  const megabytes = maximumBytes / 1024 / 1024;
  return `${Number.isInteger(megabytes) ? megabytes : megabytes.toFixed(1)} MB`;
}

function validateFormat(buffer: Buffer, fileName: string, maximumBytes: number): SpreadsheetFormat {
  let detected: SpreadsheetFormat;
  try {
    detected = validateSpreadsheetContainer(buffer, { maxFileBytes: maximumBytes }).format;
  } catch (error) {
    if (error instanceof WorkbookReadError) {
      throw new AppError(
        error.code === 'SPREADSHEET_TOO_LARGE' || error.code === 'ODS_ARCHIVE_LIMIT_EXCEEDED'
          ? 413
          : 400,
        error.code,
        error.message,
      );
    }
    throw error;
  }
  const extension = fileName.toLowerCase().match(/\.([^.]+)$/)?.[1];
  const expected: Record<string, SpreadsheetFormat> = { xls: 'XLS', xlsx: 'XLSX', ods: 'ODS' };
  if (!extension || expected[extension] !== detected) {
    throw new AppError(
      400,
      'INVALID_SPREADSHEET_SIGNATURE',
      'A extensão do arquivo não corresponde ao conteúdo da planilha.',
    );
  }
  return detected;
}

export function uploadedSpreadsheet(
  buffer: Buffer,
  fileNameValue: string,
  mimeTypeValue = 'application/octet-stream',
  maximumBytes = DEFAULT_MAX_SPREADSHEET_SIZE,
): UploadedSpreadsheet {
  if (buffer.length === 0) {
    throw new AppError(400, 'EMPTY_SPREADSHEET', 'Selecione um arquivo Excel válido.');
  }
  if (buffer.length > maximumBytes) {
    throw new AppError(
      413,
      'SPREADSHEET_TOO_LARGE',
      `A planilha deve ter no máximo ${spreadsheetSizeLabel(maximumBytes)}.`,
    );
  }
  const fileName = fileNameValue.trim();
  if (!fileName || fileName.length > 500) {
    throw new AppError(400, 'INVALID_UPLOAD_METADATA', 'O nome do arquivo enviado é inválido.');
  }
  if (!/\.(xls|xlsx|ods)$/i.test(fileName)) {
    throw new AppError(
      400,
      'INVALID_SPREADSHEET_EXTENSION',
      'Envie um arquivo .xls, .xlsx ou .ods.',
    );
  }
  const format = validateFormat(buffer, fileName, maximumBytes);
  return {
    buffer,
    fileName: fileName.slice(0, 255),
    mimeType: mimeTypeValue.slice(0, 120),
    fileHash: createHash('sha256').update(buffer).digest('hex'),
    format,
  };
}

function header(req: Request, name: string): string {
  const value = req.header(name)?.trim() ?? '';
  if (!value || value.length > 500) {
    throw new AppError(
      400,
      'INVALID_UPLOAD_METADATA',
      'Os dados do arquivo enviado são inválidos.',
    );
  }
  return value;
}

export function spreadsheetUpload(
  req: Request,
  maximumBytes = DEFAULT_MAX_SPREADSHEET_SIZE,
): UploadedSpreadsheet {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
    throw new AppError(400, 'EMPTY_SPREADSHEET', 'Selecione um arquivo Excel válido.');
  }
  if (req.body.length > maximumBytes) {
    throw new AppError(
      413,
      'SPREADSHEET_TOO_LARGE',
      `A planilha deve ter no máximo ${spreadsheetSizeLabel(maximumBytes)}.`,
    );
  }
  let fileName: string;
  try {
    fileName = decodeURIComponent(header(req, 'x-file-name'));
  } catch {
    throw new AppError(400, 'INVALID_UPLOAD_METADATA', 'O nome do arquivo enviado é inválido.');
  }
  if (!/\.(xls|xlsx|ods)$/i.test(fileName)) {
    throw new AppError(
      400,
      'INVALID_SPREADSHEET_EXTENSION',
      'Envie um arquivo .xls, .xlsx ou .ods.',
    );
  }
  return uploadedSpreadsheet(
    req.body,
    fileName,
    req.header('content-type') ?? 'application/octet-stream',
    maximumBytes,
  );
}
