import { Injectable } from '@nestjs/common';
import { CreateContactRequestDto } from './dto/create-contact-request.dto.js';
import { UpdateContactRequestDto } from './dto/update-contact-request.dto.js';

@Injectable()
export class ContactRequestsService {
  create(createContactRequestDto: CreateContactRequestDto) {
    return 'This action adds a new contactRequest';
  }

  findAll() {
    return `This action returns all contactRequests`;
  }

  findOne(id: number) {
    return `This action returns a #${id} contactRequest`;
  }

  update(id: number, updateContactRequestDto: UpdateContactRequestDto) {
    return `This action updates a #${id} contactRequest`;
  }

  remove(id: number) {
    return `This action removes a #${id} contactRequest`;
  }
}
