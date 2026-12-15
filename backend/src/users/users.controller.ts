import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { UserRole } from '@prisma/client';
import { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { RequestWithId } from '../common/middleware/request-id.middleware';
import { AuthenticatedUser } from '../common/types/auth-user.type';
import { extractClientIp } from '../common/utils/security-sanitizer.util';
import { AdminResetPasswordDto } from './dto/admin-reset-password.dto';
import { CreateStaffDto } from './dto/create-staff.dto';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UpdateUserStatusDto } from './dto/update-user-status.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Patch('me')
  @ApiOperation({ summary: 'Update own profile (only self-editable fields allowed)' })
  @ApiResponse({ status: 200, description: 'Updated profile' })
  async updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
    @Req() req: RequestWithId,
  ) {
    return this.usersService.updateOwnProfile(user.userId, dto, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Get()
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'List users with filtering and pagination (ADMIN only)' })
  async listUsers(@Query() query: ListUsersQueryDto, @Req() req: RequestWithId) {
    return this.usersService.listUsers(query, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Get(':id')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Get user details by ID (ADMIN only)' })
  async getUserById(@Param('id', ParseUUIDPipe) id: string, @Req() req: RequestWithId) {
    return this.usersService.getUserById(id, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Patch(':id/status')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Lock or unlock a user account and revoke sessions on lock (ADMIN only)',
  })
  async updateUserStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserStatusDto,
    @CurrentUser() admin: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    return this.usersService.updateUserStatus(id, dto, admin.userId, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Post('staff')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Create a STAFF account (ADMIN only)' })
  async createStaff(
    @Body() dto: CreateStaffDto,
    @CurrentUser() admin: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    return this.usersService.createStaff(dto, admin.userId, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Post(':id/reset-password')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMIN)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Reset a resident or staff password directly after offline identity verification and revoke all existing sessions (ADMIN only)',
  })
  async adminResetUserPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminResetPasswordDto,
    @CurrentUser() admin: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    return this.usersService.adminResetUserPassword(id, dto, admin.userId, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }
}
