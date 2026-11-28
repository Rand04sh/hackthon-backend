
import { ApiProperty } from '@nestjs/swagger';
import {
  IsEmail,
  IsString,
  IsByteLength,
  MinLength,
} from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'awa@example.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'password123', minLength: 8 })
  @IsString()
  @MinLength(8)
  @IsByteLength(1, 72)
  password: string;
}
