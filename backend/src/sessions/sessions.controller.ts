import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { RequestWithId } from '../common/middleware/request-id.middleware';
import { AuthenticatedUser } from '../common/types/auth-user.type';
import { extractClientIp } from '../common/utils/security-sanitizer.util';
import { RevokeAllSessionsDto } from './dto/revoke-all-sessions.dto';
import { SessionsService } from './sessions.service';

@ApiTags('Sessions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('sessions')
export class SessionsController {
  constructor(private readonly sessionsService: SessionsService) {}

  @Get()
  @ApiOperation({ summary: 'List login sessions for the authenticated account' })
  async listOwnSessions(@CurrentUser() user: AuthenticatedUser) {
    return this.sessionsService.listOwnSessions(user.userId, user.sid, user.role);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Revoke a specific login session belonging to the current user' })
  async revokeOwnSession(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    return this.sessionsService.revokeOwnSession(user.userId, id, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Post('revoke-all')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke all login sessions for the current user' })
  async revokeAllOwnSessions(
    @Body() dto: RevokeAllSessionsDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    return this.sessionsService.revokeAllOwnSessions(
      user.userId,
      user.sid,
      Boolean(dto.keepCurrent),
      {
        ipAddress: extractClientIp(req as Request),
        requestId: req.requestId,
      },
    );
  }

  @Post('users/:userId/revoke-all')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Revoke all active login sessions for a target user (ADMIN only)' })
  async adminRevokeUserSessions(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() admin: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    return this.sessionsService.adminRevokeUserSessions(userId, admin.userId, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }
}
