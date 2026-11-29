import { BadRequestException } from '@nestjs/common';
import { vi } from 'vitest';
import type { Request } from 'express';
import {
  documentFileFilter,
  isValidDocumentBuffer,
} from './document-upload.js';

const req = {} as Request;
const fileWith = (mimetype: string) =>
  ({ mimetype, originalname: 'doc' }) as Express.Multer.File;
const callback = vi.fn();

describe('documentFileFilter', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])(
    'accepts %s',
    (mimetype) => {
      documentFileFilter(req, fileWith(mimetype), callback);
      expect(callback).toHaveBeenCalledWith(null, true);
    },
  );

  it.each(['application/x-msdownload', 'text/html', 'application/zip', ''])(
    'rejects %s',
    (mimetype) => {
      documentFileFilter(req, fileWith(mimetype), callback);
      expect(callback).toHaveBeenCalledWith(
        expect.any(BadRequestException),
        false,
      );
    },
  );
});

describe('isValidDocumentBuffer', () => {
  it('accepts PDF magic bytes', () => {
    expect(isValidDocumentBuffer(Buffer.from('%PDF-1.7 rest'))).toBe(true);
  });

  it('accepts PNG magic bytes', () => {
    expect(
      isValidDocumentBuffer(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      ),
    ).toBe(true);
  });

  it('accepts JPEG magic bytes', () => {
    expect(
      isValidDocumentBuffer(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])),
    ).toBe(true);
  });

  it.each([
    Buffer.from('plain text'),
    Buffer.from([0x4d, 0x5a, 0x90, 0x00]), // PE/executable
    Buffer.from(''),
  ])('rejects invalid content %#', (buffer) => {
    expect(isValidDocumentBuffer(buffer)).toBe(false);
  });

  it('rejects undefined or empty buffers', () => {
    expect(isValidDocumentBuffer(undefined)).toBe(false);
    expect(isValidDocumentBuffer(Buffer.alloc(0))).toBe(false);
  });
});
