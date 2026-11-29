import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  HOUSING_TYPES,
  NEIGHBORHOODS,
  PROPERTY_CURRENCIES,
  type PropertyCurrency,
} from '../schemas/property.schema.js';

export class UpdatePropertyDto {
  @ApiPropertyOptional({ example: 'سكن طلابي مفروش' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ enum: HOUSING_TYPES })
  @IsOptional()
  @IsIn(HOUSING_TYPES)
  propertyType?: (typeof HOUSING_TYPES)[number];

  @ApiPropertyOptional({ enum: NEIGHBORHOODS })
  @IsOptional()
  @IsIn(NEIGHBORHOODS)
  neighborhood?: (typeof NEIGHBORHOODS)[number];

  @ApiPropertyOptional({ example: 75000 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price?: number;

  @ApiPropertyOptional({ example: 'SYP', enum: PROPERTY_CURRENCIES })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsIn(PROPERTY_CURRENCIES)
  @MaxLength(10)
  currency?: PropertyCurrency;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  bedrooms?: number;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  bathrooms?: number;

  @ApiPropertyOptional({ example: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  area?: number;

  @ApiPropertyOptional({
    example: true,
    description:
      'Set to true to remove all images. Ignored when new image files are uploaded.',
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  clearImages?: boolean;
}
