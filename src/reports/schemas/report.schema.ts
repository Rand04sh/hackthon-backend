import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { Property } from '../../properties/schemas/property.schema.js';
import { User } from '../../users/schemas/user.schema.js';

export type ReportDocument = HydratedDocument<Report>;

export const REPORT_STATUSES = ['PENDING', 'RESOLVED', 'DISMISSED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

@Schema({ timestamps: true })
export class Report {
  @Prop({ type: Types.ObjectId, ref: User.name, required: true, index: true })
  reporter: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: Property.name, required: true, index: true })
  property: Types.ObjectId;

  @Prop({ required: true, maxlength: 1000 })
  reason: string;

  @Prop({ type: String, enum: REPORT_STATUSES, default: 'PENDING' })
  status: ReportStatus;

  @Prop({ type: Types.ObjectId, ref: User.name })
  resolvedBy?: Types.ObjectId;

  @Prop()
  resolvedAt?: Date;

  @Prop()
  dedupeKey?: string;
}

export const ReportSchema = SchemaFactory.createForClass(Report);

ReportSchema.index({ reporter: 1, property: 1 });
ReportSchema.index(
  { dedupeKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupeKey: { $type: 'string' } },
  },
);
