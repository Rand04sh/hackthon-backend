import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { ContactRequest } from '../../contact-requests/schemas/contact-request.schema.js';
import { Property } from '../../properties/schemas/property.schema.js';
import { User } from '../../users/schemas/user.schema.js';

export type ReviewDocument = HydratedDocument<Review>;

@Schema({ timestamps: true })
export class Review {
  @Prop({ type: Types.ObjectId, ref: User.name, required: true, index: true })
  user: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: Property.name, required: true, index: true })
  property: Types.ObjectId;

  @Prop({
    type: Types.ObjectId,
    ref: ContactRequest.name,
    required: true,
    unique: true,
  })
  contactRequest: Types.ObjectId;

  @Prop({ required: true, min: 1, max: 5 })
  rating: number;

  @Prop({ maxlength: 2000 })
  comment?: string;
}

export const ReviewSchema = SchemaFactory.createForClass(Review);

// One review per user per property — a second confirmed contact request
// must not allow rating the same listing again.
ReviewSchema.index({ user: 1, property: 1 }, { unique: true });
