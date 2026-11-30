import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import {
  REPORT_ACTIONS,
  type ReportAction,
} from '../schemas/report.schema.js';

export class AcceptReportDto {
  @ApiProperty({
    enum: REPORT_ACTIONS,
    example: 'HIDE',
    description: 'Action applied to the reported property',
  })
  @IsIn(REPORT_ACTIONS)
  action: ReportAction;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
