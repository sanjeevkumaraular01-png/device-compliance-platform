import { BadRequestException, ForbiddenException, GoneException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppConfigService } from '../config/app-config.service';
import { AuthContextService } from '../auth/auth-context.service';
import { NotifierService } from '../alerts/notifier.service';
import { hashPassword, passwordPolicyViolations } from '../auth/password.util';
import { randomToken, sha256Hex } from '../common/crypto.service';
import type { AuthUser } from '../common/types';

export const RESET_TOKEN_PREFIX = 'sem_pwr_';
export const RESET_TTL_HOURS = 24;
const TOKEN_RE = /^sem_pwr_[A-Za-z0-9_-]{40,64}$/;

/** Link to the set-password page. The token rides in the fragment, so it never reaches server logs or Referer headers. */
export function resetUrl(webUrl: string, token: string): string {
  return `${webUrl.replace(/\/$/, '')}/reset-password#t=${token}`;
}

export function isResetTokenShape(token: unknown): token is string {
  return typeof token === 'string' && TOKEN_RE.test(token);
}

/**
 * Admin-issued one-time links that let a user set their own password, so nobody
 * has to choose or pass on someone else's password. Also works as an invitation
 * for accounts that never had a password (self-registered employees).
 */
@Injectable()
export class PasswordResetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: AppConfigService,
    private readonly authCtx: AuthContextService,
    private readonly notifier: NotifierService,
  ) {}

  async issue(userId: string, actor: AuthUser, sendEmail = false) {
    if (userId === actor.id) throw new ForbiddenException('Use Settings → Change password for your own account');
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, displayName: true, isActive: true, authProvider: true, passwordHash: true, role: { select: { key: true } } },
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.role.key === 'SUPER_ADMIN' && actor.roleKey !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Only a Super Admin can issue a password link for a Super Admin');
    }
    if (!user.isActive) throw new BadRequestException('The account is deactivated; reactivate it first');
    if (user.authProvider !== 'LOCAL') throw new UnprocessableEntityException('This account signs in through its identity provider; it has no password here');
    if (sendEmail && !this.config.smtpConfigured) {
      throw new UnprocessableEntityException('Email is not configured on this server (SMTP). Copy the link and send it instead.');
    }

    const token = randomToken(RESET_TOKEN_PREFIX, 32);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + RESET_TTL_HOURS * 3_600_000);
    // Only the newest link works: earlier unused links stop working.
    const [revoked] = await this.prisma.$transaction([
      this.prisma.passwordResetToken.updateMany({ where: { userId, usedAt: null, revokedAt: null }, data: { revokedAt: now } }),
      this.prisma.passwordResetToken.create({ data: { userId, tokenHash: sha256Hex(token), expiresAt, createdById: actor.id } }),
    ]);
    const url = resetUrl(this.config.webUrl, token);
    const purpose = user.passwordHash ? 'reset' : 'set';

    let emailed = false;
    if (sendEmail) {
      await this.notifier.sendEmail([user.email], {
        title: purpose === 'reset' ? 'Reset your SecureEndpoint password' : 'Set your SecureEndpoint password',
        message: `Hello ${user.displayName},\n\nUse this link to choose your password for SecureEndpoint Manager. It works once and expires in ${RESET_TTL_HOURS} hours.\n\nIf you did not expect this e-mail, tell the IT team.`,
        severity: 'INFO',
        category: 'ACCOUNT',
        url,
      });
      emailed = true;
    }
    await this.audit.log({
      category: 'SECURITY',
      action: 'user.password_link.issue',
      resourceType: 'User',
      resourceId: userId,
      // Never the token or the link.
      metadata: { purpose, emailed, expiresAt: expiresAt.toISOString(), previousLinksRevoked: revoked.count },
    });
    return { url, expiresAt, emailed, purpose, email: user.email };
  }

  private async findUsable(token: string) {
    if (!isResetTokenShape(token)) throw new BadRequestException('This link is not valid');
    const row = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: sha256Hex(token) },
      include: { user: { select: { id: true, email: true, displayName: true, isActive: true, authProvider: true } } },
    });
    if (!row) throw new BadRequestException('This link is not valid');
    if (row.usedAt) throw new GoneException('This link has already been used. Ask IT for a new one.');
    if (row.revokedAt) throw new GoneException('A newer link was issued. Use the latest one, or ask IT for a new one.');
    if (row.expiresAt < new Date()) throw new GoneException('This link has expired. Ask IT for a new one.');
    if (!row.user.isActive || row.user.authProvider !== 'LOCAL') throw new GoneException('This account cannot set a password. Contact IT.');
    return row;
  }

  /** Public: who the link is for, so the page can greet the user. */
  async inspect(token: string) {
    const row = await this.findUsable(token);
    return { displayName: row.user.displayName, email: row.user.email, expiresAt: row.expiresAt };
  }

  /** Public: set the password with a valid link; the link is spent and every session ends. */
  async complete(token: string, password: string, ip: string | null) {
    const row = await this.findUsable(token);
    const violations = passwordPolicyViolations(password);
    if (violations.length) throw new BadRequestException(`Password must contain ${violations.join(', ')}`);
    const hash = await hashPassword(password);
    const now = new Date();
    const sessions = await this.prisma.$transaction(async (tx) => {
      // Spend the link first with a conditional update: of two requests racing on
      // one link only one gets count 1; the other throws and its transaction rolls back.
      const spent = await tx.passwordResetToken.updateMany({
        where: { id: row.id, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (spent.count !== 1) throw new GoneException('This link has already been used. Ask IT for a new one.');
      await tx.user.update({
        where: { id: row.userId },
        data: { passwordHash: hash, passwordChangedAt: now, failedLoginCount: 0, lockedUntil: null },
      });
      const open = await tx.session.findMany({ where: { userId: row.userId, revokedAt: null }, select: { id: true } });
      await tx.session.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: now } });
      return open;
    });
    await this.authCtx.invalidateSessions(...sessions.map((s) => s.id));
    await this.authCtx.invalidateUser(row.userId);
    await this.audit.log({
      category: 'AUTH',
      action: 'auth.password.reset_link',
      actorType: 'USER',
      actorId: row.userId,
      actorName: row.user.email,
      resourceType: 'User',
      resourceId: row.userId,
      ipAddress: ip,
      metadata: { revokedSessions: sessions.length },
    });
    return { ok: true, email: row.user.email };
  }
}
