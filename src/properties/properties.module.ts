import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CloudinaryModule } from '../cloudinary/cloudinary.module.js';
import { UsersModule } from '../users/users.module.js';
import { Property, PropertySchema } from './schemas/property.schema.js';
import { ListingVerificationService } from './listing-verification.service.js';
import { OwnershipVerificationService } from './ownership-verification.service.js';
import { PropertiesController } from './properties.controller.js';
import { PropertiesService } from './properties.service.js';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Property.name, schema: PropertySchema }]),
    UsersModule,
    CloudinaryModule,
  ],
  controllers: [PropertiesController],
  providers: [
    PropertiesService,
    ListingVerificationService,
    OwnershipVerificationService,
  ],
  exports: [PropertiesService],
})
export class PropertiesModule {}
