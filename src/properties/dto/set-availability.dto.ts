import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

export class SetAvailabilityDto {
  @ApiProperty({
    enum: ['active', 'unavailable'],
    example: 'unavailable',
    description:
      "'unavailable' pauses the listing; 'active' resubmits it as pending review",
  })
  @IsIn(['active', 'unavailable'])
  status: 'active' | 'unavailable';
}
