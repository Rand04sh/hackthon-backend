
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsOptional,
  IsString,
  IsByteLength,
  MinLength,
  IsNotEmpty,
} from 'class-validator';

export class UpdateUserDto {
  @ApiPropertyOptional({ example: 'Awa Diallo' })
 @IsOptional()
@IsString()
@IsNotEmpty()
name?: string;

  @ApiPropertyOptional({ example: 'awa@example.com' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: 'newpassword123', minLength: 8 })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @IsByteLength(1, 72)
  password?: string;

  @ApiPropertyOptional({
    example: 'currentpassword123',
    description: 'Required when changing password',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  currentPassword?: string;
}
