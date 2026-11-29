import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { Property } from '../../properties/schemas/property.schema.js';
import { User } from '../../users/schemas/user.schema.js';

export type ContactRequestDocument = HydratedDocument<ContactRequest>;

export const CONTACT_METHODS = ['PHONE', 'WHATSAPP', 'IN_PERSON'] as const;
export type ContactMethod = (typeof CONTACT_METHODS)[number];

export const CONTACT_STATUSES = [
  'INITIATED',
  'CONTACTED',
  'CONFIRMED',
  'CANCELLED',
] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

@Schema({ timestamps: true })
export class ContactRequest {
  @Prop({ type: Types.ObjectId, ref: User.name, required: true, index: true })
  user: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: Property.name, required: true, index: true })
  property: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: User.name, required: true, index: true })
  owner: Types.ObjectId;

  @Prop({ type: String, required: true, enum: CONTACT_METHODS })
  method: ContactMethod;

  @Prop({ type: String, enum: CONTACT_STATUSES, default: 'INITIATED' })
  status: ContactStatus;

  @Prop()
  contactedAt?: Date;

  @Prop()
  confirmedAt?: Date;

  @Prop()
  dedupeKey?: string;
}

export const ContactRequestSchema = SchemaFactory.createForClass(ContactRequest);

ContactRequestSchema.index({ user: 1, property: 1 });
ContactRequestSchema.index(
  { dedupeKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupeKey: { $type: 'string' } },
  },
);
