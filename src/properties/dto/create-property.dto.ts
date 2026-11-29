import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import {
  HOUSING_TYPES,
  NEIGHBORHOODS,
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

  @ApiPropertyOptional({ example: 'XOF', default: 'XOF' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  currency?: string;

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
    example: ['https://res.cloudinary.com/.../photo1.jpg'],
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  images?: string[];
}
