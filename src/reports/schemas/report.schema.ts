import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { Property } from '../../properties/schemas/property.schema.js';
import { User } from '../../users/schemas/user.schema.js';

export type ReportDocument = HydratedDocument<Report>;

export const REPORT_REASONS = [
  'FAKE_LISTING',
  'MISLEADING_IMAGES',
  'INCORRECT_INFORMATION',
  'DUPLICATE_LISTING',
  'ALREADY_RENTED',
  'OTHER',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATUSES = ['PENDING', 'ACCEPTED', 'REJECTED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_ACTIONS = ['HIDE', 'DELETE', 'NONE'] as const;
export type ReportAction = (typeof REPORT_ACTIONS)[number];

@Schema({ timestamps: true })
export class Report {
  @Prop({ type: Types.ObjectId, ref: User.name, required: true, index: true })
  reporter: Types.ObjectId;

  @Prop({
    type: Types.ObjectId,
    ref: Property.name,
    required: true,
    index: true,
  })
  property: Types.ObjectId;

  @Prop({ type: String, required: true, enum: REPORT_REASONS })
  reason: ReportReason;

  @Prop({ maxlength: 1000 })
  details?: string;

  @Prop({ type: String, enum: REPORT_STATUSES, default: 'PENDING' })
  status: ReportStatus;

  @Prop({ type: String, enum: REPORT_ACTIONS })
  action?: ReportAction;

  @Prop({ maxlength: 1000 })
  reviewNote?: string;

  @Prop({ type: Types.ObjectId, ref: User.name })
  reviewedBy?: Types.ObjectId;

  @Prop()
  reviewedAt?: Date;

  @Prop({ type: Types.ObjectId, ref: User.name })
  processingBy?: Types.ObjectId;

  @Prop({ type: Types.ObjectId })
  processingToken?: Types.ObjectId;

  @Prop()
  processingUntil?: Date;

  @Prop({ type: String, enum: REPORT_ACTIONS })
  processingAction?: ReportAction;

  @Prop({ maxlength: 1000 })
  processingNote?: string;
}

export const ReportSchema = SchemaFactory.createForClass(Report);

ReportSchema.index({ reporter: 1, property: 1 });
ReportSchema.index(
  { reporter: 1, property: 1 },
  {
    name: 'unique_pending_report_per_property',
    unique: true,
    partialFilterExpression: { status: 'PENDING' },
  },
);
