import { readFileSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

import { parsePriceListWorkbook } from '../src/server/modules/pricing/spreadsheet-parser.js';

const inputPath = process.argv[2];
if (!inputPath) {
  throw new Error('Uso: npm run benchmark:price-list-import -- <arquivo.xls|xlsx|ods>');
}

const absolutePath = resolve(process.cwd(), inputPath);
const bytes = statSync(absolutePath).size;
const input = readFileSync(absolutePath);
const heapBefore = process.memoryUsage().heapUsed;
const startedAt = performance.now();

try {
  const parsed = parsePriceListWorkbook('STANDALONE_PRODUCT', input);
  const heapAfter = process.memoryUsage().heapUsed;
  process.stdout.write(
    `${JSON.stringify({
      file: basename(absolutePath),
      bytes,
      format: parsed.format,
      profile: parsed.profile,
      itemCount: parsed.items.length,
      warningCount: parsed.warnings.length,
      elapsedMs: Math.round(performance.now() - startedAt),
      heapDeltaMiB: Number(((heapAfter - heapBefore) / 1024 / 1024).toFixed(1)),
    })}\n`,
  );
} catch (error) {
  const heapAfter = process.memoryUsage().heapUsed;
  const safeError = error as { code?: string };
  process.stdout.write(
    `${JSON.stringify({
      file: basename(absolutePath),
      bytes,
      errorCode: safeError.code ?? 'UNKNOWN',
      elapsedMs: Math.round(performance.now() - startedAt),
      heapDeltaMiB: Number(((heapAfter - heapBefore) / 1024 / 1024).toFixed(1)),
    })}\n`,
  );
  process.exitCode = 2;
}
