import { NotFoundException } from '@nestjs/common';
import { WorkforceEnabledGuard } from './workforce-enabled.guard';

describe('WorkforceEnabledGuard', () => {
  it('hides the workforce endpoints (404) when the feature is off', () => {
    const guard = new WorkforceEnabledGuard({ workforceEnabled: false } as never);
    expect(() => guard.canActivate()).toThrow(NotFoundException);
  });

  it('lets requests through when WORKFORCE_ENABLED=true', () => {
    const guard = new WorkforceEnabledGuard({ workforceEnabled: true } as never);
    expect(guard.canActivate()).toBe(true);
  });
});
