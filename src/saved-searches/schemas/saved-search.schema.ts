import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { User } from '../../users/schemas/user.schema.js';

export type SavedSearchDocument = HydratedDocument<SavedSearch>;

@Schema({ timestamps: true })
export class SavedSearch {
  @Prop({ type: Types.ObjectId, ref: User.name, required: true, index: true })
  user: Types.ObjectId;

  @Prop({ required: true, maxlength: 120 })
  name: string;

  @Prop({ maxlength: 200 })
  query?: string;

  @Prop({ enum: ['rent', 'sale', 'all'] })
  listingType?: string;

  @Prop({ enum: ['student', 'family', 'all'] })
  propertyType?: string;

  // Opaque filter object mirroring the frontend PropertyFilters shape.
  @Prop({ type: MongooseSchema.Types.Mixed })
  filters?: Record<string, unknown>;
}

export const SavedSearchSchema = SchemaFactory.createForClass(SavedSearch);
