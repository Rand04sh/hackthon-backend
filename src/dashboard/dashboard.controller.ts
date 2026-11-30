import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { ROLES } from '../common/constants/roles.constants.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { DashboardService } from './dashboard.service.js';

@ApiTags('dashboard')
@ApiBearerAuth('access-token')
@Controller('dashboard')
@UseGuards(JwtAuthGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('owner')
  @ApiOperation({
    summary: 'Listing counts by status for the current owner',
  })
  owner(@Req() request: { user: { id: string } }) {
    return this.dashboardService.ownerStats(request.user.id);
  }

  @Get('admin')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
  @ApiOperation({ summary: 'Platform-wide dashboard stats (admin only)' })
  admin() {
    return this.dashboardService.adminStats();
  }
}
