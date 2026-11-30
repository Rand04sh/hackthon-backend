import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateReportDto {
  @ApiProperty({ example: '64b64c5f2f1a2b3c4d5e6f72' })
  @IsMongoId()
  propertyId: string;

  @ApiProperty({
    example: 'Images do not match the real property',
    minLength: 5,
    maxLength: 1000,
    description:
      'Free-text reason from the frontend, or a legacy reason code ' +
      '(FAKE_LISTING, MISLEADING_IMAGES, INCORRECT_INFORMATION, ' +
      'DUPLICATE_LISTING, ALREADY_RENTED, OTHER)',
  })
  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  reason: string;

  @ApiPropertyOptional({
    example: 'Additional details',
    maxLength: 1000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  details?: string;
}
