import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';
import {
  REPORT_REASONS,
  type ReportReason,
} from '../schemas/report.schema.js';

export class CreateReportDto {
  @ApiProperty({ example: '64b64c5f2f1a2b3c4d5e6f72' })
  @IsMongoId()
  propertyId: string;

  @ApiProperty({ enum: REPORT_REASONS, example: 'FAKE_LISTING' })
  @IsIn(REPORT_REASONS)
  reason: ReportReason;

  @ApiPropertyOptional({
    example: 'الصور لا تشبه العقار الحقيقي',
    maxLength: 1000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  details?: string;
}
