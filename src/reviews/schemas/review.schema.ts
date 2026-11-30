import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { ContactRequest } from '../../contact-requests/schemas/contact-request.schema.js';
import { Property } from '../../properties/schemas/property.schema.js';
import { User } from '../../users/schemas/user.schema.js';

export type ReviewDocument = HydratedDocument<Review>;

export const REVIEW_TARGET_TYPES = ['property', 'owner'] as const;
export type ReviewTargetType = (typeof REVIEW_TARGET_TYPES)[number];

@Schema({ timestamps: true })
export class Review {
  @Prop({ type: Types.ObjectId, ref: User.name, required: true, index: true })
  user: Types.ObjectId;

  // For property reviews this is the property id; for owner reviews it is
  // the reviewed user's id (kept as ObjectId so the legacy
  // {user, property} unique index still enforces one review per author
  // per target without a schema migration).
  @Prop({ type: Types.ObjectId, ref: Property.name, required: true, index: true })
  property: Types.ObjectId;

  @Prop({ type: String, enum: REVIEW_TARGET_TYPES, default: 'property' })
  targetType: ReviewTargetType;

  // String form of the review target: a property id or a user id.
  @Prop({ type: String })
  targetId?: string;

  // Legacy reviews are tied to a confirmed contact request. Direct reviews
  // (the frontend flow) carry a random placeholder ObjectId so the legacy
  // unique index on this field is never violated.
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

// One review per author per (targetType, targetId) — the frontend's
// direct-review upsert rule. Partial so legacy docs without targetId do
// not collide.
ReviewSchema.index(
  { user: 1, targetType: 1, targetId: 1 },
  {
    name: 'unique_review_per_author_target',
    unique: true,
    partialFilterExpression: { targetId: { $exists: true } },
  },
);
