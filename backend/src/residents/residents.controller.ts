import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { AuthenticatedUser } from '../common/types/auth-user.type';
import { CreateRoomDto, ReviewResidentDto, RoomCodeDto, UpdateRoomDto } from './resident.dto';
import { ResidentsService } from './residents.service';

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class ResidentsController {
  constructor(private readonly residents: ResidentsService) {}

  @Get('rooms')
  @Roles(UserRole.ADMIN)
  listRooms() {
    return this.residents.listRooms();
  }

  @Post('rooms')
  @Roles(UserRole.ADMIN)
  createRoom(@Body() dto: CreateRoomDto, @CurrentUser() user: AuthenticatedUser) {
    return this.residents.createRoom(dto, user);
  }

  @Patch('rooms/:id')
  @Roles(UserRole.ADMIN)
  updateRoom(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoomDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.residents.updateRoom(id, dto, user);
  }

  @Patch('residents/me/room')
  @Roles(UserRole.CUSTOMER)
  submitRoom(@Body() dto: RoomCodeDto, @CurrentUser() user: AuthenticatedUser) {
    return this.residents.submitRoom(user, dto);
  }

  @Patch('residents/:id/review')
  @Roles(UserRole.ADMIN)
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewResidentDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.residents.review(id, dto, user);
  }
}
