import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class DeviceSignalsDto {
  @IsBoolean()
  isDevBuild!: boolean;

  @IsBoolean()
  isEmulatorOrTestKeys!: boolean;

  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  signals!: string[];
}

export class VerifyDeviceAttestationDto {
  @IsString()
  @MinLength(24)
  @MaxLength(128)
  nonce!: string;

  @IsIn(['android', 'ios', 'web'])
  platform!: 'android' | 'ios' | 'web';

  @IsIn(['PLAY_INTEGRITY', 'APP_ATTEST', 'DEV_SELF_ATTESTED'])
  provider!: 'PLAY_INTEGRITY' | 'APP_ATTEST' | 'DEV_SELF_ATTESTED';

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  attestationToken?: string;

  @ValidateNested()
  @Type(() => DeviceSignalsDto)
  deviceSignals!: DeviceSignalsDto;
}
