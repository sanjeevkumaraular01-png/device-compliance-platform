import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, RequirePermissions } from '../common/decorators';
import type { AuthUser } from '../common/types';
import {
  CreateBreachDto,
  CreatePrivacyRequestDto,
  PrivacyRequestQueryDto,
  PrivacySettingsDto,
  UpdateBreachDto,
  UpdatePrivacyRequestDto,
} from './privacy.dto';
import { PrivacyService } from './privacy.service';

@ApiTags('privacy')
@ApiBearerAuth()
@Controller('privacy')
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  // ── Every signed-in user: their own data and requests ──

  @Get('me')
  mine(@CurrentUser() user: AuthUser) {
    return this.privacy.mine(user);
  }

  @Get('me/export')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  exportMine(@CurrentUser() user: AuthUser) {
    return this.privacy.exportMine(user);
  }

  @Post('requests')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  createRequest(@Body() dto: CreatePrivacyRequestDto, @CurrentUser() user: AuthUser) {
    return this.privacy.createRequest(dto, user);
  }

  @Post('requests/:id/cancel')
  @HttpCode(200)
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.privacy.cancelRequest(id, user);
  }

  // ── Privacy team ──

  @Get('summary')
  @RequirePermissions('privacy:manage')
  summary() {
    return this.privacy.summary();
  }

  @Get('requests')
  @RequirePermissions('privacy:manage')
  list(@Query() q: PrivacyRequestQueryDto) {
    return this.privacy.listRequests(q);
  }

  @Patch('requests/:id')
  @RequirePermissions('privacy:manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePrivacyRequestDto, @CurrentUser() user: AuthUser) {
    return this.privacy.updateRequest(id, dto, user);
  }

  @Get('requests/:id/export')
  @RequirePermissions('privacy:manage')
  exportForRequest(@Param('id', ParseUUIDPipe) id: string) {
    return this.privacy.exportForRequest(id);
  }

  @Post('users/:id/erase')
  @RequirePermissions('privacy:manage', 'users:write')
  @HttpCode(200)
  erase(@Param('id', ParseUUIDPipe) id: string, @Query('requestId') requestId: string | undefined, @CurrentUser() user: AuthUser) {
    return this.privacy.anonymiseUser(id, user, requestId && /^[0-9a-f-]{36}$/i.test(requestId) ? requestId : undefined);
  }

  @Get('breaches')
  @RequirePermissions('privacy:manage')
  breaches() {
    return this.privacy.listBreaches();
  }

  @Post('breaches')
  @RequirePermissions('privacy:manage')
  createBreach(@Body() dto: CreateBreachDto, @CurrentUser() user: AuthUser) {
    return this.privacy.createBreach(dto, user);
  }

  @Patch('breaches/:id')
  @RequirePermissions('privacy:manage')
  updateBreach(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateBreachDto) {
    return this.privacy.updateBreach(id, dto);
  }

  @Get('settings')
  @RequirePermissions('privacy:manage')
  settings() {
    return this.privacy.settings();
  }

  @Put('settings')
  @RequirePermissions('privacy:manage')
  updateSettings(@Body() dto: PrivacySettingsDto) {
    return this.privacy.updateSettings(dto);
  }
}
