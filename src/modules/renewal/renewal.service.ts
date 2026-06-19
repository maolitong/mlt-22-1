import type { Policy } from '../policy-ledger';
import type {
  RenewalNotification,
  AutoPremiumLoanRecord,
} from './types';
import { addDays, now, type DateTime, type Money, type ID } from '../../common';
import { transitionPolicyStatus } from '../policy-ledger';

const notificationStore: Map<string, RenewalNotification> = new Map();
const autoLoanStore: Map<string, AutoPremiumLoanRecord[]> = new Map();

export function applyRenewalResults(
  policy: Policy,
  results: {
    newPremiumScheduleStatus?: string;
    newPolicyStatus?: string;
    newLastPaidDate?: DateTime;
    newNextDueDate?: DateTime;
    newOutstandingLoan?: Money;
  },
  operatorId: ID,
  operatorName: string
): Policy {
  if (results.newPremiumScheduleStatus) {
    const idx = policy.premiumSchedule.findIndex(s => s.paymentStatus !== 'PAID' && s.paymentStatus !== 'OVERDUE');
    if (idx >= 0) {
      policy.premiumSchedule[idx].paymentStatus = results.newPremiumScheduleStatus as any;
      if (results.newPremiumScheduleStatus === 'PAID') {
        policy.premiumSchedule[idx].paidAt = results.newLastPaidDate;
        policy.premiumSchedule[idx].paymentMethod = 'AUTO_DEBIT';
        policy.premiumSchedule[idx].paymentTransactionId = `TXN-${Date.now()}-${idx}`;
        policy.totalPremiumsPaid += policy.premiumSchedule[idx].annualPremium;
        policy.currentPolicyYear = policy.premiumSchedule[idx].policyYear;
        if (idx + 1 < policy.premiumSchedule.length) {
          policy.nextPremiumDueDate = policy.premiumSchedule[idx + 1].dueDate;
        }
      }
    }
  }

  if (results.newLastPaidDate) {
    policy.lastPremiumPaidDate = results.newLastPaidDate;
  }

  if (results.newOutstandingLoan !== undefined) {
    policy.outstandingLoanAmount = results.newOutstandingLoan;
  }

  if (results.newPolicyStatus) {
    const statusMap: Record<string, any> = {
      LAPSED: 'LAPSE',
      GRACE_PERIOD: 'ENTER_GRACE',
    };
    const transition = statusMap[results.newPolicyStatus];
    if (transition && (policy.policyStatus === 'IN_FORCE' || policy.policyStatus === 'GRACE_PERIOD')) {
      try {
        transitionPolicyStatus(
          policy,
          transition,
          operatorId,
          operatorName,
          '续期批处理自动状态变更'
        );
      } catch (_e) {
        policy.policyStatus = results.newPolicyStatus as any;
      }
    } else {
      policy.policyStatus = results.newPolicyStatus as any;
    }
  }

  return policy;
}

export function storeNotifications(notifications: RenewalNotification[]): void {
  for (const n of notifications) {
    notificationStore.set(n.id, n);
  }
}

export function storeAutoLoanRecord(policyId: ID, record: AutoPremiumLoanRecord): void {
  if (!autoLoanStore.has(policyId)) {
    autoLoanStore.set(policyId, []);
  }
  autoLoanStore.get(policyId)!.push(record);
}

export function getPolicyAutoLoans(policyId: ID): AutoPremiumLoanRecord[] {
  return autoLoanStore.get(policyId) ?? [];
}

export function getPolicyNotifications(policyId: ID): RenewalNotification[] {
  return Array.from(notificationStore.values()).filter(n => n.policyId === policyId);
}

export function buildRenewalScanList(
  allPolicies: Policy[],
  scanDate: DateTime = now(),
  lookAheadDays: number = 30
): Policy[] {
  const scanEnd = addDays(scanDate, lookAheadDays);
  return allPolicies.filter(p => {
    if (!['IN_FORCE', 'GRACE_PERIOD'].includes(p.policyStatus)) return false;
    const dueDate = p.nextPremiumDueDate
      ? new Date(p.nextPremiumDueDate)
      : null;
    if (!dueDate) return false;
    const graceExtra = p.policyStatus === 'GRACE_PERIOD' ? p.gracePeriodDays : 0;
    const effectiveEnd = new Date(scanEnd);
    effectiveEnd.setDate(effectiveEnd.getDate() + graceExtra);
    return dueDate <= effectiveEnd && dueDate >= new Date(addDays(scanDate, -90));
  });
}
