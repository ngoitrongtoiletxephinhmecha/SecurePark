import { IsEmail, Matches, MaxLength, MinLength, IsString } from 'class-validator';

export class EmailAddressDto {
  @IsEmail()
  @MaxLength(255)
  email!: string;
}

export class AccountCodeDto {
  @Matches(/^[A-Za-z0-9_-]{32}$/)
  code!: string;
}

export class ResetPasswordDto extends AccountCodeDto {
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;
}
