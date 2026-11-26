import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class CheckOutDto {
  @ApiProperty({ description: 'Opaque QR token scanned from customer ticket' })
  @IsString()
  @MinLength(16)
  @MaxLength(256)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  qrToken!: string;

  @ApiProperty({ example: '59A1-12345', description: 'Observed license plate entered by STAFF' })
  @IsString()
  @MinLength(4)
  @MaxLength(32)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  observedLicensePlate!: string;
}
