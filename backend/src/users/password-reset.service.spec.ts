import { BadRequestException, ForbiddenException, GoneException, UnprocessableEntityException } from '@nestjs/common';
import { PasswordResetService, isResetTokenShape, resetUrl } from './password-reset.service';
import { sha256Hex } from '../common/crypto.service';

const ADMIN = { id: 'admin-1', roleKey: 'SUPER_ADMIN' } as never;
const IT = { id: 'it-1', roleKey: 'IT_ADMIN' } as never;
const GOOD = 'Str0ng!Passw0rd';

function user(over: Record<string, unknown> = {}) {
  return { id: 'u1', email: 'asha@corp.in', displayName: 'Asha', isActive: true, authProvider: 'LOCAL', passwordHash: 'x', role: { key: 'EMPLOYEE' }, ...over };
}

function makeService(opts: { smtp?: boolean } = {}) {
  const tx = {
    passwordResetToken: { updateMany: jest.fn(async () => ({ count: 1 })) },
    user: { update: jest.fn(async () => ({})) },
    session: { findMany: jest.fn(async () => [{ id: 's1' }]), updateMany: jest.fn(async () => ({ count: 1 })) },
  };
  const prisma: Record<string, any> = {
    user: { findUnique: jest.fn(async () => user()) },
    passwordResetToken: {
      updateMany: jest.fn(async () => ({ count: 2 })),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 't1', ...data })),
      findUnique: jest.fn(async () => null),
    },
    $transaction: jest.fn(async (arg: unknown) => (typeof arg === 'function' ? (arg as (t: typeof tx) => unknown)(tx) : Promise.all(arg as Promise<unknown>[]))),
  };
  const audit = { log: jest.fn(async (_e: Record<string, any>) => undefined) };
  const config = { webUrl: 'https://sem.example.in/', smtpConfigured: !!opts.smtp };
  const authCtx = { invalidateSessions: jest.fn(async () => undefined), invalidateUser: jest.fn(async () => undefined) };
  const notifier = { sendEmail: jest.fn(async () => undefined) };
  const svc = new PasswordResetService(prisma as never, audit as never, config as never, authCtx as never, notifier as never);
  return { svc, prisma, tx, audit, authCtx, notifier };
}

function row(over: Record<string, unknown> = {}) {
  return {
    id: 't1',
    userId: 'u1',
    usedAt: null,
    revokedAt: null,
    expiresAt: new Date(Date.now() + 3_600_000),
    user: { id: 'u1', email: 'asha@corp.in', displayName: 'Asha', isActive: true, authProvider: 'LOCAL' },
    ...over,
  };
}

describe('password link helpers', () => {
  it('puts the token in the URL fragment, not the query', () => {
    expect(resetUrl('https://sem.example.in/', 'sem_pwr_abc')).toBe('https://sem.example.in/reset-password#t=sem_pwr_abc');
  });
  it('accepts only well-formed tokens', () => {
    expect(isResetTokenShape('sem_pwr_' + 'a'.repeat(43))).toBe(true);
    expect(isResetTokenShape('sem_pwr_short')).toBe(false);
    expect(isResetTokenShape('sem_enr_' + 'a'.repeat(43))).toBe(false);
    expect(isResetTokenShape(undefined)).toBe(false);
  });
});

describe('PasswordResetService.issue', () => {
  it('stores only the hash, revokes older links and keeps the token out of the audit log', async () => {
    const { svc, prisma, audit } = makeService();
    const out = await svc.issue('u1', ADMIN);
    const token = out.url.split('#t=')[1];
    expect(isResetTokenShape(token)).toBe(true);
    const data = prisma.passwordResetToken.create.mock.calls[0][0].data;
    expect(data.tokenHash).toBe(sha256Hex(token));
    expect(JSON.stringify(data)).not.toContain(token);
    expect(prisma.passwordResetToken.updateMany.mock.calls[0][0].where).toEqual({ userId: 'u1', usedAt: null, revokedAt: null });
    const entry = audit.log.mock.calls[0][0];
    expect(JSON.stringify(entry)).not.toContain(token);
    expect(entry.metadata).toMatchObject({ purpose: 'reset', emailed: false, previousLinksRevoked: 2 });
    expect(out.expiresAt.getTime() - Date.now()).toBeGreaterThan(23.9 * 3_600_000);
  });

  it('is an invitation ("set") for an account without a password', async () => {
    const { svc, prisma } = makeService();
    prisma.user.findUnique.mockResolvedValue(user({ passwordHash: null }));
    expect((await svc.issue('u1', ADMIN)).purpose).toBe('set');
  });

  it('refuses oneself, inactive and SSO accounts, and Super Admins for non-super admins', async () => {
    const { svc, prisma } = makeService();
    await expect(svc.issue('admin-1', ADMIN)).rejects.toBeInstanceOf(ForbiddenException);
    prisma.user.findUnique.mockResolvedValueOnce(user({ isActive: false }));
    await expect(svc.issue('u1', ADMIN)).rejects.toBeInstanceOf(BadRequestException);
    prisma.user.findUnique.mockResolvedValueOnce(user({ authProvider: 'AZURE_AD' }));
    await expect(svc.issue('u1', ADMIN)).rejects.toBeInstanceOf(UnprocessableEntityException);
    prisma.user.findUnique.mockResolvedValueOnce(user({ role: { key: 'SUPER_ADMIN' } }));
    await expect(svc.issue('u1', IT)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('e-mails only when SMTP is configured', async () => {
    const a = makeService();
    await expect(a.svc.issue('u1', ADMIN, true)).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(a.prisma.passwordResetToken.create).not.toHaveBeenCalled();
    const b = makeService({ smtp: true });
    const out = await b.svc.issue('u1', ADMIN, true);
    expect(out.emailed).toBe(true);
    expect(b.notifier.sendEmail).toHaveBeenCalledWith(['asha@corp.in'], expect.objectContaining({ url: out.url }));
  });
});

describe('PasswordResetService.complete', () => {
  const TOKEN = 'sem_pwr_' + 'b'.repeat(43);

  it('rejects malformed, unknown, used, superseded and expired links', async () => {
    const { svc, prisma } = makeService();
    await expect(svc.complete('nope', GOOD, null)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.complete(TOKEN, GOOD, null)).rejects.toBeInstanceOf(BadRequestException);
    prisma.passwordResetToken.findUnique.mockResolvedValueOnce(row({ usedAt: new Date() }));
    await expect(svc.complete(TOKEN, GOOD, null)).rejects.toBeInstanceOf(GoneException);
    prisma.passwordResetToken.findUnique.mockResolvedValueOnce(row({ revokedAt: new Date() }));
    await expect(svc.complete(TOKEN, GOOD, null)).rejects.toBeInstanceOf(GoneException);
    prisma.passwordResetToken.findUnique.mockResolvedValueOnce(row({ expiresAt: new Date(Date.now() - 1000) }));
    await expect(svc.complete(TOKEN, GOOD, null)).rejects.toBeInstanceOf(GoneException);
  });

  it('enforces the password policy', async () => {
    const { svc, prisma, tx } = makeService();
    prisma.passwordResetToken.findUnique.mockResolvedValue(row());
    await expect(svc.complete(TOKEN, 'short', null)).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('sets the password, unlocks, ends every session and spends the link', async () => {
    const { svc, prisma, tx, authCtx, audit } = makeService();
    prisma.passwordResetToken.findUnique.mockResolvedValue(row());
    await svc.complete(TOKEN, GOOD, '10.0.0.1');
    expect(prisma.passwordResetToken.findUnique.mock.calls[0][0].where).toEqual({ tokenHash: sha256Hex(TOKEN) });
    const data = (tx.user.update.mock.calls[0] as any)[0].data;
    expect(data).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
    expect(data.passwordHash).not.toBe(GOOD);
    expect(tx.session.updateMany).toHaveBeenCalled();
    expect(authCtx.invalidateSessions).toHaveBeenCalledWith('s1');
    expect(JSON.stringify(audit.log.mock.calls[0][0])).not.toContain(GOOD);
  });

  it('a link spent by a racing request changes nothing', async () => {
    const { svc, prisma, tx } = makeService();
    prisma.passwordResetToken.findUnique.mockResolvedValue(row());
    tx.passwordResetToken.updateMany.mockResolvedValue({ count: 0 });
    await expect(svc.complete(TOKEN, GOOD, null)).rejects.toBeInstanceOf(GoneException);
    expect(tx.user.update).not.toHaveBeenCalled();
  });
});
