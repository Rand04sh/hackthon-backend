import { ApiProperty } from '@nestjs/swagger';
import { IsMongoId, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CreateReportDto {
  @ApiProperty({ example: '64b64c5f2f1a2b3c4d5e6f70' })
  @IsMongoId()
  propertyId: string;

  @ApiProperty({ example: 'This listing asks for payment before viewing' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;
}
