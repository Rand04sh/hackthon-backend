import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { toStrictBoolean } from '../../common/transforms/to-strict-boolean.js';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import {
  FEATURE_KEYS,
  HOUSING_TYPES,
  LISTING_TYPES,
  NEIGHBORHOODS,
} from '../schemas/property.schema.js';

const FRONTEND_SORTS = [
  'newest',
  'price-asc',
  'price-desc',
  'area-desc',
] as const;

const toStringArray = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  const items = Array.isArray(value) ? value : [value];
  return items.flatMap((item) =>
    String(item)
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean),
  );
};

export class PropertyQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'cheap' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: HOUSING_TYPES, example: 'student' })
  @IsOptional()
  @IsIn(HOUSING_TYPES)
  propertyType?: (typeof HOUSING_TYPES)[number];

  @ApiPropertyOptional({ enum: LISTING_TYPES, example: 'rent' })
  @IsOptional()
  @IsIn(LISTING_TYPES)
  listingType?: (typeof LISTING_TYPES)[number];

  @ApiPropertyOptional({ enum: NEIGHBORHOODS, example: 'الزقزقانية' })
  @IsOptional()
  @IsIn(NEIGHBORHOODS)
  neighborhood?: (typeof NEIGHBORHOODS)[number];

  @ApiPropertyOptional({
    example: 30,
    description: 'Minimum area in m²',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minArea?: number;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minBedrooms?: number;

  @ApiPropertyOptional({
    enum: FRONTEND_SORTS,
    example: 'price-asc',
    description:
      'Frontend sort presets. Overrides sortBy/sortOrder when provided.',
  })
  @IsOptional()
  @IsString()
  @IsIn(FRONTEND_SORTS)
  sort?: (typeof FRONTEND_SORTS)[number];

  @ApiPropertyOptional({
    example: 'solarPower,furnished',
    description:
      'Feature keys to require (repeatable or comma-separated). ' +
      `Valid keys: ${FEATURE_KEYS.join(', ')}`,
  })
  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @ArrayMaxSize(FEATURE_KEYS.length)
  @IsIn(FEATURE_KEYS, { each: true })
  features?: (typeof FEATURE_KEYS)[number][];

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
