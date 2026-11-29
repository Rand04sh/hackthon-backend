import { Module } from '@nestjs/common';
import { ContactRequestsService } from './contact-requests.service.js';
import { ContactRequestsController } from './contact-requests.controller.js';

@Module({
  controllers: [ContactRequestsController],
  providers: [ContactRequestsService],
})
export class ContactRequestsModule {}
