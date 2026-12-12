import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDate,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { BreachStatus, PrivacyRequestStatus, PrivacyRequestType } from '@prisma/client';
import { PaginationQueryDto } from '../common/dto/pagination.dto';

export class CreatePrivacyRequestDto {
  @ApiProperty({ enum: PrivacyRequestType }) @IsEnum(PrivacyRequestType) type: PrivacyRequestType;
  @ApiProperty() @IsString() @MinLength(5) @MaxLength(4000) details: string;
}

export class PrivacyRequestQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ['open', 'closed', 'overdue', 'all'], default: 'open' })
  @IsOptional()
  @IsIn(['open', 'closed', 'overdue', 'all'])
  view?: 'open' | 'closed' | 'overdue' | 'all';
  @ApiPropertyOptional({ enum: PrivacyRequestType }) @IsOptional() @IsEnum(PrivacyRequestType) type?: PrivacyRequestType;
}

export class UpdatePrivacyRequestDto {
  @ApiPropertyOptional({ enum: ['IN_PROGRESS', 'COMPLETED', 'REJECTED'] })
  @IsOptional()
  @IsIn(['IN_PROGRESS', 'COMPLETED', 'REJECTED'])
  status?: Extract<PrivacyRequestStatus, 'IN_PROGRESS' | 'COMPLETED' | 'REJECTED'>;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(4000) response?: string;
}

export class CreateBreachDto {
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(200) title: string;
  @ApiProperty() @IsString() @MinLength(10) @MaxLength(8000) description: string;
  @ApiProperty() @Type(() => Date) @IsDate() discoveredAt: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() occurredAt?: Date;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  dataCategories?: string[];
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) affectedCount?: number;
}

export class UpdateBreachDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(3) @MaxLength(200) title?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(10) @MaxLength(8000) description?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() occurredAt?: Date;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  dataCategories?: string[];
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) affectedCount?: number;
  @ApiPropertyOptional({ enum: BreachStatus }) @IsOptional() @IsEnum(BreachStatus) status?: BreachStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(8000) actionsTaken?: string;
  /** null clears a date entered by mistake. */
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Type(() => Date)
  @IsDate()
  boardNotifiedAt?: Date | null;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Type(() => Date)
  @IsDate()
  principalsNotifiedAt?: Date | null;
}

export class GrievanceOfficerDto {
  @ApiProperty() @IsString() @MaxLength(200) name: string;
  @ApiProperty() @ValidateIf((_, v) => v !== '') @IsEmail() @MaxLength(200) email: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) phone?: string;
}

export class RetentionDto {
  /** 0 = keep (no automatic deletion). */
  @ApiProperty() @Type(() => Number) @IsInt() @Min(0) @Max(3650) loginHistoryDays: number;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(0) @Max(3650) usbEventDays: number;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(0) @Max(3650) closedRequestDays: number;
}

export class PrivacySettingsDto {
  @ApiProperty({ type: GrievanceOfficerDto }) @ValidateNested() @Type(() => GrievanceOfficerDto) grievanceOfficer: GrievanceOfficerDto;
  @ApiProperty({ description: 'Days to answer a request (DPDP Rules allow at most 90)' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  responseDays: number;
  @ApiProperty({ type: RetentionDto }) @ValidateNested() @Type(() => RetentionDto) retention: RetentionDto;
}
