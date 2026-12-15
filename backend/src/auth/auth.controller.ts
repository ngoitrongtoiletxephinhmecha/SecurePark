import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RequestWithId } from '../common/middleware/request-id.middleware';
import { AuthenticatedUser } from '../common/types/auth-user.type';
import { extractClientIp } from '../common/utils/security-sanitizer.util';
import { AuthService } from './auth.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { LoginDto } from './dto/login.dto';
import {
  MfaEnableDto,
  MfaProtectedActionDto,
  MfaSetupDto,
  MfaVerifyLoginDto,
} from './dto/mfa.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';
import { MfaService } from './mfa.service';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly mfaService: MfaService,
  ) {}

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({
    default: {
      limit: () => Number(process.env.REGISTER_RATE_LIMIT_MAX || 5),
      ttl: () => Number(process.env.REGISTER_RATE_LIMIT_TTL_SECONDS || 60) * 1000,
    },
  })
  @ApiOperation({ summary: 'Public registration (always creates CUSTOMER account, rate limited per IP)' })
  @ApiResponse({ status: 201, description: 'Customer registered and tokens issued' })
  @ApiResponse({ status: 429, description: 'Registration rate limit exceeded' })
  async register(@Body() dto: RegisterDto, @Req() req: RequestWithId) {
    const deviceHeader = req.header('x-device-label') || req.header('user-agent');
    return this.authService.register(dto, deviceHeader, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: {
      limit: () => Number(process.env.LOGIN_RATE_LIMIT_MAX || 20),
      ttl: () => Number(process.env.LOGIN_RATE_LIMIT_TTL_SECONDS || 60) * 1000,
    },
  })
  @ApiOperation({
    summary:
      'Authenticate with email and password (progressive per-account lockout + per-IP flood limit)',
  })
  @ApiResponse({ status: 200, description: 'Authenticated with access & refresh tokens' })
  @ApiResponse({ status: 401, description: 'Invalid credentials' })
  @ApiResponse({ status: 429, description: 'Account temporarily locked or IP rate limit exceeded' })
  async login(@Body() dto: LoginDto, @Req() req: RequestWithId) {
    const deviceHeader = req.header('x-device-label') || req.header('user-agent');
    return this.authService.login(dto, deviceHeader, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: {
      limit: () => Number(process.env.REFRESH_RATE_LIMIT_MAX || 15),
      ttl: () => Number(process.env.REFRESH_RATE_LIMIT_TTL_SECONDS || 60) * 1000,
    },
  })
  @ApiOperation({ summary: 'Rotate refresh token (single-use with reuse detection, rate limited per IP)' })
  @ApiResponse({ status: 200, description: 'New access and refresh tokens issued' })
  @ApiResponse({ status: 401, description: 'Invalid, expired, or reused refresh token' })
  @ApiResponse({ status: 429, description: 'Refresh rate limit exceeded' })
  async refresh(@Body() dto: RefreshTokenDto, @Req() req: RequestWithId) {
    return this.authService.refresh(dto, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Revoke current login session immediately' })
  async logout(@CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithId) {
    return this.authService.logout(user, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get authenticated user profile' })
  async getMe(@CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithId) {
    return this.authService.getMe(user.userId, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Change own password (requires current password, enforces strong complexity, revokes all other device sessions)',
  })
  changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
    @Req() req: RequestWithId,
  ) {
    return this.authService.changePassword(user, dto, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Post('mfa/verify-login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Complete step-2 MFA login using 6-digit TOTP or backup recovery code' })
  verifyMfaLogin(@Body() dto: MfaVerifyLoginDto, @Req() req: RequestWithId) {
    return this.authService.completeMfaLogin(dto, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Get('mfa/status')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get 2FA status and remaining backup recovery codes count' })
  getMfaStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.mfaService.getStatus(user.userId);
  }

  @Post('mfa/setup')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Initialize TOTP secret and otpauth:// URI (requires current password)' })
  setupMfa(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: MfaSetupDto,
    @Req() req: RequestWithId,
  ) {
    return this.mfaService.setupTotp(user.userId, dto.currentPassword, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Post('mfa/enable')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Confirm 6-digit TOTP code to activate 2FA and issue 8 backup codes' })
  enableMfa(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: MfaEnableDto,
    @Req() req: RequestWithId,
  ) {
    return this.mfaService.enableTotp(user.userId, dto.code, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Post('mfa/backup-codes/regenerate')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Regenerate 8 one-time backup recovery codes' })
  regenerateBackupCodes(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: MfaProtectedActionDto,
    @Req() req: RequestWithId,
  ) {
    return this.mfaService.regenerateBackupCodes(user.userId, dto.currentPassword, dto.code, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Post('mfa/disable')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Disable TOTP 2FA (requires current password + TOTP or backup code)' })
  disableMfa(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: MfaProtectedActionDto,
    @Req() req: RequestWithId,
  ) {
    return this.mfaService.disableTotp(user.userId, dto.currentPassword, dto.code, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }
}
