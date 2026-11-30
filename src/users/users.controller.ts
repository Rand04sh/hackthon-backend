
import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { ROLES, normalizeRole } from '../common/constants/roles.constants.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { UpdateUserStatusDto } from './dto/update-user-status.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('users')
@ApiBearerAuth('access-token')
@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
  findAll(@Query() query: PaginationQueryDto) {
    return this.usersService.findAll(query);
  }

  @Get(':id')
  findOne(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    this.checkPermission(id, request.user);
    return this.usersService.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateUserDto: UpdateUserDto,
    @Req() request: { user: { id: string; role: string } },
  ) {
    this.checkPermission(id, request.user);
    return this.usersService.update(id, updateUserDto);
  }

  @Post('me/become-owner')
  @HttpCode(HttpStatus.OK)
  becomeOwner(@Req() request: { user: { id: string } }) {
    return this.usersService.becomeOwner(request.user.id);
  }

  @Patch(':id/status')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN)
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateUserStatusDto,
    @Req() request: { user: { id: string; role: string } },
  ) {
    if (id === request.user.id) {
      throw new ForbiddenException('You cannot change your own status');
    }
    const target = await this.usersService.findOne(id);
    if (normalizeRole(target.role) === ROLES.ADMIN) {
      throw new ForbiddenException('Admin accounts cannot be suspended');
    }
    return this.usersService.updateStatus(id, dto.status);
  }

  @Delete(':id')
  remove(
    @Param('id') id: string,
    @Req() request: { user: { id: string; role: string } },
  ) {
    this.checkPermission(id, request.user);
    return this.usersService.remove(id);
  }

  private checkPermission(
    id: string,
    user: { id: string; role: string },
  ) {
    if (user.role !== ROLES.ADMIN && user.id !== id) {
      throw new ForbiddenException(
        'You can only manage your own account',
      );
    }
  }
}
