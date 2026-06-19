import { v4 as uuidv4 } from 'uuid';
import type { AuditTrail, ID, DateTime } from './types';

const auditLogs: Map<string, AuditTrail[]> = new Map();

export function generateId(prefix = ''): ID {
  return `${prefix}${uuidv4().replace(/-/g, '').toUpperCase()}`;
}

export function now(): DateTime {
  return new Date().toISOString();
}

export function addDays(base: DateTime, days: number): DateTime {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

export function addMonths(base: DateTime, months: number): DateTime {
  const d = new Date(base);
  d.setMonth(d.getMonth() + months);
  return d.toISOString();
}

export function addYears(base: DateTime, years: number): DateTime {
  const d = new Date(base);
  d.setFullYear(d.getFullYear() + years);
  return d.toISOString();
}

export function calculateAge(birthDate: DateTime, asOf: DateTime = now()): number {
  const birth = new Date(birthDate);
  const asOfDate = new Date(asOf);
  let age = asOfDate.getFullYear() - birth.getFullYear();
  const monthDiff = asOfDate.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && asOfDate.getDate() < birth.getDate())) {
    age--;
  }
  return age;
}

export function recordAuditTrail(
  entityId: ID,
  trail: Omit<AuditTrail, 'operatedAt' | 'traceId'>
): AuditTrail {
  const fullTrail: AuditTrail = {
    ...trail,
    operatedAt: now(),
    traceId: generateId('TRACE-'),
  };
  if (!auditLogs.has(entityId)) {
    auditLogs.set(entityId, []);
  }
  auditLogs.get(entityId)!.push(fullTrail);
  return fullTrail;
}

export function getAuditTrails(entityId: ID): AuditTrail[] {
  return auditLogs.get(entityId) ?? [];
}

export class AuditTrailMixin {
  recordAudit(
    operatorId: ID,
    operatorName: string,
    operationType: string,
    afterSnapshot: Record<string, any>,
    beforeSnapshot?: Record<string, any>,
    changeReason?: string
  ): AuditTrail {
    return recordAuditTrail((this as any).id, {
      operationType,
      operatorId,
      operatorName,
      afterSnapshot,
      beforeSnapshot,
      changeReason,
    });
  }

  getHistory(): AuditTrail[] {
    return getAuditTrails((this as any).id);
  }
}
