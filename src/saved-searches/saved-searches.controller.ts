import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CreateSavedSearchDto } from './dto/create-saved-search.dto.js';
import { SavedSearchesService } from './saved-searches.service.js';

@ApiTags('saved-searches')
@ApiBearerAuth('access-token')
@Controller('saved-searches')
@UseGuards(JwtAuthGuard)
export class SavedSearchesController {
  constructor(private readonly savedSearchesService: SavedSearchesService) {}

  @Get()
  @ApiOperation({ summary: 'List the current user’s saved searches' })
  list(@Req() request: { user: { id: string; email?: string } }) {
    return this.savedSearchesService.list(request.user);
  }

  @Post()
  @ApiOperation({ summary: 'Save a new search' })
  create(
    @Body() dto: CreateSavedSearchDto,
    @Req() request: { user: { id: string; email?: string } },
  ) {
    return this.savedSearchesService.create(dto, request.user);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a saved search (owner only)' })
  remove(
    @Param('id') id: string,
    @Req() request: { user: { id: string; email?: string } },
  ) {
    return this.savedSearchesService.remove(id, request.user);
  }
}
