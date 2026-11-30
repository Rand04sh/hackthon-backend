import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateReviewDto {
  // Legacy flow: review tied to a confirmed contact request.
  @ApiPropertyOptional({ example: '64b64c5f2f1a2b3c4d5e6f73' })
  @IsOptional()
  @IsMongoId()
  contactRequestId?: string;

  // Direct flow (frontend): review a property or an owner directly.
  @ApiPropertyOptional({ enum: ['property', 'owner'], example: 'property' })
  @IsOptional()
  @IsString()
  @IsIn(['property', 'owner'])
  targetType?: 'property' | 'owner';

  @ApiPropertyOptional({
    example: '64b64c5f2f1a2b3c4d5e6f72',
    description: 'Property id (targetType=property) or user id (targetType=owner)',
  })
  @IsOptional()
  @IsMongoId()
  targetId?: string;

  @ApiProperty({ example: 5, minimum: 1, maximum: 5 })
  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;

  @ApiPropertyOptional({ example: 'Very clean and close to campus', maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;
}
