import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateSavedSearchDto {
  @ApiProperty({ example: 'Furnished apartments near the university' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name: string;

  @ApiPropertyOptional({ example: 'apartment' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  query?: string;

  @ApiPropertyOptional({ enum: ['rent', 'sale', 'all'], example: 'rent' })
  @IsOptional()
  @IsString()
  @IsIn(['rent', 'sale', 'all'])
  listingType?: string;

  @ApiPropertyOptional({
    enum: ['student', 'family', 'all'],
    example: 'student',
  })
  @IsOptional()
  @IsString()
  @IsIn(['student', 'family', 'all'])
  propertyType?: string;

  @ApiPropertyOptional({
    example: { minPrice: 50000, neighborhood: 'الدعتور' },
    description: 'Frontend PropertyFilters object, stored opaquely',
  })
  @IsOptional()
  @IsObject()
  filters?: Record<string, unknown>;
}
