import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class CheckInDto {
  @ApiProperty({ format: 'uuid', description: 'Registered vehicle ID to check in' })
  @IsUUID()
  vehicleId!: string;
}
