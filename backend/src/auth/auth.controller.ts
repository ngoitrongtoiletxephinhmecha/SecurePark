import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RequestWithId } from '../common/middleware/request-id.middleware';
import { AuthenticatedUser } from '../common/types/auth-user.type';
import { extractClientIp } from '../common/utils/security-sanitizer.util';
import { AccountAccessService } from './account-access.service';
import { AuthService } from './auth.service';
import { AccountCodeDto, EmailAddressDto, ResetPasswordDto } from './dto/account-code.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly accountAccess: AccountAccessService,
  ) {}

  @Get('demo-accounts')
  @Header('Cache-Control', 'no-store')
  demoAccounts() {
    return this.authService.listDemoAccounts();
  }

  @Post('register')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Public registration (always creates CUSTOMER account)' })
  @ApiResponse({ status: 201, description: 'Customer registered and tokens issued' })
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
      limit: () => Number(process.env.LOGIN_RATE_LIMIT_MAX || 5),
      ttl: () => Number(process.env.LOGIN_RATE_LIMIT_TTL_SECONDS || 60) * 1000,
    },
  })
  @ApiOperation({ summary: 'Authenticate with email and password (rate limited per IP)' })
  @ApiResponse({ status: 200, description: 'Authenticated with access & refresh tokens' })
  @ApiResponse({ status: 401, description: 'Invalid credentials' })
  @ApiResponse({ status: 429, description: 'Login rate limit exceeded' })
  async login(@Body() dto: LoginDto, @Req() req: RequestWithId) {
    const deviceHeader = req.header('x-device-label') || req.header('user-agent');
    return this.authService.login(dto, deviceHeader, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate refresh token (single-use with reuse detection)' })
  @ApiResponse({ status: 200, description: 'New access and refresh tokens issued' })
  @ApiResponse({ status: 401, description: 'Invalid, expired, or reused refresh token' })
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

  @Post('email/verification')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard)
  sendVerification(@CurrentUser() user: AuthenticatedUser) {
    return this.accountAccess.sendVerification(user.userId);
  }

  @Post('email/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard)
  verifyEmail(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: AccountCodeDto,
    @Req() req: RequestWithId,
  ) {
    return this.accountAccess.verifyEmail(user.userId, dto.code, {
      ipAddress: extractClientIp(req),
      requestId: req.requestId,
    });
  }

  @Post('password/forgot')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  forgotPassword(@Body() dto: EmailAddressDto) {
    return this.accountAccess.requestPasswordReset(dto.email);
  }

  @Post('password/reset')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  resetPassword(@Body() dto: ResetPasswordDto, @Req() req: RequestWithId) {
    return this.accountAccess.resetPassword(dto.code, dto.password, {
      ipAddress: extractClientIp(req),
      requestId: req.requestId,
    });
  }
}
