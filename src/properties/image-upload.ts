import { BadRequestException } from '@nestjs/common';
import type { Request } from 'express';

export const MAX_IMAGES_PER_PROPERTY = 10;
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;

export function imageFileFilter(
  _req: Request,
  file: Express.Multer.File,
  callback: (error: Error | null, acceptFile: boolean) => void,
) {
  if (!file.mimetype?.startsWith('image/')) {
    return callback(
      new BadRequestException('Only image files are allowed'),
      false,
    );
  }
  callback(null, true);
}
