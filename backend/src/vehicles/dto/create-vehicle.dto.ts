import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { VehicleType } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateVehicleDto {
  @ApiProperty({ example: '59A1-12345', minLength: 4, maxLength: 32 })
  @IsString()
  @MinLength(4)
  @MaxLength(32)
  @Matches(/^[a-zA-Z0-9\s.-]+$/, {
    message: 'licensePlate may only contain alphanumeric characters, spaces, dots, or hyphens',
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  licensePlate!: string;

  @ApiProperty({ enum: VehicleType, example: VehicleType.MOTORBIKE })
  @IsEnum(VehicleType)
  vehicleType!: VehicleType;

  @ApiPropertyOptional({ example: 'Honda AirBlade', maxLength: 60 })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  brand?: string;

  @ApiPropertyOptional({ example: 'Black', maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  color?: string;

  @ApiPropertyOptional({
    description: 'Optional owner userId (only permitted for ADMIN)',
  })
  @IsOptional()
  @IsUUID()
  ownerUserId?: string;
}
