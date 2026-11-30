import {
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cloudinary from 'cloudinary';

export interface UploadedImage {
  secureUrl: string;
  publicId: string;
}

export interface DeleteImageResult {
  deleted: boolean;
}

export interface UploadedDocument {
  publicId: string;
  resourceType: string;
  format: string;
}

const PROPERTIES_FOLDER = 'shafaf/properties';
const VERIFICATIONS_FOLDER = 'shafaf/verifications';
export const SIGNED_DOCUMENT_URL_TTL_SECONDS = 15 * 60;

@Injectable()
export class CloudinaryService implements OnModuleInit {
  private readonly logger = new Logger(CloudinaryService.name);

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    cloudinary.v2.config({
      cloud_name: this.config.getOrThrow<string>('cloudinary.cloudName'),
      api_key: this.config.getOrThrow<string>('cloudinary.apiKey'),
      api_secret: this.config.getOrThrow<string>('cloudinary.apiSecret'),
    });
    this.logger.log('Cloudinary client configured');
  }

  get client() {
    return cloudinary.v2;
  }

  async uploadImage(buffer: Buffer): Promise<UploadedImage> {
    try {
      return await new Promise<UploadedImage>((resolve, reject) => {
        const stream = this.client.uploader.upload_stream(
          {
            folder: PROPERTIES_FOLDER,
            resource_type: 'image',
          },
          (error, result) => {
            if (error || !result) {
              reject(error ?? new Error('Cloudinary upload failed'));
              return;
            }
            resolve({
              secureUrl: result.secure_url,
              publicId: result.public_id,
            });
          },
        );
        stream.end(buffer);
      });
    } catch (error) {
      this.logger.error(
        `Cloudinary upload failed: ${(error as Error).message}`,
      );
      throw new InternalServerErrorException('Image upload failed');
    }
  }

  async uploadPrivateDocument(
    buffer: Buffer,
  ): Promise<UploadedDocument> {
    try {
      return await new Promise<UploadedDocument>((resolve, reject) => {
        const stream = this.client.uploader.upload_stream(
          {
            folder: VERIFICATIONS_FOLDER,
            resource_type: 'auto',
            type: 'authenticated',
          },
          (error, result) => {
            if (error || !result) {
              reject(error ?? new Error('Cloudinary upload failed'));
              return;
            }
            resolve({
              publicId: result.public_id,
              resourceType: result.resource_type ?? 'auto',
              format: result.format ?? '',
            });
          },
        );
        stream.end(buffer);
      });
    } catch (error) {
      this.logger.error(
        `Cloudinary document upload failed: ${(error as Error).message}`,
      );
      throw new InternalServerErrorException('Document upload failed');
    }
  }

  getSignedDocumentUrl(
    publicId: string,
    resourceType = 'auto',
    format = '',
  ): string {
    const expiresAt =
      Math.floor(Date.now() / 1000) + SIGNED_DOCUMENT_URL_TTL_SECONDS;
    return this.client.utils.private_download_url(publicId, format, {
      resource_type: resourceType as 'image' | 'video' | 'raw' | 'auto',
      type: 'authenticated',
      expires_at: expiresAt,
    });
  }

  async deleteImage(
    publicId: string,
    resourceType = 'image',
  ): Promise<DeleteImageResult> {
    try {
      const destroy = (type?: 'authenticated') =>
        new Promise<DeleteImageResult>((resolve, reject) => {
          void this.client.uploader.destroy(
            publicId,
            {
              resource_type: resourceType,
              ...(type ? { type } : {}),
            },
            (error, result) => {
              if (error) {
                reject(error);
                return;
              }
              resolve({ deleted: result?.result === 'ok' });
            },
          );
        });
      // Authenticated assets are invisible to a destroy call without
      // type='authenticated' (returns 'not found'), so retry once.
      let result = await destroy();
      if (!result.deleted) {
        const retry = await destroy('authenticated');
        result = { deleted: result.deleted || retry.deleted };
      }
      return result;
    } catch (error) {
      this.logger.error(
        `Cloudinary delete failed for ${publicId}: ${(error as Error).message}`,
      );
      throw new InternalServerErrorException('Image deletion failed');
    }
  }
}
