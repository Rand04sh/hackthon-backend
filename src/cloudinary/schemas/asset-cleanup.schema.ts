import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type AssetCleanupDocument = HydratedDocument<AssetCleanup>;

export const ASSET_CLEANUP_STATUSES = [
  'pending',
  'completed',
  'dead-letter',
] as const;
export type AssetCleanupStatus = (typeof ASSET_CLEANUP_STATUSES)[number];

@Schema({ timestamps: true })
export class AssetCleanup {
  @Prop({ required: true })
  publicId: string;

  @Prop({ required: true })
  resourceType: string;

  @Prop({
    type: String,
    enum: ASSET_CLEANUP_STATUSES,
    default: 'pending',
  })
  status: AssetCleanupStatus;

  @Prop({ default: 0 })
  attempts: number;

  @Prop({ type: Date })
  lastAttemptAt?: Date;

  @Prop({ type: String })
  lastError?: string;

  @Prop({ type: Date })
  deadLetterAt?: Date;
}

export const AssetCleanupSchema =
  SchemaFactory.createForClass(AssetCleanup);

AssetCleanupSchema.index(
  { publicId: 1, resourceType: 1 },
  { unique: true },
);
