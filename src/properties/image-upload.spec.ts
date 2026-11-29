import { BadRequestException } from '@nestjs/common';
import type { Request } from 'express';
import { imageFileFilter } from './image-upload.js';

const req = {} as Request;

function fileWithMime(mimetype: string) {
  return { mimetype } as Express.Multer.File;
}

describe('imageFileFilter', () => {
  it('accepts image mime types', () => {
    const callback = vi.fn();

    imageFileFilter(req, fileWithMime('image/png'), callback);

    expect(callback).toHaveBeenCalledWith(null, true);
  });

  it('rejects non-image mime types with BadRequestException', () => {
    const callback = vi.fn();

    imageFileFilter(req, fileWithMime('application/pdf'), callback);

    expect(callback).toHaveBeenCalledWith(
      expect.any(BadRequestException),
      false,
    );
  });

  it('rejects missing mime type', () => {
    const callback = vi.fn();

    imageFileFilter(req, fileWithMime(''), callback);

    expect(callback).toHaveBeenCalledWith(
      expect.any(BadRequestException),
      false,
    );
  });
});
