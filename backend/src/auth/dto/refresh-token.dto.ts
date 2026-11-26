import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class RefreshTokenDto {
  @ApiProperty({ description: 'Opaque refresh token issued by login or previous refresh' })
  @IsString()
  @MinLength(20)
  @MaxLength(256)
  refreshToken!: string;
}
