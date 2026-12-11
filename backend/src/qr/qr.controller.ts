import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { UserRole } from '@prisma/client';
import { Request, Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { ResidentReadyGuard } from '../common/guards/resident-ready.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { RequestWithId } from '../common/middleware/request-id.middleware';
import { AuthenticatedUser } from '../common/types/auth-user.type';
import { extractClientIp } from '../common/utils/security-sanitizer.util';
import { VerifyExitQrDto } from './dto/verify-exit-qr.dto';
import { QrVerifyThrottlerGuard } from './guards/qr-verify-throttler.guard';
import { QrService } from './qr.service';

@ApiTags('QR')
@ApiBearerAuth()
@Controller('qr')
export class QrController {
  constructor(private readonly qrService: QrService) {}

  @Post('issue/:sessionId')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard, RolesGuard, ResidentReadyGuard)
  @Roles(UserRole.CUSTOMER)
  @ApiOperation({
    summary:
      'Issue a short-lived CSPRNG exit QR token for an active PARKING session (CUSTOMER owner)',
  })
  async issueQr(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @CurrentUser() customer: AuthenticatedUser,
    @Req() req: RequestWithId,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    return this.qrService.issueQr(sessionId, customer, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Post('verify-exit')
  @HttpCode(HttpStatus.OK)
  @SkipThrottle()
  @UseGuards(JwtAuthGuard, RolesGuard, QrVerifyThrottlerGuard)
  @Roles(UserRole.STAFF)
  @ApiOperation({
    summary:
      'Verify an exit QR token without changing QR or session state (STAFF only, rate limited per account)',
  })
  async verifyExit(
    @Body() dto: VerifyExitQrDto,
    @CurrentUser() staff: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    return this.qrService.verifyExit(dto, staff, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }
}
