import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';

export class ReviewTargetQueryDto extends PaginationQueryDto {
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
  @IsString()
  targetId?: string;
}
