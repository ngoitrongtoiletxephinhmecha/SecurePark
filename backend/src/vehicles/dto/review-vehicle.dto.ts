import { Transform } from 'class-transformer';
import { Equals, IsIn, IsISO8601, IsOptional, IsString, MaxLength } from 'class-validator';

export class ReviewVehicleDto {
  @IsISO8601({ strict: true })
  expectedUpdatedAt!: string;

  @IsIn(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';

  @IsOptional()
  @Equals(true)
  ownershipChecked?: true;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  note?: string;
}
