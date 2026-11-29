import { Controller, Get, Post, Body, Patch, Param, Delete } from '@nestjs/common';
import { ContactRequestsService } from './contact-requests.service.js';
import { CreateContactRequestDto } from './dto/create-contact-request.dto.js';
import { UpdateContactRequestDto } from './dto/update-contact-request.dto.js';

@Controller('contact-requests')
export class ContactRequestsController {
  constructor(private readonly contactRequestsService: ContactRequestsService) {}

  @Post()
  create(@Body() createContactRequestDto: CreateContactRequestDto) {
    return this.contactRequestsService.create(createContactRequestDto);
  }

  @Get()
  findAll() {
    return this.contactRequestsService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.contactRequestsService.findOne(+id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateContactRequestDto: UpdateContactRequestDto) {
    return this.contactRequestsService.update(+id, updateContactRequestDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.contactRequestsService.remove(+id);
  }
}
