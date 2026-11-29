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
import { Roles } from '../common/decorators/roles.decorator.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { ROLES } from '../common/constants/roles.constants.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { CreateReportDto } from './dto/create-report.dto.js';
import { ReportsService } from './reports.service.js';

@ApiTags('reports')
@ApiBearerAuth('access-token')
@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Post()
  @ApiOperation({ summary: 'Report a suspicious property listing' })
  create(
    @Body() createReportDto: CreateReportDto,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.reportsService.create(createReportDto, request.user.id);
  }

  @Get('my')
  @ApiOperation({ summary: 'List my reports' })
  findMy(
    @Query() query: PaginationQueryDto,
    @Req() request: { user: { id: string } },
  ) {
    return this.reportsService.findMy(request.user.id, query);
  }

  @Get()
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
  @ApiOperation({ summary: 'List all reports (admin)' })
  findAll(@Query() query: PaginationQueryDto) {
    return this.reportsService.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a report (reporter or admin)' })
  findOne(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.reportsService.findOne(id, request.user);
  }

  @Patch(':id/resolve')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
  @ApiOperation({
    summary: 'Confirm the violation and hide the property (admin)',
  })
  resolve(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.reportsService.resolve(id, request.user);
  }

  @Patch(':id/dismiss')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
  @ApiOperation({ summary: 'Dismiss a report (admin)' })
  dismiss(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.reportsService.dismiss(id, request.user);
  }
}
