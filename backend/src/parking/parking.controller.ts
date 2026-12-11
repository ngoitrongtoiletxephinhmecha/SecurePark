import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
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
import { ResidentReadyGuard } from '../common/guards/resident-ready.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { RequestWithId } from '../common/middleware/request-id.middleware';
import { AuthenticatedUser } from '../common/types/auth-user.type';
import { extractClientIp } from '../common/utils/security-sanitizer.util';
import { CheckInDto } from './dto/check-in.dto';
import { CheckOutDto } from './dto/check-out.dto';
import { ListParkingQueryDto } from './dto/list-parking-query.dto';
import { ParkingService } from './parking.service';

@ApiTags('Parking')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, ResidentReadyGuard)
@Controller('parking')
export class ParkingController {
  constructor(private readonly parkingService: ParkingService) {}

  @Post('check-in')
  @HttpCode(HttpStatus.CREATED)
  @Roles(UserRole.STAFF)
  @ApiOperation({ summary: 'Check in a registered vehicle (STAFF only)' })
  async checkIn(
    @Body() dto: CheckInDto,
    @CurrentUser() staff: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    return this.parkingService.checkIn(dto, staff, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Post('check-out')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.STAFF)
  @ApiOperation({
    summary:
      'Confirm vehicle check-out by verifying QR token and observed license plate (STAFF only)',
  })
  async checkOut(
    @Body() dto: CheckOutDto,
    @CurrentUser() staff: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    return this.parkingService.checkOut(dto, staff, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Get('active')
  @Roles(UserRole.CUSTOMER, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: 'List currently active PARKING sessions scoped by role' })
  async listActive(@CurrentUser() user: AuthenticatedUser, @Query() query: ListParkingQueryDto) {
    return this.parkingService.listActiveSessions(user, query);
  }

  @Get('history')
  @Roles(UserRole.CUSTOMER, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: 'List parking history scoped by role' })
  async listHistory(@CurrentUser() user: AuthenticatedUser, @Query() query: ListParkingQueryDto) {
    return this.parkingService.listHistory(user, query);
  }

  @Get(':id')
  @Roles(UserRole.CUSTOMER, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get parking session details scoped by role/ownership' })
  async getSessionById(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    return this.parkingService.getSessionById(id, user, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }
}
