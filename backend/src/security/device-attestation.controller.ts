import { Body, Controller, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RequestWithId } from '../common/middleware/request-id.middleware';
import { AuthenticatedUser } from '../common/types/auth-user.type';
import { extractClientIp } from '../common/utils/security-sanitizer.util';
import { DeviceAttestationService } from './device-attestation.service';
import { VerifyDeviceAttestationDto } from './dto/device-attestation.dto';

@ApiTags('Security Attestation')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('security/attestation')
export class DeviceAttestationController {
  constructor(private readonly attestationService: DeviceAttestationService) {}

  @Post('challenge')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Issue a single-use 256-bit cryptographic nonce for server-side device integrity attestation',
  })
  issueChallenge(@CurrentUser() user: AuthenticatedUser) {
    return this.attestationService.issueChallenge(user.userId, user.sid);
  }

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Verify client device attestation payload (Play Integrity / App Attest / Dev handshake) against server challenge',
  })
  async verifyAttestation(
    @Body() dto: VerifyDeviceAttestationDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    return this.attestationService.verifyAttestation(user.userId, user.sid, dto, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }
}
