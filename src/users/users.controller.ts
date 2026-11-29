
import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { ROLES } from '../common/constants/roles.constants.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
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
