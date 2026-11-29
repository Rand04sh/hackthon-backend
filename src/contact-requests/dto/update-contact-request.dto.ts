import { PartialType } from '@nestjs/swagger';
import { CreateContactRequestDto } from './create-contact-request.dto.js';

export class UpdateContactRequestDto extends PartialType(CreateContactRequestDto) {}
