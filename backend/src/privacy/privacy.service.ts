import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataBreach, Prisma, PrivacyRequestType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../common/types';
import { orderBy, paginated, skipTake } from '../common/dto/pagination.dto';
import {
  CreateBreachDto,
  CreatePrivacyRequestDto,
  PrivacyRequestQueryDto,
  PrivacySettingsDto,
  UpdateBreachDto,
  UpdatePrivacyRequestDto,
} from './privacy.dto';

const SETTINGS_KEY = 'privacy.config';
const DAY_MS = 86_400_000;
/** DPDP Rules 2025: the Data Protection Board is told of a breach within 72 hours. */
export const BOARD_NOTICE_HOURS = 72;

export interface PrivacySettings {
  grievanceOfficer: { name: string; email: string; phone?: string };
  responseDays: number;
  retention: { loginHistoryDays: number; usbEventDays: number; closedRequestDays: number };
}

export const DEFAULT_PRIVACY_SETTINGS: PrivacySettings = {
  grievanceOfficer: { name: '', email: '', phone: '' },
  responseDays: 30,
  // 0 = keep: nothing is deleted until an admin chooses a period.
  retention: { loginHistoryDays: 0, usbEventDays: 0, closedRequestDays: 0 },
};

/** What SecureEndpoint holds about an employee and why (shown to the employee, DPDP s.5 / s.11). */
export const DATA_INVENTORY = [
  { category: 'Identity', items: 'Name, work e-mail, Employee ID, designation, department, manager', purpose: 'Account and device ownership', source: 'HR / self-registration' },
  { category: 'Sign-in', items: 'Sign-in time, IP address, browser, success or failure', purpose: 'Account security', source: 'Console sign-in' },
  { category: 'Device', items: 'Laptop name, model, serial number, operating system, hardware', purpose: 'IT asset management', source: 'SecureEndpoint agent' },
  { category: 'Security status', items: 'Antivirus, firewall, disk encryption, missing updates, compliance score', purpose: 'Protect company data', source: 'SecureEndpoint agent' },
  { category: 'Software', items: 'Installed application names and versions', purpose: 'Licensing and blocking unsafe software', source: 'SecureEndpoint agent' },
  { category: 'USB', items: 'USB storage plugged in, blocked or allowed, access requests', purpose: 'Prevent data leaving on removable media', source: 'SecureEndpoint agent' },
  { category: 'Consent', items: 'Which notice version you signed, when, from which IP', purpose: 'Proof of notice and consent', source: 'Install page / console' },
] as const;

export const REQUEST_TYPE_LABEL: Record<PrivacyRequestType, string> = {
  ACCESS: 'Access my data',
  CORRECTION: 'Correct my data',
  ERASURE: 'Erase my data',
  GRIEVANCE: 'Grievance',
  CONSENT_WITHDRAWAL: 'Withdraw consent',
  NOMINATION: 'Nominate a person',
};

export function requestDueAt(createdAt: Date, responseDays: number): Date {
  return new Date(createdAt.getTime() + responseDays * DAY_MS);
}

export function boardDeadline(discoveredAt: Date): Date {
  return new Date(discoveredAt.getTime() + BOARD_NOTICE_HOURS * 3_600_000);
}

export type BoardNoticeState = 'NOTIFIED' | 'DUE' | 'OVERDUE';

export function boardNoticeState(b: Pick<DataBreach, 'discoveredAt' | 'boardNotifiedAt'>, now = new Date()): BoardNoticeState {
  if (b.boardNotifiedAt) return 'NOTIFIED';
  return boardDeadline(b.discoveredAt) < now ? 'OVERDUE' : 'DUE';
}

/** Cut-off date for a retention period; null when the period is 0 (keep). */
export function retentionCutoff(days: number, now = new Date()): Date | null {
  if (!Number.isInteger(days) || days <= 0) return null;
  return new Date(now.getTime() - days * DAY_MS);
}

export function mergeSettings(raw: unknown): PrivacySettings {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Partial<PrivacySettings>;
  return {
    grievanceOfficer: { ...DEFAULT_PRIVACY_SETTINGS.grievanceOfficer, ...(v.grievanceOfficer ?? {}) },
    responseDays: Number.isInteger(v.responseDays) ? (v.responseDays as number) : DEFAULT_PRIVACY_SETTINGS.responseDays,
    retention: { ...DEFAULT_PRIVACY_SETTINGS.retention, ...(v.retention ?? {}) },
  };
}

const OPEN_STATUSES = ['OPEN', 'IN_PROGRESS'] as const;
const REQUEST_SELECT = {
  id: true,
  type: true,
  details: true,
  status: true,
  dueAt: true,
  response: true,
  closedAt: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { id: true, displayName: true, email: true, employeeCode: true, isActive: true } },
  handledBy: { select: { id: true, displayName: true } },
} satisfies Prisma.PrivacyRequestSelect;

/** DPDP Act 2023 compliance: data-principal rights, breach register, retention. */
@Injectable()
export class PrivacyService {
  private readonly logger = new Logger(PrivacyService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ── Settings ──

  async settings(): Promise<PrivacySettings> {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: SETTINGS_KEY } });
    return mergeSettings(row?.value);
  }

  async updateSettings(dto: PrivacySettingsDto): Promise<PrivacySettings> {
    const before = await this.settings();
    const next: PrivacySettings = {
      grievanceOfficer: {
        name: dto.grievanceOfficer.name.trim(),
        email: dto.grievanceOfficer.email.trim().toLowerCase(),
        phone: dto.grievanceOfficer.phone?.trim() ?? '',
      },
      responseDays: dto.responseDays,
      retention: { ...dto.retention },
    };
    const value = next as unknown as Prisma.InputJsonValue;
    await this.prisma.systemSetting.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, value }, update: { value } });
    await this.audit.log({
      category: 'SYSTEM',
      action: 'privacy.settings.update',
      resourceType: 'SystemSetting',
      resourceId: SETTINGS_KEY,
      before: before as unknown as Prisma.InputJsonValue,
      after: value,
    });
    return next;
  }

  // ── The employee's own view (any signed-in user) ──

  async mine(user: AuthUser) {
    const [settings, requests, counts] = await Promise.all([
      this.settings(),
      this.prisma.privacyRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 50, select: REQUEST_SELECT }),
      this.dataCounts(user.id),
    ]);
    return {
      grievanceOfficer: settings.grievanceOfficer,
      responseDays: settings.responseDays,
      inventory: DATA_INVENTORY,
      counts,
      retention: settings.retention,
      requests,
    };
  }

  private async dataCounts(userId: string) {
    const [devices, signIns, usbRequests, acknowledgements] = await Promise.all([
      this.prisma.device.count({ where: { assignedUserId: userId } }),
      this.prisma.loginHistory.count({ where: { userId } }),
      this.prisma.usbAccessRequest.count({ where: { requesterId: userId } }),
      this.prisma.policyAcknowledgement.count({ where: { userId } }),
    ]);
    return { devices, signIns, usbRequests, acknowledgements };
  }

  /** A copy of the personal data held about `userId` (right of access, DPDP s.11). Never secrets. */
  async exportFor(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        displayName: true,
        email: true,
        employeeCode: true,
        jobTitle: true,
        phone: true,
        location: true,
        isActive: true,
        createdAt: true,
        lastLoginAt: true,
        lastLoginIp: true,
        role: { select: { name: true } },
        department: { select: { name: true } },
        manager: { select: { displayName: true } },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    const [devices, signIns, usbRequests, acknowledgements, requests] = await Promise.all([
      this.prisma.device.findMany({
        where: { assignedUserId: userId },
        select: {
          deviceName: true,
          serialNumber: true,
          manufacturer: true,
          model: true,
          platform: true,
          osVersion: true,
          status: true,
          enrolledAt: true,
          lastSeenAt: true,
          complianceScore: true,
        },
      }),
      this.prisma.loginHistory.findMany({
        where: { userId },
        orderBy: { occurredAt: 'desc' },
        take: 500,
        select: { occurredAt: true, success: true, reason: true, ipAddress: true, userAgent: true, mfaUsed: true },
      }),
      this.prisma.usbAccessRequest.findMany({
        where: { requesterId: userId },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true, vendorId: true, productId: true, reason: true, status: true, decidedAt: true, expiresAt: true },
      }),
      this.prisma.policyAcknowledgement.findMany({
        where: { userId },
        orderBy: { acknowledgedAt: 'desc' },
        select: { noticeVersion: true, signedName: true, method: true, ipAddress: true, acknowledgedAt: true },
      }),
      this.prisma.privacyRequest.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: { type: true, details: true, status: true, response: true, createdAt: true, closedAt: true },
      }),
    ]);
    return {
      generatedAt: new Date().toISOString(),
      note: 'Personal data held about you by SecureEndpoint Manager. Sign-in history is limited to the latest 500 entries.',
      inventory: DATA_INVENTORY,
      profile: user,
      devices,
      signIns,
      usbRequests,
      acknowledgements,
      privacyRequests: requests,
    };
  }

  async exportMine(user: AuthUser) {
    const data = await this.exportFor(user.id);
    await this.audit.log({ category: 'USER_ACTION', action: 'privacy.export.self', resourceType: 'User', resourceId: user.id });
    return data;
  }

  async createRequest(dto: CreatePrivacyRequestDto, user: AuthUser) {
    const details = dto.details.trim();
    if (details.length < 5) throw new BadRequestException('Please describe your request');
    const openSame = await this.prisma.privacyRequest.count({
      where: { userId: user.id, type: dto.type, status: { in: [...OPEN_STATUSES] } },
    });
    if (openSame >= 3) throw new BadRequestException('You already have open requests of this type. Please wait for a reply.');
    const { responseDays } = await this.settings();
    const now = new Date();
    const req = await this.prisma.privacyRequest.create({
      data: { userId: user.id, type: dto.type, details, dueAt: requestDueAt(now, responseDays) },
      select: REQUEST_SELECT,
    });
    await this.audit.log({
      category: 'USER_ACTION',
      action: 'privacy.request.create',
      resourceType: 'PrivacyRequest',
      resourceId: req.id,
      after: { type: req.type, dueAt: req.dueAt },
    });
    return req;
  }

  async cancelRequest(id: string, user: AuthUser) {
    const req = await this.prisma.privacyRequest.findUnique({ where: { id } });
    if (!req || req.userId !== user.id) throw new NotFoundException('Request not found');
    if (!(OPEN_STATUSES as readonly string[]).includes(req.status)) throw new BadRequestException('This request is already closed');
    const out = await this.prisma.privacyRequest.update({
      where: { id },
      data: { status: 'CANCELLED', closedAt: new Date() },
      select: REQUEST_SELECT,
    });
    await this.audit.log({ category: 'USER_ACTION', action: 'privacy.request.cancel', resourceType: 'PrivacyRequest', resourceId: id });
    return out;
  }

  // ── Admin: requests ──

  async listRequests(q: PrivacyRequestQueryDto) {
    const view = q.view ?? 'open';
    const where: Prisma.PrivacyRequestWhereInput = {};
    if (view === 'open') where.status = { in: [...OPEN_STATUSES] };
    if (view === 'closed') where.status = { notIn: [...OPEN_STATUSES] };
    if (view === 'overdue') {
      where.status = { in: [...OPEN_STATUSES] };
      where.dueAt = { lt: new Date() };
    }
    if (q.type) where.type = q.type;
    if (q.search) {
      where.user = {
        OR: [
          { displayName: { contains: q.search, mode: 'insensitive' } },
          { email: { contains: q.search, mode: 'insensitive' } },
          { employeeCode: { contains: q.search, mode: 'insensitive' } },
        ],
      };
    }
    // Open work is listed oldest deadline first unless the caller picks a sort.
    const sort = q.sortBy
      ? orderBy(q, ['createdAt', 'dueAt', 'closedAt', 'status', 'type'], 'dueAt')
      : view === 'closed'
        ? { closedAt: 'desc' as const }
        : { dueAt: 'asc' as const };
    const [data, total] = await Promise.all([
      this.prisma.privacyRequest.findMany({ where, ...skipTake(q), orderBy: sort, select: REQUEST_SELECT }),
      this.prisma.privacyRequest.count({ where }),
    ]);
    return paginated(data, q.page, q.pageSize, total);
  }

  async updateRequest(id: string, dto: UpdatePrivacyRequestDto, actor: AuthUser) {
    const req = await this.prisma.privacyRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('Request not found');
    if (!(OPEN_STATUSES as readonly string[]).includes(req.status)) throw new BadRequestException('This request is already closed');
    const closing = dto.status === 'COMPLETED' || dto.status === 'REJECTED';
    const response = dto.response?.trim();
    if (closing && !response) throw new BadRequestException('Write the reply the employee will see before closing the request');
    if (dto.status === 'REJECTED' && response && response.length < 10) {
      throw new BadRequestException('Give the reason for refusing the request');
    }
    const out = await this.prisma.privacyRequest.update({
      where: { id },
      data: {
        ...(dto.status ? { status: dto.status } : {}),
        ...(response !== undefined ? { response } : {}),
        handledById: actor.id,
        ...(closing ? { closedAt: new Date() } : {}),
      },
      select: REQUEST_SELECT,
    });
    await this.audit.log({
      category: 'USER_ACTION',
      action: 'privacy.request.update',
      resourceType: 'PrivacyRequest',
      resourceId: id,
      before: { status: req.status },
      after: { status: out.status },
    });
    return out;
  }

  /** Admin downloads the data copy for an ACCESS request on the employee's behalf. */
  async exportForRequest(id: string) {
    const req = await this.prisma.privacyRequest.findUnique({ where: { id }, select: { userId: true } });
    if (!req) throw new NotFoundException('Request not found');
    const data = await this.exportFor(req.userId);
    await this.audit.log({ category: 'USER_ACTION', action: 'privacy.export.admin', resourceType: 'User', resourceId: req.userId, metadata: { requestId: id } });
    return data;
  }

  /**
   * Right to erasure for a former employee: personal fields are replaced, sign-in
   * history and sessions are deleted. Audit logs and notice signatures are kept as
   * the legal record (DPDP s.8(7) allows retention required by law).
   * Only for deactivated accounts, never for a Super Admin.
   */
  async anonymiseUser(userId: string, actor: AuthUser, requestId?: string) {
    if (userId === actor.id) throw new ForbiddenException('You cannot erase your own account');
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, isActive: true, displayName: true, email: true, role: { select: { key: true } }, assignedDevices: { where: { status: { not: 'RETIRED' } }, select: { id: true } } },
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.role.key === 'SUPER_ADMIN') throw new ForbiddenException('A Super Admin account cannot be erased');
    if (user.isActive) throw new BadRequestException('Offboard the employee first: only deactivated accounts can be erased');
    if (user.assignedDevices.length) throw new BadRequestException('Retire or reassign the employee’s laptops first');
    if (user.email.endsWith('@erased.invalid')) throw new BadRequestException('This account has already been erased');

    const short = userId.slice(0, 8);
    const [, signIns, sessions] = await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: {
          displayName: `Erased employee ${short}`,
          email: `erased-${userId}@erased.invalid`,
          employeeCode: null,
          jobTitle: null,
          phone: null,
          location: null,
          externalId: null,
          passwordHash: null,
          mfaEnabled: false,
          mfaSecretEnc: null,
          mfaRecoveryHashes: [],
          lastLoginIp: null,
          managerId: null,
        },
      }),
      this.prisma.loginHistory.deleteMany({ where: { userId } }),
      this.prisma.session.deleteMany({ where: { userId } }),
      this.prisma.enrollmentToken.updateMany({ where: { assignToUserId: userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.log({
      category: 'USER_ACTION',
      action: 'privacy.user.erase',
      resourceType: 'User',
      resourceId: userId,
      // The audit trail must not bring the erased name back: record only the id.
      after: { erased: true, signInsDeleted: signIns.count, sessionsDeleted: sessions.count },
      metadata: requestId ? { requestId } : undefined,
    });
    return { erased: true, signInsDeleted: signIns.count, sessionsDeleted: sessions.count };
  }

  // ── Admin: breach register ──

  async listBreaches() {
    const rows = await this.prisma.dataBreach.findMany({
      orderBy: [{ status: 'asc' }, { discoveredAt: 'desc' }],
      include: { reportedBy: { select: { id: true, displayName: true } } },
      take: 200,
    });
    const now = new Date();
    return rows.map((b) => ({ ...b, boardDeadline: boardDeadline(b.discoveredAt), boardNotice: boardNoticeState(b, now) }));
  }

  async createBreach(dto: CreateBreachDto, actor: AuthUser) {
    if (dto.discoveredAt.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException('Discovery time cannot be in the future');
    const b = await this.prisma.dataBreach.create({
      data: {
        title: dto.title.trim(),
        description: dto.description.trim(),
        discoveredAt: dto.discoveredAt,
        occurredAt: dto.occurredAt ?? null,
        dataCategories: [...new Set((dto.dataCategories ?? []).map((c) => c.trim()).filter(Boolean))],
        affectedCount: dto.affectedCount ?? null,
        reportedById: actor.id,
      },
    });
    await this.audit.log({
      category: 'SECURITY',
      action: 'privacy.breach.create',
      resourceType: 'DataBreach',
      resourceId: b.id,
      after: { title: b.title, discoveredAt: b.discoveredAt, affectedCount: b.affectedCount },
    });
    return { ...b, boardDeadline: boardDeadline(b.discoveredAt), boardNotice: boardNoticeState(b) };
  }

  async updateBreach(id: string, dto: UpdateBreachDto) {
    const cur = await this.prisma.dataBreach.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Breach not found');
    const data: Prisma.DataBreachUpdateInput = {};
    if (dto.title !== undefined) data.title = dto.title.trim();
    if (dto.description !== undefined) data.description = dto.description.trim();
    if (dto.occurredAt !== undefined) data.occurredAt = dto.occurredAt;
    if (dto.dataCategories !== undefined) data.dataCategories = [...new Set(dto.dataCategories.map((c) => c.trim()).filter(Boolean))];
    if (dto.affectedCount !== undefined) data.affectedCount = dto.affectedCount;
    if (dto.status !== undefined) data.status = dto.status;
    if (dto.actionsTaken !== undefined) data.actionsTaken = dto.actionsTaken.trim();
    if (dto.boardNotifiedAt !== undefined) data.boardNotifiedAt = dto.boardNotifiedAt;
    if (dto.principalsNotifiedAt !== undefined) data.principalsNotifiedAt = dto.principalsNotifiedAt;
    if (dto.status === 'CLOSED' && !(dto.boardNotifiedAt ?? cur.boardNotifiedAt)) {
      throw new BadRequestException('Record when the Data Protection Board was informed before closing the breach');
    }
    const b = await this.prisma.dataBreach.update({ where: { id }, data });
    await this.audit.log({
      category: 'SECURITY',
      action: 'privacy.breach.update',
      resourceType: 'DataBreach',
      resourceId: id,
      before: { status: cur.status, boardNotifiedAt: cur.boardNotifiedAt, principalsNotifiedAt: cur.principalsNotifiedAt },
      after: { status: b.status, boardNotifiedAt: b.boardNotifiedAt, principalsNotifiedAt: b.principalsNotifiedAt },
    });
    return { ...b, boardDeadline: boardDeadline(b.discoveredAt), boardNotice: boardNoticeState(b) };
  }

  // ── Summary for the page tiles ──

  async summary() {
    const now = new Date();
    const [open, overdue, closed30, breachesOpen, breachesUnreported, notice, activeEmployees, settings] = await Promise.all([
      this.prisma.privacyRequest.count({ where: { status: { in: [...OPEN_STATUSES] } } }),
      this.prisma.privacyRequest.count({ where: { status: { in: [...OPEN_STATUSES] }, dueAt: { lt: now } } }),
      this.prisma.privacyRequest.count({ where: { closedAt: { gte: new Date(now.getTime() - 30 * DAY_MS) } } }),
      this.prisma.dataBreach.count({ where: { status: { not: 'CLOSED' } } }),
      this.prisma.dataBreach.count({ where: { boardNotifiedAt: null } }),
      this.prisma.monitoringNotice.findFirst({ orderBy: { version: 'desc' }, select: { version: true } }),
      this.prisma.user.count({ where: { isActive: true } }),
      this.settings(),
    ]);
    const signedCurrent = notice
      ? await this.prisma.policyAcknowledgement.count({ where: { noticeVersion: notice.version, user: { isActive: true } } })
      : 0;
    return {
      requests: { open, overdue, closedLast30Days: closed30 },
      breaches: { open: breachesOpen, boardNotNotified: breachesUnreported },
      consent: { noticeVersion: notice?.version ?? null, activeUsers: activeEmployees, signedCurrent },
      grievanceOfficerSet: !!(settings.grievanceOfficer.name && settings.grievanceOfficer.email),
      retention: settings.retention,
    };
  }

  // ── Scheduled retention ──

  async applyRetention(now = new Date()) {
    const { retention } = await this.settings();
    const result = { loginHistory: 0, usbEvents: 0, closedRequests: 0 };
    const login = retentionCutoff(retention.loginHistoryDays, now);
    if (login) result.loginHistory = (await this.prisma.loginHistory.deleteMany({ where: { occurredAt: { lt: login } } })).count;
    const usb = retentionCutoff(retention.usbEventDays, now);
    if (usb) result.usbEvents = (await this.prisma.usbEvent.deleteMany({ where: { occurredAt: { lt: usb } } })).count;
    const reqs = retentionCutoff(retention.closedRequestDays, now);
    if (reqs) {
      result.closedRequests = (
        await this.prisma.privacyRequest.deleteMany({ where: { status: { notIn: [...OPEN_STATUSES] }, closedAt: { lt: reqs } } })
      ).count;
    }
    if (result.loginHistory || result.usbEvents || result.closedRequests) {
      await this.audit.log({
        category: 'SYSTEM',
        action: 'privacy.retention.purge',
        actorType: 'SYSTEM',
        actorId: null,
        actorName: 'scheduler',
        after: { ...result, retention },
      });
      this.logger.log(`Retention purge: ${JSON.stringify(result)}`);
    }
    return result;
  }
}
