import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AlertStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateAlertStatusDto {
  @ApiProperty({ enum: AlertStatus, example: AlertStatus.ACKNOWLEDGED })
  @IsEnum(AlertStatus)
  status!: AlertStatus;

  @ApiPropertyOptional({
    example: 'Reviewed IP block and locked compromised account',
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  resolutionNote?: string;
}
