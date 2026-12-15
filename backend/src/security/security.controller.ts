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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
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
import { ListSecurityAlertsQueryDto } from './dto/list-security-alerts-query.dto';
import { ListSecurityLogsQueryDto } from './dto/list-security-logs-query.dto';
import { UpdateAlertStatusDto } from './dto/update-alert-status.dto';
import { SecurityCleanupService } from './security-cleanup.service';
import { SecurityService } from './security.service';

@ApiTags('Security')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('security')
export class SecurityController {
  constructor(
    private readonly securityService: SecurityService,
    private readonly cleanupService: SecurityCleanupService,
  ) {}

  @Get('logs')
  @ApiOperation({ summary: 'Query security audit logs with filters and pagination (ADMIN only)' })
  async listLogs(@Query() query: ListSecurityLogsQueryDto) {
    return this.securityService.listLogs(query);
  }

  @Get('alerts')
  @ApiOperation({
    summary: 'List aggregated security alerts with filters and pagination (ADMIN only)',
  })
  async listAlerts(@Query() query: ListSecurityAlertsQueryDto) {
    return this.securityService.listAlerts(query);
  }

  @Patch('alerts/:id/status')
  @ApiOperation({ summary: 'Acknowledge, resolve, or reopen a security alert (ADMIN only)' })
  async updateAlertStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAlertStatusDto,
    @CurrentUser() admin: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    return this.securityService.updateAlertStatus(id, dto, admin.userId, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Post('cleanup')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Purge expired MFA challenges (>24h) and expired QR/refresh/session records older than retention window (ADMIN only)',
  })
  async runCleanup() {
    return this.cleanupService.purgeExpiredArtifacts();
  }

  @Get('rls-status')
  @ApiOperation({
    summary:
      'Inspect live PostgreSQL Row-Level Security (RLS) tables, policies, and securepark_app role status (ADMIN only)',
  })
  async getRlsStatus() {
    return this.securityService.getRlsStatus();
  }

  @Get('posture')
  @ApiOperation({
    summary:
      'Inspect enterprise security posture: AES-256-GCM keyring health, Redis/RAM rate-limit backend, and device attestation mode (ADMIN only)',
  })
  getPosture() {
    return this.securityService.getSecurityPosture();
  }

  @Post('rotate-encryption-key')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Re-encrypt user phone numbers and TOTP secrets from older AES keys to AES_ACTIVE_KEY_ID without downtime (ADMIN only)',
  })
  async rotateEncryptionKey(
    @CurrentUser() admin: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    return this.securityService.rotateEncryptionKey(admin.userId, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }
}
