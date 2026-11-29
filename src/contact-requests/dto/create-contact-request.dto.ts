import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsMongoId } from 'class-validator';
import {
  CONTACT_METHODS,
  type ContactMethod,
} from '../schemas/contact-request.schema.js';

export class CreateContactRequestDto {
  @ApiProperty({ example: '64b64c5f2f1a2b3c4d5e6f70' })
  @IsMongoId()
  propertyId: string;

  @ApiProperty({ enum: CONTACT_METHODS, example: 'WHATSAPP' })
  @IsIn(CONTACT_METHODS)
  method: ContactMethod;
}
