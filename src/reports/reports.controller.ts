import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { ROLES } from '../common/constants/roles.constants.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { AcceptReportDto } from './dto/accept-report.dto.js';
import { CreateReportDto } from './dto/create-report.dto.js';
import { RejectReportDto } from './dto/reject-report.dto.js';
import { ReportsService } from './reports.service.js';

@ApiTags('reports')
@ApiBearerAuth('access-token')
@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Post()
  @ApiOperation({ summary: 'Report a property listing' })
  create(
    @Body() createReportDto: CreateReportDto,
    @Req() request: { user: { id: string } },
  ) {
    return this.reportsService.create(createReportDto, request.user.id);
  }

  @Get()
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
  @ApiOperation({ summary: 'List reports with pagination (admin only)' })
  findAll(
    @Query() query: PaginationQueryDto,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.reportsService.findAll(query, request.user);
  }

  @Get(':id')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
  @ApiOperation({ summary: 'Get a report (admin only)' })
  findOne(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.reportsService.findOne(id, request.user);
  }

  @Post(':id/accept')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
  @ApiOperation({
    summary: 'Accept a report and optionally act on the property (admin only)',
  })
  accept(
    @Param('id') id: string,
    @Body() dto: AcceptReportDto,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.reportsService.accept(id, request.user, dto);
  }

  @Post(':id/resolve')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
  @ApiOperation({
    summary: 'Mark a report as resolved without property action (admin only)',
  })
  resolve(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.reportsService.resolve(id, request.user);
  }

  @Post(':id/reject')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
  @ApiOperation({ summary: 'Reject a report (admin only)' })
  reject(
    @Param('id') id: string,
    @Body() dto: RejectReportDto,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.reportsService.reject(id, request.user, dto);
  }
}
