import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  PrivacyService,
  boardDeadline,
  boardNoticeState,
  mergeSettings,
  requestDueAt,
  retentionCutoff,
  DEFAULT_PRIVACY_SETTINGS,
} from './privacy.service';

const DAY = 86_400_000;
const NOW = new Date('2026-12-13T10:00:00Z');
const ACTOR = { id: 'admin-1', roleKey: 'SUPER_ADMIN' } as never;
const EMP = { id: 'emp-1', roleKey: 'EMPLOYEE' } as never;

function makeService(over: Record<string, unknown> = {}) {
  const prisma: Record<string, any> = {
    systemSetting: { findUnique: jest.fn(async () => null), upsert: jest.fn(async () => ({})) },
    privacyRequest: {
      count: jest.fn(async () => 0),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'req-1', status: 'OPEN', ...data })),
      findUnique: jest.fn(async () => null),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'req-1', ...data })),
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    dataBreach: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'b-1', status: 'OPEN', boardNotifiedAt: null, ...data })),
      findUnique: jest.fn(async () => null),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'b-1', discoveredAt: NOW, ...data })),
    },
    user: { findUnique: jest.fn(async () => null), update: jest.fn(async () => ({})) },
    loginHistory: { deleteMany: jest.fn(async () => ({ count: 4 })) },
    session: { deleteMany: jest.fn(async () => ({ count: 1 })) },
    enrollmentToken: { updateMany: jest.fn(async () => ({ count: 0 })) },
    usbEvent: { deleteMany: jest.fn(async () => ({ count: 7 })) },
    $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    ...over,
  };
  const audit = { log: jest.fn(async (_entry: Record<string, any>) => undefined) };
  return { svc: new PrivacyService(prisma as never, audit as never), prisma, audit };
}

describe('privacy helpers', () => {
  it('a request is due responseDays after it was made', () => {
    expect(requestDueAt(NOW, 30).getTime()).toBe(NOW.getTime() + 30 * DAY);
  });

  it('the Board must be told within 72 hours of discovery', () => {
    expect(boardDeadline(NOW).toISOString()).toBe('2026-12-16T10:00:00.000Z');
    expect(boardNoticeState({ discoveredAt: NOW, boardNotifiedAt: null }, new Date(NOW.getTime() + 71 * 3_600_000))).toBe('DUE');
    expect(boardNoticeState({ discoveredAt: NOW, boardNotifiedAt: null }, new Date(NOW.getTime() + 73 * 3_600_000))).toBe('OVERDUE');
    expect(boardNoticeState({ discoveredAt: NOW, boardNotifiedAt: NOW }, new Date(NOW.getTime() + 99 * 3_600_000))).toBe('NOTIFIED');
  });

  it('retention 0 keeps data; N days gives a cut-off', () => {
    expect(retentionCutoff(0, NOW)).toBeNull();
    expect(retentionCutoff(-5, NOW)).toBeNull();
    expect(retentionCutoff(90, NOW)!.getTime()).toBe(NOW.getTime() - 90 * DAY);
  });

  it('settings fall back to safe defaults (nothing deleted)', () => {
    expect(mergeSettings(null)).toEqual(DEFAULT_PRIVACY_SETTINGS);
    const m = mergeSettings({ responseDays: 15, retention: { loginHistoryDays: 180 } });
    expect(m.responseDays).toBe(15);
    expect(m.retention).toEqual({ loginHistoryDays: 180, usbEventDays: 0, closedRequestDays: 0 });
  });
});

describe('PrivacyService requests', () => {
  it('creates a request with a due date from the settings and audits it', async () => {
    const { svc, prisma, audit } = makeService();
    prisma.systemSetting.findUnique.mockResolvedValue({ value: { responseDays: 10 } });
    await svc.createRequest({ type: 'ACCESS', details: '  Please send my data  ' }, EMP);
    const data = prisma.privacyRequest.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ userId: 'emp-1', type: 'ACCESS', details: 'Please send my data' });
    expect(data.dueAt.getTime() - Date.now()).toBeGreaterThan(9.9 * DAY);
    expect(data.dueAt.getTime() - Date.now()).toBeLessThan(10.1 * DAY);
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'privacy.request.create' }));
  });

  it('refuses a fourth open request of the same type', async () => {
    const { svc, prisma } = makeService();
    prisma.privacyRequest.count.mockResolvedValue(3);
    await expect(svc.createRequest({ type: 'GRIEVANCE', details: 'Another complaint' }, EMP)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('an employee can cancel only their own open request', async () => {
    const { svc, prisma } = makeService();
    prisma.privacyRequest.findUnique.mockResolvedValue({ id: 'req-1', userId: 'someone-else', status: 'OPEN' });
    await expect(svc.cancelRequest('req-1', EMP)).rejects.toBeInstanceOf(NotFoundException);
    prisma.privacyRequest.findUnique.mockResolvedValue({ id: 'req-1', userId: 'emp-1', status: 'COMPLETED' });
    await expect(svc.cancelRequest('req-1', EMP)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('closing a request needs a reply for the employee', async () => {
    const { svc, prisma } = makeService();
    prisma.privacyRequest.findUnique.mockResolvedValue({ id: 'req-1', userId: 'emp-1', status: 'OPEN' });
    await expect(svc.updateRequest('req-1', { status: 'COMPLETED' }, ACTOR)).rejects.toBeInstanceOf(BadRequestException);
    await svc.updateRequest('req-1', { status: 'COMPLETED', response: 'Your data copy is attached.' }, ACTOR);
    const data = prisma.privacyRequest.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ status: 'COMPLETED', handledById: 'admin-1' });
    expect(data.closedAt).toBeInstanceOf(Date);
  });
});

describe('PrivacyService.anonymiseUser', () => {
  const inactive = { id: 'emp-1', isActive: false, displayName: 'Asha', email: 'asha@corp.in', role: { key: 'EMPLOYEE' }, assignedDevices: [] };

  it('refuses active users, super admins, users with laptops, and oneself', async () => {
    const { svc, prisma } = makeService();
    prisma.user.findUnique.mockResolvedValueOnce({ ...inactive, isActive: true });
    await expect(svc.anonymiseUser('emp-1', ACTOR)).rejects.toBeInstanceOf(BadRequestException);
    prisma.user.findUnique.mockResolvedValueOnce({ ...inactive, role: { key: 'SUPER_ADMIN' } });
    await expect(svc.anonymiseUser('emp-1', ACTOR)).rejects.toBeInstanceOf(ForbiddenException);
    prisma.user.findUnique.mockResolvedValueOnce({ ...inactive, assignedDevices: [{ id: 'd1' }] });
    await expect(svc.anonymiseUser('emp-1', ACTOR)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.anonymiseUser('admin-1', ACTOR)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('replaces personal fields, deletes sign-ins and sessions, and keeps the name out of the audit log', async () => {
    const { svc, prisma, audit } = makeService();
    prisma.user.findUnique.mockResolvedValue(inactive);
    const out = await svc.anonymiseUser('emp-1', ACTOR, 'req-9');
    expect(out).toEqual({ erased: true, signInsDeleted: 4, sessionsDeleted: 1 });
    const data = prisma.user.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ email: 'erased-emp-1@erased.invalid', employeeCode: null, phone: null, passwordHash: null, mfaSecretEnc: null });
    expect(data.displayName).not.toContain('Asha');
    const entry = audit.log.mock.calls[0][0];
    expect(JSON.stringify(entry)).not.toContain('Asha');
    expect(JSON.stringify(entry)).not.toContain('asha@corp.in');
    expect(entry.metadata).toEqual({ requestId: 'req-9' });
  });
});

describe('PrivacyService breaches and retention', () => {
  it('rejects a discovery time in the future', async () => {
    const { svc } = makeService();
    const dto = { title: 'Lost laptop', description: 'Laptop left in a cab', discoveredAt: new Date(Date.now() + DAY) };
    await expect(svc.createBreach(dto, ACTOR)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('a breach cannot be closed before the Board notification is recorded', async () => {
    const { svc, prisma } = makeService();
    prisma.dataBreach.findUnique.mockResolvedValue({ id: 'b-1', status: 'CONTAINED', discoveredAt: NOW, boardNotifiedAt: null });
    await expect(svc.updateBreach('b-1', { status: 'CLOSED' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.updateBreach('b-1', { status: 'CLOSED', boardNotifiedAt: NOW })).resolves.toMatchObject({ boardNotice: 'NOTIFIED' });
  });

  it('retention deletes nothing while every period is 0', async () => {
    const { svc, prisma, audit } = makeService();
    expect(await svc.applyRetention(NOW)).toEqual({ loginHistory: 0, usbEvents: 0, closedRequests: 0 });
    expect(prisma.loginHistory.deleteMany).not.toHaveBeenCalled();
    expect(prisma.usbEvent.deleteMany).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('retention purges older rows and audits the counts', async () => {
    const { svc, prisma, audit } = makeService();
    prisma.systemSetting.findUnique.mockResolvedValue({ value: { retention: { loginHistoryDays: 180, usbEventDays: 365, closedRequestDays: 0 } } });
    expect(await svc.applyRetention(NOW)).toEqual({ loginHistory: 4, usbEvents: 7, closedRequests: 0 });
    expect(prisma.loginHistory.deleteMany.mock.calls[0][0].where.occurredAt.lt.getTime()).toBe(NOW.getTime() - 180 * DAY);
    expect(prisma.privacyRequest.deleteMany).not.toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'privacy.retention.purge' }));
  });
});
