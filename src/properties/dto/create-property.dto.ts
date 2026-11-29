import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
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

export class CreatePropertyDto {
  @ApiProperty({ example: 'سكن طلابي مفروش' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @ApiPropertyOptional({ example: 'غرفة واسعة مع حمام خاص' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiProperty({ enum: HOUSING_TYPES, example: 'student' })
  @IsIn(HOUSING_TYPES)
  propertyType: (typeof HOUSING_TYPES)[number];

  @ApiProperty({ enum: NEIGHBORHOODS, example: 'الزقزقانية' })
  @IsIn(NEIGHBORHOODS)
  neighborhood: (typeof NEIGHBORHOODS)[number];

  @ApiProperty({ example: 75000 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price: number;

  @ApiPropertyOptional({ example: 'SYP', default: 'SYP', enum: PROPERTY_CURRENCIES })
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
}
