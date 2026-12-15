import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import {
  STRONG_PASSWORD_MESSAGE,
  STRONG_PASSWORD_REGEX,
} from '../../common/utils/password-policy.util';

export class ChangePasswordDto {
  @ApiProperty({ example: 'SecurePark#2026' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;

  @ApiProperty({
    example: 'NewSecurePark#2027',
    minLength: 8,
    maxLength: 128,
    description: 'Must contain uppercase, lowercase, digit, and special character',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @Matches(STRONG_PASSWORD_REGEX, { message: STRONG_PASSWORD_MESSAGE })
  newPassword!: string;
}
