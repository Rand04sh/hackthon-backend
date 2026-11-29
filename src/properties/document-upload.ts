import { BadRequestException } from '@nestjs/common';
import type { Request } from 'express';

export const MAX_VERIFICATION_DOCUMENTS = 5;
export const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024;

const DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
]);

export function documentFileFilter(
  _req: Request,
  file: Express.Multer.File,
  callback: (error: Error | null, acceptFile: boolean) => void,
) {
  if (!file.mimetype || !DOCUMENT_MIME_TYPES.has(file.mimetype)) {
    return callback(
      new BadRequestException(
        'Only PDF or image files are allowed as ownership proofs',
      ),
      false,
    );
  }
  callback(null, true);
}

export function isValidDocumentBuffer(buffer: Buffer | undefined): boolean {
  if (!buffer?.length) {
    return false;
  }
  // PDF: "%PDF-"
  if (buffer.toString('ascii', 0, 5) === '%PDF-') {
    return true;
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return true;
  }
  // PNG: 89 50 4E 47
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return true;
  }
  // GIF: "GIF8"
  if (buffer.toString('ascii', 0, 4) === 'GIF8') {
    return true;
  }
  // WEBP: "RIFF"...."WEBP"
  if (
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return true;
  }
  return false;
}
