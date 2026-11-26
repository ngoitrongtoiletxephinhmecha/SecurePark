import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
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
import { ListSecurityAlertsQueryDto } from './dto/list-security-alerts-query.dto';
import { ListSecurityLogsQueryDto } from './dto/list-security-logs-query.dto';
import { UpdateAlertStatusDto } from './dto/update-alert-status.dto';
import { SecurityService } from './security.service';

@ApiTags('Security')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('security')
export class SecurityController {
  constructor(private readonly securityService: SecurityService) {}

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
}
