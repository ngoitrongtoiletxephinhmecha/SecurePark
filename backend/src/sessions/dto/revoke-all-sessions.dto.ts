import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';

export class RevokeAllSessionsDto {
  @ApiPropertyOptional({
    default: false,
    description: 'If true, keeps the currently used session active while revoking other sessions.',
  })
  @IsOptional()
  @IsBoolean()
  keepCurrent?: boolean = false;
}
