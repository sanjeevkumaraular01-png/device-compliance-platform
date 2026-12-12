import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import type { Request } from 'express';
import { CurrentUser, Public, RequirePermissions } from '../common/decorators';
import { clientIp } from '../common/request-context';
import type { AuthUser } from '../common/types';
import { PasswordResetService } from './password-reset.service';

const authLimit = () => Number(process.env.AUTH_RATE_LIMIT_MAX ?? 10);
const authTtl = () => Number(process.env.RATE_LIMIT_TTL ?? 60) * 1000;

export class IssuePasswordLinkDto {
  @ApiPropertyOptional({ description: 'Also e-mail the link to the user (requires SMTP)' })
  @IsOptional()
  @IsBoolean()
  sendEmail?: boolean;
}

export class InspectPasswordLinkDto {
  @ApiProperty() @IsString() @MaxLength(100) token: string;
}

export class CompletePasswordLinkDto {
  @ApiProperty() @IsString() @MaxLength(100) token: string;
  @ApiProperty() @IsString() @MaxLength(256) password: string;
}

@ApiTags('users')
@Controller()
export class PasswordResetController {
  constructor(private readonly resets: PasswordResetService) {}

  @Post('users/:id/password-link')
  @ApiBearerAuth()
  @RequirePermissions('users:write')
  @HttpCode(200)
  issue(@Param('id', ParseUUIDPipe) id: string, @Body() dto: IssuePasswordLinkDto, @CurrentUser() user: AuthUser) {
    return this.resets.issue(id, user, dto.sendEmail === true);
  }

  // Public: the token travels in the body (POST), never in a URL the server logs.
  @Post('auth/password-link/inspect')
  @Public()
  @Throttle({ default: { limit: authLimit, ttl: authTtl } })
  @HttpCode(200)
  inspect(@Body() dto: InspectPasswordLinkDto) {
    return this.resets.inspect(dto.token);
  }

  @Post('auth/password-link/complete')
  @Public()
  @Throttle({ default: { limit: authLimit, ttl: authTtl } })
  @HttpCode(200)
  complete(@Body() dto: CompletePasswordLinkDto, @Req() req: Request) {
    return this.resets.complete(dto.token, dto.password, clientIp(req) ?? null);
  }
}
