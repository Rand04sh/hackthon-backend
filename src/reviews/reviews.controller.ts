import {
  BadRequestException,
  Body,
  Controller,
  Delete,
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
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { CreateReviewDto } from './dto/create-review.dto.js';
import { ReviewTargetQueryDto } from './dto/review-target-query.dto.js';
import { UpdateReviewDto } from './dto/update-review.dto.js';
import { ReviewsService } from './reviews.service.js';

@ApiTags('reviews')
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary:
      'Create or update a review — direct (targetType/targetId) or via a confirmed contact request',
  })
  create(
    @Body() createReviewDto: CreateReviewDto,
    @Req() request: { user: { id: string } },
  ) {
    return this.reviewsService.create(createReviewDto, request.user.id);
  }

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({
    summary:
      'List reviews for a target: ?targetType=property|owner&targetId=<id>',
  })
  findByTarget(
    @Query() query: ReviewTargetQueryDto,
    @Req() request: { user?: { role?: string } },
  ) {
    const { targetType, targetId } = query;
    if (targetType !== 'property' && targetType !== 'owner') {
      throw new BadRequestException('targetType must be property or owner');
    }
    if (!targetId) {
      throw new BadRequestException('targetId is required');
    }
    return this.reviewsService.findByTarget(
      targetType,
      targetId,
      query,
      request.user,
    );
  }

  @Get('property/:propertyId')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({
    summary:
      'List reviews for a property with rating stats (admins can read historical reviews of deleted properties)',
  })
  findByProperty(
    @Param('propertyId') propertyId: string,
    @Query() query: PaginationQueryDto,
    @Req() request: { user?: { role?: string } },
  ) {
    return this.reviewsService.findByProperty(
      propertyId,
      query,
      request.user,
    );
  }

  @Get('owner/:ownerId')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'List reviews written for an owner' })
  findByOwner(
    @Param('ownerId') ownerId: string,
    @Query() query: PaginationQueryDto,
    @Req() request: { user?: { role?: string } },
  ) {
    return this.reviewsService.findByOwner(ownerId, query, request.user);
  }

  @Get('my')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'List reviews written by the current user' })
  findMy(
    @Query() query: PaginationQueryDto,
    @Req() request: { user: { id: string; role?: string } },
  ) {
    return this.reviewsService.findMy(request.user.id, query, request.user);
  }

  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({
    summary:
      'Get a single review (admins can read reviews of deleted properties)',
  })
  findOne(
    @Param('id') id: string,
    @Req() request: { user?: { role?: string } },
  ) {
    return this.reviewsService.findOne(id, request.user);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Update a review (reviewer or admin)' })
  update(
    @Param('id') id: string,
    @Body() updateReviewDto: UpdateReviewDto,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.reviewsService.update(id, updateReviewDto, request.user);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Delete a review (reviewer or admin)' })
  remove(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.reviewsService.remove(id, request.user);
  }
}
