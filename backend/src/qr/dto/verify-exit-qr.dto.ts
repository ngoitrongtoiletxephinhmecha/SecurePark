import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class VerifyExitQrDto {
  @ApiProperty({ description: 'Opaque QR token scanned by STAFF at exit gate' })
  @IsString()
  @MinLength(16)
  @MaxLength(256)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  qrToken!: string;
}
