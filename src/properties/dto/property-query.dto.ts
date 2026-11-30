import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  Min,
  ValidateIf,
} from 'class-validator';
import { toStrictBoolean } from '../../common/transforms/to-strict-boolean.js';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import {
  HOUSING_TYPES,
  NEIGHBORHOODS,
} from '../schemas/property.schema.js';

export class PropertyQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: HOUSING_TYPES, example: 'student' })
  @IsOptional()
  @IsIn(HOUSING_TYPES)
  propertyType?: (typeof HOUSING_TYPES)[number];

  @ApiPropertyOptional({ enum: NEIGHBORHOODS, example: 'الزقزقانية' })
  @IsOptional()
  @IsIn(NEIGHBORHOODS)
  neighborhood?: (typeof NEIGHBORHOODS)[number];

  @ApiPropertyOptional({ example: 5000000 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minPrice?: number;

  @ApiPropertyOptional({ example: 50000000 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxPrice?: number;

  @ApiPropertyOptional({
    example: true,
    description: 'Filter by advertiser-declared solar power availability',
  })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(toStrictBoolean)
  @IsBoolean()
  hasSolarPower?: boolean;

  @ApiPropertyOptional({
    example: true,
    description: 'Filter by advertiser-declared proximity to a university',
  })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(toStrictBoolean)
  @IsBoolean()
  nearUniversity?: boolean;

  @ApiPropertyOptional({
    example: true,
    description:
      'Filter by advertiser-declared proximity to public transport',
  })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(toStrictBoolean)
  @IsBoolean()
  nearTransportation?: boolean;
}
