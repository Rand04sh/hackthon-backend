import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AssetCleanupService } from './asset-cleanup.service.js';
import {
  AssetCleanup,
  AssetCleanupSchema,
} from './schemas/asset-cleanup.schema.js';
import { CloudinaryService } from './cloudinary.service.js';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AssetCleanup.name, schema: AssetCleanupSchema },
    ]),
  ],
  providers: [CloudinaryService, AssetCleanupService],
  exports: [CloudinaryService, AssetCleanupService],
})
export class CloudinaryModule {}
