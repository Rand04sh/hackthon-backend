
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';

export class CreateUserDto {
  @ApiProperty({ example: 'Awa Diallo' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({ example: 'awa@example.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'password123', minLength: 8 })
  @IsString()
  @MinLength(8)
  password: string;

  @ApiPropertyOptional({ enum: ['seeker', 'owner'], default: 'seeker' })
  @IsOptional()
  @IsString()
  @IsIn(['seeker', 'owner'])
  role?: 'seeker' | 'owner';
}
