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

const PROPERTIES_FOLDER = 'shafaf/properties';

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

  async deleteImage(publicId: string): Promise<DeleteImageResult> {
    try {
      return await new Promise<DeleteImageResult>((resolve, reject) => {
        void this.client.uploader.destroy(publicId, (error, result) => {
          if (error) {
            reject(error);
            return;
          }
          resolve({ deleted: result?.result === 'ok' });
        });
      });
    } catch (error) {
      this.logger.error(
        `Cloudinary delete failed for ${publicId}: ${(error as Error).message}`,
      );
      throw new InternalServerErrorException('Image deletion failed');
    }
  }
}
