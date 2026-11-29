import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { User } from '../../users/schemas/user.schema.js';

export type PropertyDocument = HydratedDocument<Property>;

export const NEIGHBORHOODS = ['الزقزقانية', 'الدعتور'] as const;
export type Neighborhood = (typeof NEIGHBORHOODS)[number];

export const HOUSING_TYPES = ['student', 'family'] as const;
export type HousingType = (typeof HOUSING_TYPES)[number];

export const PROPERTY_STATUSES = ['active', 'hidden', 'rented'] as const;
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number];

export const PROPERTY_CURRENCIES = ['SYP'] as const;
export type PropertyCurrency = (typeof PROPERTY_CURRENCIES)[number];

export interface PropertyImage {
  url: string;
  publicId: string;
}

@Schema({ timestamps: true })
export class Property {
  @Prop({ required: true })
  title: string;

  @Prop()
  description?: string;

  @Prop({ type: String, required: true, enum: HOUSING_TYPES })
  propertyType: HousingType;

  @Prop({ type: String, required: true, enum: NEIGHBORHOODS })
  neighborhood: Neighborhood;

  @Prop({ required: true, min: 0 })
  price: number;

  @Prop({ type: String, default: 'SYP', enum: PROPERTY_CURRENCIES })
  currency: PropertyCurrency;

  @Prop({ min: 0 })
  bedrooms?: number;

  @Prop({ min: 0 })
  bathrooms?: number;

  @Prop({ min: 0 })
  area?: number;

  @Prop({
    type: [
      {
        url: { type: String, required: true },
        publicId: { type: String, required: true },
      },
    ],
    default: [],
  })
  images: PropertyImage[];

  @Prop({ type: Types.ObjectId, ref: User.name, required: true, index: true })
  owner: Types.ObjectId;

  @Prop({ type: String, enum: PROPERTY_STATUSES, default: 'active' })
  status: PropertyStatus;

  @Prop({ default: Date.now })
  lastConfirmedAt: Date;

  @Prop()
  deletedAt?: Date;
}

export const PropertySchema = SchemaFactory.createForClass(Property);
