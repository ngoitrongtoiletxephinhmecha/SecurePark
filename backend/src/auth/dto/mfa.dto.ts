import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class MfaSetupDto {
  @ApiProperty({ example: 'SecurePark#2026' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;
}

export class MfaEnableDto {
  @ApiProperty({ example: '123456', description: '6-digit TOTP code from authenticator app' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'code must be a 6-digit TOTP code' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  code!: string;
}

export class MfaVerifyLoginDto {
  @ApiProperty({ description: 'Short-lived MFA login challenge token returned by POST /auth/login' })
  @IsString()
  @MinLength(16)
  @MaxLength(128)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  challengeToken!: string;

  @ApiProperty({
    example: '123456',
    description: '6-digit TOTP code or 8-char backup recovery code (XXXX-XXXX)',
  })
  @IsString()
  @MinLength(6)
  @MaxLength(16)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  code!: string;
}

export class MfaProtectedActionDto {
  @ApiProperty({ example: 'SecurePark#2026' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;

  @ApiProperty({
    example: '123456',
    description: '6-digit TOTP code or 8-char backup recovery code (XXXX-XXXX)',
  })
  @IsString()
  @MinLength(6)
  @MaxLength(16)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  code!: string;
}
