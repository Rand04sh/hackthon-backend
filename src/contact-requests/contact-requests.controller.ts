import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { ContactRequestsService } from './contact-requests.service.js';
import { CreateContactRequestDto } from './dto/create-contact-request.dto.js';

@ApiTags('contact-requests')
@ApiBearerAuth('access-token')
@Controller('contact-requests')
@UseGuards(JwtAuthGuard)
export class ContactRequestsController {
  constructor(
    private readonly contactRequestsService: ContactRequestsService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Request contact about a property' })
  create(
    @Body() createContactRequestDto: CreateContactRequestDto,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.contactRequestsService.create(
      createContactRequestDto,
      request.user.id,
    );
  }

  @Get('my')
  @ApiOperation({ summary: 'List my contact requests' })
  findMy(
    @Query() query: PaginationQueryDto,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.contactRequestsService.findMy(request.user, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a contact request (requester, owner or admin)' })
  findOne(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.contactRequestsService.findOne(id, request.user);
  }

  @Patch(':id/contacted')
  @ApiOperation({ summary: 'Mark the contact request as contacted (owner or admin)' })
  markContacted(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.contactRequestsService.markContacted(id, request.user);
  }

  @Patch(':id/confirm')
  @ApiOperation({ summary: 'Confirm the contact request (owner or admin)' })
  confirm(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.contactRequestsService.confirm(id, request.user);
  }

  @Patch(':id/cancel')
  @ApiOperation({ summary: 'Cancel a contact request (requester or admin)' })
  cancel(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.contactRequestsService.cancel(id, request.user);
  }
}
