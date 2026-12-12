import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsEmail, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class NoticeAcknowledgementDto {
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) noticeVersion: number;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(200) signedName: string;
  @ApiProperty() @IsBoolean() accepted: boolean;
}

/** Details an employee enters the first time they use a self-registration Employee ID. */
export class SelfRegisterProfileDto {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(200) displayName: string;
  @ApiProperty() @IsEmail({ require_tld: false }) @MaxLength(254) email: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) jobTitle?: string;
}

export class SelfRegisterRangeDto {
  @ApiProperty({ example: 'WDC' }) @IsString() @Matches(/^[A-Za-z][A-Za-z-]{0,15}$/, { message: 'Prefix must be letters (and dashes), up to 16 characters' }) prefix: string;
  @ApiProperty({ example: 101 }) @Type(() => Number) @IsInt() @Min(1) @Max(999_999_999) from: number;
  @ApiProperty({ example: 250 }) @Type(() => Number) @IsInt() @Min(1) @Max(999_999_999) to: number;
}

export class DeploySessionDto {
  @ApiProperty({ example: 'EMP-1001' })
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  employeeCode: string;

  /** Required when a monitoring notice is published. */
  @ApiPropertyOptional({ type: NoticeAcknowledgementDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => NoticeAcknowledgementDto)
  acknowledgement?: NoticeAcknowledgementDto;

  /** Only for a first visit with an Employee ID from the self-registration range. */
  @ApiPropertyOptional({ type: SelfRegisterProfileDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => SelfRegisterProfileDto)
  profile?: SelfRegisterProfileDto;
}

export class DeploySettingsDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() enabled?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) companyName?: string;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  allowedDomains?: string[];
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) imapHost?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(65535) imapPort?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() imapSecure?: boolean;
  /** null turns self-registration off. */
  @ApiPropertyOptional({ type: SelfRegisterRangeDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => SelfRegisterRangeDto)
  selfRegister?: SelfRegisterRangeDto | null;
}
