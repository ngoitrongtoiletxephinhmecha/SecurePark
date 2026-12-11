import {
  Body,
  Controller,
  Delete,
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
import { CreateVehicleDto } from './dto/create-vehicle.dto';
import { ListVehiclesQueryDto } from './dto/list-vehicles-query.dto';
import { ReviewVehicleDto } from './dto/review-vehicle.dto';
import { SearchVehiclesQueryDto } from './dto/search-vehicles-query.dto';
import { UpdateVehicleDto } from './dto/update-vehicle.dto';
import { VehiclesService } from './vehicles.service';

@ApiTags('Vehicles')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, ResidentReadyGuard)
@Controller('vehicles')
export class VehiclesController {
  constructor(private readonly vehiclesService: VehiclesService) {}

  @Get('search')
  @Roles(UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Search active vehicles by license plate for check-in operations (STAFF / ADMIN)',
  })
  async searchByPlate(@Query() query: SearchVehiclesQueryDto) {
    return this.vehiclesService.searchByPlateForOperations(query);
  }

  @Get()
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN)
  @ApiOperation({ summary: 'List vehicles (own vehicles for CUSTOMER, all for ADMIN)' })
  async listVehicles(@CurrentUser() user: AuthenticatedUser, @Query() query: ListVehiclesQueryDto) {
    return this.vehiclesService.listVehicles(user, query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Register a new vehicle' })
  async createVehicle(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateVehicleDto) {
    return this.vehiclesService.createVehicle(user, dto);
  }

  @Get(':id')
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get vehicle details (owner or ADMIN)' })
  async getVehicleById(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    return this.vehiclesService.getVehicleById(id, user, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Patch(':id')
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Update vehicle details (owner or ADMIN)' })
  async updateVehicle(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateVehicleDto,
    @Req() req: RequestWithId,
  ) {
    return this.vehiclesService.updateVehicle(id, user, dto, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }

  @Patch(':id/review')
  @Roles(UserRole.ADMIN)
  async reviewVehicle(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ReviewVehicleDto,
    @Req() req: RequestWithId,
  ) {
    return this.vehiclesService.reviewVehicle(id, user, dto, {
      ipAddress: extractClientIp(req),
      requestId: req.requestId,
    });
  }

  @Delete(':id')
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Soft-archive a vehicle if it has no active PARKING session' })
  async archiveVehicle(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    return this.vehiclesService.archiveVehicle(id, user, {
      ipAddress: extractClientIp(req as Request),
      requestId: req.requestId,
    });
  }
}
