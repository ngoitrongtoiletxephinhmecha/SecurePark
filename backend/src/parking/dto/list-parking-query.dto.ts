import { ApiPropertyOptional } from '@nestjs/swagger';
import { ParkingStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class ListParkingQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;

  @ApiPropertyOptional({ enum: ParkingStatus })
  @IsOptional()
  @IsEnum(ParkingStatus)
  status?: ParkingStatus;

  @ApiPropertyOptional({ description: 'Filter by license plate substring', maxLength: 32 })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  search?: string;

  @ApiPropertyOptional({ description: 'Filter by customerId (ADMIN only)' })
  @IsOptional()
  @IsUUID()
  customerId?: string;
}
