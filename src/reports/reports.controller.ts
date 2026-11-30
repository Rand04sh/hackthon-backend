import {
  Body,
  Controller,
  Get,
  Param,
<<<<<<< HEAD
  Patch,
=======
>>>>>>> main
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
<<<<<<< HEAD
import { RolesGuard } from '../common/guards/roles.guard.js';
import { ROLES } from '../common/constants/roles.constants.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { CreateReportDto } from './dto/create-report.dto.js';
=======
import { ROLES } from '../common/constants/roles.constants.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { AcceptReportDto } from './dto/accept-report.dto.js';
import { CreateReportDto } from './dto/create-report.dto.js';
import { RejectReportDto } from './dto/reject-report.dto.js';
>>>>>>> main
import { ReportsService } from './reports.service.js';

@ApiTags('reports')
@ApiBearerAuth('access-token')
@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Post()
<<<<<<< HEAD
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
=======
  @ApiOperation({ summary: 'Report a property listing' })
  create(
    @Body() createReportDto: CreateReportDto,
    @Req() request: { user: { id: string } },
  ) {
    return this.reportsService.create(createReportDto, request.user.id);
>>>>>>> main
  }

  @Get()
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
<<<<<<< HEAD
  @ApiOperation({ summary: 'List all reports (admin)' })
  findAll(@Query() query: PaginationQueryDto) {
    return this.reportsService.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a report (reporter or admin)' })
=======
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
>>>>>>> main
  findOne(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    return this.reportsService.findOne(id, request.user);
  }

<<<<<<< HEAD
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
=======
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
>>>>>>> main
  }
}
