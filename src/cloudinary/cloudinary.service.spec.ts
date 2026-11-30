import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cloudinary from 'cloudinary';
import {
  CloudinaryService,
  SIGNED_DOCUMENT_URL_TTL_SECONDS,
} from './cloudinary.service.js';

describe('CloudinaryService', () => {
  let service: CloudinaryService;

  const env = {
    'cloudinary.cloudName': 'demo-cloud',
    'cloudinary.apiKey': '123456789012345',
    'cloudinary.apiSecret': 'demo-secret',
  };

  const configService = {
    getOrThrow: vi.fn((key: string) => {
      if (!(key in env)) {
        throw new Error(`Missing config key: ${key}`);
      }
      return env[key as keyof typeof env];
    }),
  };

  let configSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.clearAllMocks();
    configSpy = vi
      .spyOn(cloudinary.v2, 'config')
      .mockReturnValue(cloudinary.v2);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CloudinaryService,
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();

    service = module.get<CloudinaryService>(CloudinaryService);
  });

  afterEach(() => {
    configSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it('configures the Cloudinary client on module init', () => {
    service.onModuleInit();

    expect(configSpy).toHaveBeenCalledWith({
      cloud_name: 'demo-cloud',
      api_key: '123456789012345',
      api_secret: 'demo-secret',
    });
  });

  it('exposes the configured v2 client', () => {
    expect(service.client).toBe(cloudinary.v2);
  });

  it('throws when Cloudinary credentials are missing', () => {
    configService.getOrThrow.mockImplementationOnce(() => {
      throw new Error('Missing config key: cloudinary.cloudName');
    });

    expect(() => service.onModuleInit()).toThrow(
      'Missing config key: cloudinary.cloudName',
    );
  });

  describe('uploadImage', () => {
    const fakeResult = {
      secure_url:
        'https://res.cloudinary.com/demo/image/upload/v1/shafaf/properties/abc.jpg',
      public_id: 'shafaf/properties/abc',
    };

    it('uploads a buffer to the properties folder and returns urls', async () => {
      const end = vi.fn();
      const uploadSpy = vi
        .spyOn(cloudinary.v2.uploader, 'upload_stream')
        .mockImplementation(((_options: unknown, callback: Function) => {
          callback(null, fakeResult);
          return { end };
        }) as never);

      const buffer = Buffer.from('fake-image');
      const result = await service.uploadImage(buffer);

      expect(uploadSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          folder: 'shafaf/properties',
          resource_type: 'image',
        }),
        expect.any(Function),
      );
      expect(end).toHaveBeenCalledWith(buffer);
      expect(result).toEqual({
        secureUrl: fakeResult.secure_url,
        publicId: fakeResult.public_id,
      });
    });

    it('throws InternalServerErrorException when upload fails', async () => {
      vi.spyOn(cloudinary.v2.uploader, 'upload_stream').mockImplementation(
        ((_options: unknown, callback: Function) => {
          callback(new Error('cloudinary error'), null);
          return { end: vi.fn() };
        }) as never,
      );

      await expect(service.uploadImage(Buffer.from('x'))).rejects.toThrow(
        InternalServerErrorException,
      );
    });
  });

  describe('deleteImage', () => {
    it('deletes an existing image', async () => {
      const destroySpy = vi
        .spyOn(cloudinary.v2.uploader, 'destroy')
        .mockImplementation(((_publicId: string, _options: unknown, callback: Function) => {
          callback(null, { result: 'ok' });
        }) as never);

      const result = await service.deleteImage('shafaf/properties/abc');

      expect(destroySpy).toHaveBeenCalledWith(
        'shafaf/properties/abc',
        { resource_type: 'image' },
        expect.any(Function),
      );
      expect(result).toEqual({ deleted: true });
    });

    it('returns deleted:false when the image does not exist', async () => {
      vi.spyOn(cloudinary.v2.uploader, 'destroy').mockImplementation(
        ((_publicId: string, _options: unknown, callback: Function) => {
          callback(null, { result: 'not found' });
        }) as never,
      );

      const result = await service.deleteImage('shafaf/properties/missing');

      expect(result).toEqual({ deleted: false });
    });

    it('retries with type=authenticated when the asset is a private document', async () => {
      const destroySpy = vi
        .spyOn(cloudinary.v2.uploader, 'destroy')
        .mockImplementation(((
          _publicId: string,
          options: { type?: string },
          callback: Function,
        ) => {
          callback(
            null,
            { result: options?.type === 'authenticated' ? 'ok' : 'not found' },
          );
        }) as never);

      const result = await service.deleteImage(
        'shafaf/verifications/doc1',
        'raw',
      );

      expect(destroySpy).toHaveBeenCalledTimes(2);
      expect(destroySpy).toHaveBeenLastCalledWith(
        'shafaf/verifications/doc1',
        { resource_type: 'raw', type: 'authenticated' },
        expect.any(Function),
      );
      expect(result).toEqual({ deleted: true });
    });

    it('throws InternalServerErrorException when deletion fails', async () => {
      vi.spyOn(cloudinary.v2.uploader, 'destroy').mockImplementation(
        ((_publicId: string, _options: unknown, callback: Function) => {
          callback(new Error('cloudinary error'), null);
        }) as never,
      );

      await expect(
        service.deleteImage('shafaf/properties/abc'),
      ).rejects.toThrow(InternalServerErrorException);
    });

    it('passes a custom resource_type for non-image assets', async () => {
      const destroySpy = vi
        .spyOn(cloudinary.v2.uploader, 'destroy')
        .mockImplementation(((_publicId: string, _options: unknown, callback: Function) => {
          callback(null, { result: 'ok' });
        }) as never);

      await service.deleteImage('shafaf/verifications/doc1', 'raw');

      expect(destroySpy).toHaveBeenCalledWith(
        'shafaf/verifications/doc1',
        { resource_type: 'raw' },
        expect.any(Function),
      );
    });
  });

  describe('uploadPrivateDocument', () => {
    const fakeResult = {
      public_id: 'shafaf/verifications/doc1',
      resource_type: 'raw',
      format: 'pdf',
    };

    it('uploads with authenticated delivery type to the verifications folder', async () => {
      const end = vi.fn();
      const uploadSpy = vi
        .spyOn(cloudinary.v2.uploader, 'upload_stream')
        .mockImplementation(((_options: unknown, callback: Function) => {
          callback(null, fakeResult);
          return { end };
        }) as never);

      const buffer = Buffer.from('%PDF-1.4 fake');
      const result = await service.uploadPrivateDocument(buffer);

      expect(uploadSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          folder: 'shafaf/verifications',
          resource_type: 'auto',
          type: 'authenticated',
        }),
        expect.any(Function),
      );
      expect(end).toHaveBeenCalledWith(buffer);
      expect(result).toEqual({
        publicId: 'shafaf/verifications/doc1',
        resourceType: 'raw',
        format: 'pdf',
      });
    });

    it('throws InternalServerErrorException when upload fails', async () => {
      vi.spyOn(cloudinary.v2.uploader, 'upload_stream').mockImplementation(
        ((_options: unknown, callback: Function) => {
          callback(new Error('cloudinary error'), null);
          return { end: vi.fn() };
        }) as never,
      );

      await expect(
        service.uploadPrivateDocument(Buffer.from('x')),
      ).rejects.toThrow(InternalServerErrorException);
    });
  });

  describe('getSignedDocumentUrl', () => {
    it('delegates to private_download_url with authenticated type and expiry', () => {
      const downloadSpy = vi
        .spyOn(service.client.utils, 'private_download_url')
        .mockReturnValue('https://api.cloudinary.com/download');
      const before = Math.floor(Date.now() / 1000);

      service.getSignedDocumentUrl('shafaf/verifications/doc1', 'raw', 'pdf');

      expect(downloadSpy).toHaveBeenCalledWith(
        'shafaf/verifications/doc1',
        'pdf',
        expect.objectContaining({
          resource_type: 'raw',
          type: 'authenticated',
        }),
      );
      const options = downloadSpy.mock.calls[0][2] as { expires_at: number };
      expect(options.expires_at).toBeGreaterThanOrEqual(
        before + SIGNED_DOCUMENT_URL_TTL_SECONDS,
      );
      expect(options.expires_at).toBeLessThanOrEqual(
        Math.floor(Date.now() / 1000) + SIGNED_DOCUMENT_URL_TTL_SECONDS,
      );
    });

    it('produces a real signed download URL with expires_at embedded', () => {
      configSpy.mockRestore();
      cloudinary.v2.config({
        cloud_name: 'demo-cloud',
        api_key: '123456789012345',
        api_secret: 'demo-secret',
      });

      const url = service.getSignedDocumentUrl(
        'shafaf/verifications/doc1',
        'raw',
        'pdf',
      );

      expect(url).toContain('api.cloudinary.com');
      expect(url).toContain('/raw/download');
      expect(url).toContain('type=authenticated');
      expect(url).toContain('signature=');
      const expiresAt = Number(
        new URL(url).searchParams.get('expires_at'),
      );
      const now = Math.floor(Date.now() / 1000);
      expect(expiresAt).toBeGreaterThan(now);
      expect(expiresAt).toBeLessThanOrEqual(
        now + SIGNED_DOCUMENT_URL_TTL_SECONDS,
      );
    });
  });
});
