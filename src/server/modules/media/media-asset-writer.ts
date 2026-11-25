import type { Prisma } from '@prisma/client';

import type { ProcessedMedia } from './media.types.js';

export async function createMediaAsset(
  transaction: Prisma.TransactionClient,
  media: ProcessedMedia,
  createdByUserId: string,
  origin: 'CALCULATION_UPLOAD' | 'PRICE_LIST_IMPORT',
): Promise<string> {
  const asset = await transaction.mediaAsset.create({
    data: {
      ...media,
      displayData: Uint8Array.from(media.displayData),
      thumbnailData: Uint8Array.from(media.thumbnailData),
      createdByUserId,
      origin,
    },
    select: { id: true },
  });
  return asset.id;
}
