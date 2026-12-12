import { CanActivate, Injectable, NotFoundException } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';

/**
 * Hides the Workforce feature set (workforce, tasks/projects, daily reports, AI insights)
 * unless WORKFORCE_ENABLED=true. Off by default: organizations that run this in their
 * HRMS keep SecureEndpoint to device management only.
 */
@Injectable()
export class WorkforceEnabledGuard implements CanActivate {
  constructor(private readonly config: AppConfigService) {}

  canActivate(): boolean {
    if (!this.config.workforceEnabled) throw new NotFoundException('Workforce features are turned off on this server');
    return true;
  }
}
