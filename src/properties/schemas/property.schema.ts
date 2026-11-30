import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { User } from '../../users/schemas/user.schema.js';

export type PropertyDocument = HydratedDocument<Property>;

export const NEIGHBORHOODS = ['الزقزقانية', 'الدعتور'] as const;
export type Neighborhood = (typeof NEIGHBORHOODS)[number];

export const HOUSING_TYPES = ['student', 'family'] as const;
export type HousingType = (typeof HOUSING_TYPES)[number];

export const PROPERTY_STATUSES = [
  'active',
  'hidden',
  'rented',
  'pending',
  'rejected',
  'unavailable',
] as const;
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number];

export const PROPERTY_CURRENCIES = ['SYP', 'USD'] as const;
export type PropertyCurrency = (typeof PROPERTY_CURRENCIES)[number];

export const LISTING_TYPES = ['rent', 'sale'] as const;
export type ListingType = (typeof LISTING_TYPES)[number];

export const PRICE_PERIODS = ['monthly', 'yearly', 'total'] as const;
export type PricePeriod = (typeof PRICE_PERIODS)[number];

export const PROPERTY_CITY = 'اللاذقية';

export const FEATURE_KEYS = [
  'solarPower',
  'waterWell',
  'furnished',
  'elevator',
  'nearUniversity',
  'nearTransportation',
  'transportProvided',
  'internet',
] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

// Approximate Latakia metro bounding box used ONLY as a plausibility check
// on submitted coordinates. It does NOT represent exact neighborhood
// boundaries — no reliable machine-readable boundaries exist for
// الدعتور / الزقزقانية, so per-neighborhood geofencing is not claimed.
export const LATAKIA_BBOX = {
  minLat: 35.45,
  maxLat: 35.65,
  minLng: 35.65,
  maxLng: 35.95,
} as const;

export const VERIFICATION_STATUSES = [
  'unsubmitted',
  'pending',
  'approved',
  'rejected',
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export interface VerificationDocument {
  publicId: string;
  resourceType: string;
  format?: string;
  fileName?: string;
  mimeType?: string;
  uploadedAt: Date;
}

export interface PropertyImage {
  url: string;
  publicId: string;
}

export interface PropertyLocation {
  lat: number;
  lng: number;
}

export interface PropertyFeatures {
  solarPower: boolean;
  waterWell: boolean;
  furnished: boolean;
  elevator: boolean;
  nearUniversity: boolean;
  nearTransportation: boolean;
  transportProvided: boolean;
  internet: boolean;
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

  // Always 'اللاذقية' — set server-side, never trusted from the client.
  @Prop({ type: String, default: 'اللاذقية' })
  city: string;

  @Prop({ type: String, enum: LISTING_TYPES })
  listingType?: ListingType;

  @Prop()
  address?: string;

  @Prop({
    type: {
      lat: { type: Number, required: true },
      lng: { type: Number, required: true },
    },
    _id: false,
  })
  location?: PropertyLocation;

  @Prop({ type: Date })
  availableFrom?: Date;

  @Prop({ type: String, enum: PRICE_PERIODS })
  pricePeriod?: PricePeriod;

  @Prop({ type: Number })
  floor?: number;

  @Prop()
  ownerPhone?: string;

  @Prop({
    type: {
      solarPower: { type: Boolean, default: false },
      waterWell: { type: Boolean, default: false },
      furnished: { type: Boolean, default: false },
      elevator: { type: Boolean, default: false },
      nearUniversity: { type: Boolean, default: false },
      nearTransportation: { type: Boolean, default: false },
      transportProvided: { type: Boolean, default: false },
      internet: { type: Boolean, default: false },
    },
    default: {},
  })
  features?: PropertyFeatures;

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

  // Advertiser-declared amenities — not verified measurements.
  @Prop({ type: Boolean, default: false })
  hasSolarPower: boolean;

  @Prop({ type: Boolean, default: false })
  nearUniversity: boolean;

  @Prop({ type: Boolean, default: false })
  nearTransportation: boolean;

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

  @Prop({
    type: String,
    enum: VERIFICATION_STATUSES,
    default: 'unsubmitted',
  })
  verificationStatus: VerificationStatus;

  @Prop({
    type: [
      {
        publicId: { type: String, required: true },
        resourceType: { type: String, required: true },
        format: { type: String },
        fileName: { type: String },
        mimeType: { type: String },
        uploadedAt: { type: Date, default: Date.now },
      },
    ],
    default: [],
  })
  verificationDocuments: VerificationDocument[];

  @Prop({ type: Date })
  verificationSubmittedAt?: Date;

  @Prop({ type: String })
  verificationRejectionReason?: string;

  @Prop({ type: Types.ObjectId, ref: User.name })
  verificationReviewedBy?: Types.ObjectId;

  @Prop({ type: Date })
  verificationReviewedAt?: Date;

  @Prop({ type: Boolean, default: false })
  hiddenByVerificationRejection: boolean;

  @Prop({ type: Boolean, default: false })
  hiddenByReport: boolean;

  // Fencing mirror for in-flight report reviews, keyed by report id.
  // Internal only: excluded from query results and never written via save().
  @Prop({ type: MongooseSchema.Types.Mixed, select: false })
  reportClaims?: Record<string, { token: Types.ObjectId; until: Date }>;

  @Prop()
  deletedAt?: Date;
}

export const PropertySchema = SchemaFactory.createForClass(Property);
