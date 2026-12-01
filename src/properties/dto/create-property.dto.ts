import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { toStrictBoolean } from '../../common/transforms/to-strict-boolean.js';
import {
  HOUSING_TYPES,
  LISTING_TYPES,
  NEIGHBORHOODS,
  PRICE_PERIODS,
  PROPERTY_CITY,
  PROPERTY_CURRENCIES,
  type PricePeriod,
  type PropertyCurrency,
} from '../schemas/property.schema.js';

export class CreatePropertyDto {
  @ApiProperty({ example: 'Furnished student housing' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @ApiPropertyOptional({ example: 'Spacious room with private bathroom' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiProperty({ enum: HOUSING_TYPES, example: 'student' })
  @IsIn(HOUSING_TYPES)
  propertyType: (typeof HOUSING_TYPES)[number];

  @ApiProperty({ enum: LISTING_TYPES, example: 'rent' })
  @IsIn(LISTING_TYPES)
  listingType: (typeof LISTING_TYPES)[number];

  @ApiProperty({ enum: NEIGHBORHOODS, example: 'الزقزقانية' })
  @IsIn(NEIGHBORHOODS)
  neighborhood: (typeof NEIGHBORHOODS)[number];

  @ApiPropertyOptional({
    example: 'اللاذقية',
    description: 'Only اللاذقية is supported; forced server-side regardless',
  })
  @IsOptional()
  @IsString()
  @IsIn([PROPERTY_CITY])
  city?: string;

  @ApiPropertyOptional({ example: 'Corniche Street, near the seafront' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @ApiPropertyOptional({
    example: 35.531,
    description:
      'Latitude picked on the map. Must be submitted together with ' +
      'longitude and fall inside the approximate Latakia area bounding box.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({ example: 35.79 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiPropertyOptional({ example: '2026-01-15' })
  @IsOptional()
  @IsDateString()
  availableFrom?: string;

  @ApiProperty({ example: 75000 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price: number;

  @ApiPropertyOptional({
    example: 'SYP',
    default: 'SYP',
    enum: PROPERTY_CURRENCIES,
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsIn(PROPERTY_CURRENCIES)
  @MaxLength(10)
  currency?: PropertyCurrency;

  @ApiPropertyOptional({ enum: PRICE_PERIODS, example: 'monthly' })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsIn(PRICE_PERIODS)
  @MaxLength(20)
  pricePeriod?: PricePeriod;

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

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(-10)
  @Max(300)
  floor?: number;

  @ApiPropertyOptional({ example: '0999123456' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  ownerPhone?: string;

  // Feature flags (advertiser-declared). `nearUniversity` and
  // `nearTransportation` double as the legacy amenity fields.
  @ApiPropertyOptional({ example: true })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(toStrictBoolean)
  @IsBoolean()
  solarPower?: boolean;

  @ApiPropertyOptional({ example: true })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(toStrictBoolean)
  @IsBoolean()
  furnished?: boolean;

  @ApiPropertyOptional({ example: false })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(toStrictBoolean)
  @IsBoolean()
  elevator?: boolean;

  @ApiPropertyOptional({ example: true })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(toStrictBoolean)
  @IsBoolean()
  nearUniversity?: boolean;

  @ApiPropertyOptional({ example: false })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(toStrictBoolean)
  @IsBoolean()
  nearTransportation?: boolean;

  @ApiPropertyOptional({ example: true })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(toStrictBoolean)
  @IsBoolean()
  transportProvided?: boolean;

  @ApiPropertyOptional({ example: false })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(toStrictBoolean)
  @IsBoolean()
  internet?: boolean;

  // Legacy alias for features.solarPower.
  @ApiPropertyOptional({ example: true })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(toStrictBoolean)
  @IsBoolean()
  hasSolarPower?: boolean;
}
