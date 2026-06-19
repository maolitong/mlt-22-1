import type { Policy, PolicyStatus, PolicyStatusTransition } from './types';
import { now, recordAuditTrail, type ID } from '../../common';

const STATUS_TRANSITION_MAP: Record<
  PolicyStatus,
  { to: PolicyStatus; transition: PolicyStatusTransition; allowed: boolean }[]
> = {
  PENDING_ISSUANCE: [
    { to: 'AWAITING_PAYMENT', transition: 'ISSUE', allowed: true },
    { to: 'CANCELLED', transition: 'CANCEL', allowed: true },
  ],
  AWAITING_PAYMENT: [
    { to: 'IN_FORCE', transition: 'RECEIVE_PREMIUM', allowed: true },
    { to: 'CANCELLED', transition: 'CANCEL', allowed: true },
  ],
  IN_FORCE: [
    { to: 'GRACE_PERIOD', transition: 'ENTER_GRACE', allowed: true },
    { to: 'SURRENDERED', transition: 'SURRENDER', allowed: true },
    { to: 'PAID_UP', transition: 'SURRENDER', allowed: true },
    { to: 'MATURED', transition: 'MATURE', allowed: true },
    { to: 'DEATH_CLAIMED', transition: 'PAY_DEATH_CLAIM', allowed: true },
  ],
  GRACE_PERIOD: [
    { to: 'IN_FORCE', transition: 'RECEIVE_PREMIUM', allowed: true },
    { to: 'LAPSED', transition: 'LAPSE', allowed: true },
    { to: 'SURRENDERED', transition: 'SURRENDER', allowed: true },
  ],
  LAPSED: [
    { to: 'REINSTATED', transition: 'REINSTATE', allowed: true },
    { to: 'SURRENDERED', transition: 'SURRENDER', allowed: true },
  ],
  REINSTATED: [
    { to: 'IN_FORCE', transition: 'RECEIVE_PREMIUM', allowed: true },
    { to: 'GRACE_PERIOD', transition: 'ENTER_GRACE', allowed: true },
    { to: 'SURRENDERED', transition: 'SURRENDER', allowed: true },
  ],
  SURRENDERED: [],
  PAID_UP: [
    { to: 'MATURED', transition: 'MATURE', allowed: true },
    { to: 'DEATH_CLAIMED', transition: 'PAY_DEATH_CLAIM', allowed: true },
    { to: 'SURRENDERED', transition: 'SURRENDER', allowed: true },
  ],
  MATURED: [],
  DEATH_CLAIMED: [],
  CANCELLED: [],
};

export const STATUS_DISPLAY_NAMES: Record<PolicyStatus, string> = {
  PENDING_ISSUANCE: '待签发',
  AWAITING_PAYMENT: '待缴费',
  IN_FORCE: '有效',
  GRACE_PERIOD: '宽限期',
  LAPSED: '失效',
  REINSTATED: '复效中',
  SURRENDERED: '已退保',
  PAID_UP: '缴清',
  MATURED: '满期',
  DEATH_CLAIMED: '已理赔身故',
  CANCELLED: '已取消',
};

export const TRANSITION_DISPLAY_NAMES: Record<PolicyStatusTransition | 'INIT', string> = {
  INIT: '初始化',
  ISSUE: '保单签发',
  RECEIVE_PREMIUM: '收取保费',
  ENTER_GRACE: '进入宽限期',
  LAPSE: '保单失效',
  REINSTATE: '保单复效',
  SURRENDER: '办理退保',
  MATURE: '保单满期',
  PAY_DEATH_CLAIM: '身故理赔结案',
  CANCEL: '取消投保',
};

export function canTransition(
  currentStatus: PolicyStatus,
  transition: PolicyStatusTransition
): { allowed: boolean; targetStatus?: PolicyStatus } {
  const valid = STATUS_TRANSITION_MAP[currentStatus] ?? [];
  const match = valid.find(t => t.transition === transition);
  if (!match) return { allowed: false };
  return { allowed: match.allowed, targetStatus: match.to };
}

export function transitionPolicyStatus(
  policy: Policy,
  transition: PolicyStatusTransition,
  operatorId: ID,
  operatorName: string,
  remarks?: string,
  effectiveAtOverride?: string
): Policy {
  const fromStatus = policy.policyStatus;
  const result = canTransition(fromStatus, transition);
  if (!result.allowed) {
    throw new Error(
      `状态流转非法: [${STATUS_DISPLAY_NAMES[fromStatus]}(${fromStatus})] ` +
      `不允许执行操作 [${TRANSITION_DISPLAY_NAMES[transition] ?? transition}]. ` +
      `允许的操作: ${(STATUS_TRANSITION_MAP[fromStatus] ?? [])
        .map(t => `${TRANSITION_DISPLAY_NAMES[t.transition]}→${STATUS_DISPLAY_NAMES[t.to]}`)
        .join('、')}`
    );
  }

  const toStatus = result.targetStatus!;
  const effectiveAt = effectiveAtOverride ?? now();

  policy.policyStatus = toStatus;
  policy.updatedAt = effectiveAt;
  policy.statusHistory.push({
    status: toStatus,
    transition,
    fromStatus,
    effectiveAt,
    operatorId,
    operatorName,
    remarks,
  });

  recordAuditTrail(policy.id, {
    operationType: `POLICY_STATUS_${transition}`,
    operatorId,
    operatorName,
    afterSnapshot: JSON.parse(JSON.stringify(policy)),
    changeReason: remarks ?? `状态变更: ${STATUS_DISPLAY_NAMES[fromStatus]} → ${STATUS_DISPLAY_NAMES[toStatus]}`,
  });

  return policy;
}

export function getCurrentStatusRemarks(policy: Policy): {
  current: string;
  history: string[];
} {
  const latest = policy.statusHistory[policy.statusHistory.length - 1];
  const current = `${STATUS_DISPLAY_NAMES[policy.policyStatus]}（${TRANSITION_DISPLAY_NAMES[latest?.transition ?? 'INIT']}，` +
    `操作人: ${latest?.operatorName ?? '系统'}，时间: ${latest?.effectiveAt ?? policy.createdAt}）`;
  const history = policy.statusHistory.map(h =>
    `[${h.effectiveAt}] ${h.fromStatus ? `${STATUS_DISPLAY_NAMES[h.fromStatus]} → ` : ''}${STATUS_DISPLAY_NAMES[h.status]} ` +
    `(${TRANSITION_DISPLAY_NAMES[h.transition] ?? h.transition}) - ${h.operatorName}${h.remarks ? ': ' + h.remarks : ''}`
  );
  return { current, history };
}
