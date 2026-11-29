import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cloudinary from 'cloudinary';
import { CloudinaryService } from './cloudinary.service.js';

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
        .mockImplementation(((_publicId: string, callback: Function) => {
          callback(null, { result: 'ok' });
        }) as never);

      const result = await service.deleteImage('shafaf/properties/abc');

      expect(destroySpy).toHaveBeenCalledWith(
        'shafaf/properties/abc',
        expect.any(Function),
      );
      expect(result).toEqual({ deleted: true });
    });

    it('returns deleted:false when the image does not exist', async () => {
      vi.spyOn(cloudinary.v2.uploader, 'destroy').mockImplementation(
        ((_publicId: string, callback: Function) => {
          callback(null, { result: 'not found' });
        }) as never,
      );

      const result = await service.deleteImage('shafaf/properties/missing');

      expect(result).toEqual({ deleted: false });
    });

    it('throws InternalServerErrorException when deletion fails', async () => {
      vi.spyOn(cloudinary.v2.uploader, 'destroy').mockImplementation(
        ((_publicId: string, callback: Function) => {
          callback(new Error('cloudinary error'), null);
        }) as never,
      );

      await expect(
        service.deleteImage('shafaf/properties/abc'),
      ).rejects.toThrow(InternalServerErrorException);
    });
  });
});
