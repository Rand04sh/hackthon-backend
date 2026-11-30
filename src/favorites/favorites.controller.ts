import {
  Controller,
  Delete,
  Get,
  Param,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { FavoritesService } from './favorites.service.js';

@ApiTags('favorites')
@ApiBearerAuth('access-token')
@Controller('favorites')
@UseGuards(JwtAuthGuard)
export class FavoritesController {
  constructor(private readonly favoritesService: FavoritesService) {}

  @Get()
  @ApiOperation({ summary: 'List the current user’s favorited properties' })
  list(@Req() request: { user: { id: string } }) {
    return this.favoritesService.list(request.user.id);
  }

  @Put(':propertyId')
  @ApiOperation({ summary: 'Add a property to favorites (idempotent)' })
  add(
    @Param('propertyId') propertyId: string,
    @Req() request: { user: { id: string } },
  ) {
    return this.favoritesService.add(request.user.id, propertyId);
  }

  @Delete(':propertyId')
  @ApiOperation({ summary: 'Remove a property from favorites' })
  remove(
    @Param('propertyId') propertyId: string,
    @Req() request: { user: { id: string } },
  ) {
    return this.favoritesService.remove(request.user.id, propertyId);
  }
}
