import type {
  ManualUnderwritingWorkorder,
  RequiredDocument,
  UnderwritingDecision,
} from './types';
import { generateId, now, addDays, recordAuditTrail } from '../../common';

const workorderStore: Map<string, ManualUnderwritingWorkorder> = new Map();

export type CreateWorkorderReason =
  | 'HIGH_SUM_INSURED'
  | 'HEALTH_RISK'
  | 'FINANCIAL_REVIEW'
  | 'OCCUPATION_RISK'
  | 'PAST_DECLINE_HISTORY'
  | 'MANUAL_REQUEST'
  | 'SYSTEM_AUTO_TRIGGER'
  | 'COMPLIANCE_REVIEW';

const WORKORDER_REASON_DESCRIPTIONS: Record<CreateWorkorderReason, string> = {
  HIGH_SUM_INSURED: '高额保单财务核保',
  HEALTH_RISK: '健康风险需人工评估',
  FINANCIAL_REVIEW: '财务状况核查',
  OCCUPATION_RISK: '高风险职业核保',
  PAST_DECLINE_HISTORY: '过往拒保/异常承保史',
  MANUAL_REQUEST: '人工发起复核',
  SYSTEM_AUTO_TRIGGER: '系统规则触发',
  COMPLIANCE_REVIEW: '合规审查',
};

const WORKORDER_TYPE_MAP: Record<CreateWorkorderReason, ManualUnderwritingWorkorder['workorderType']> = {
  HIGH_SUM_INSURED: 'FINANCIAL_REVIEW',
  HEALTH_RISK: 'UNDERWRITING_REVIEW',
  FINANCIAL_REVIEW: 'FINANCIAL_REVIEW',
  OCCUPATION_RISK: 'UNDERWRITING_REVIEW',
  PAST_DECLINE_HISTORY: 'UNDERWRITING_REVIEW',
  MANUAL_REQUEST: 'UNDERWRITING_REVIEW',
  SYSTEM_AUTO_TRIGGER: 'UNDERWRITING_REVIEW',
  COMPLIANCE_REVIEW: 'DOCUMENT_VERIFICATION',
};

const SLA_HOURS: Record<ManualUnderwritingWorkorder['priority'], number> = {
  LOW: 120,
  NORMAL: 72,
  HIGH: 48,
  URGENT: 24,
};

export interface CreateWorkorderParams {
  policyApplicationId: string;
  insuredName: string;
  productName: string;
  sumInsured: number;
  reasons: CreateWorkorderReason[];
  requiredDocuments: RequiredDocument[];
  source: ManualUnderwritingWorkorder['source'];
  priority?: ManualUnderwritingWorkorder['priority'];
  createdBy: string;
  createdByName: string;
}

export function createManualWorkorder(
  params: CreateWorkorderParams
): ManualUnderwritingWorkorder {
  const reasons = params.reasons.length > 0 ? params.reasons : ['SYSTEM_AUTO_TRIGGER'];
  const primaryType = reasons.some(r => r === 'HIGH_SUM_INSURED' || r === 'FINANCIAL_REVIEW')
    ? 'FINANCIAL_REVIEW'
    : reasons.some(r => r === 'COMPLIANCE_REVIEW')
      ? 'DOCUMENT_VERIFICATION'
      : 'UNDERWRITING_REVIEW';

  const priority: ManualUnderwritingWorkorder['priority'] =
    params.priority ??
    (reasons.includes('HIGH_SUM_INSURED') && params.sumInsured >= 5000000 ? 'URGENT'
     : reasons.includes('HEALTH_RISK') ? 'HIGH'
     : reasons.includes('PAST_DECLINE_HISTORY') ? 'HIGH'
     : 'NORMAL');

  const slaDeadline = addDays(now(), Math.ceil(SLA_HOURS[priority] / 24));
  const workorderNumber = generateId('MUWO-');

  const workorder: ManualUnderwritingWorkorder = {
    id: generateId('MWO-'),
    workorderNumber,
    workorderType: primaryType,
    source: params.source,
    priority,
    status: 'NEW',
    policyApplicationId: params.policyApplicationId,
    insuredName: params.insuredName,
    productName: params.productName,
    sumInsured: params.sumInsured,
    slaDeadline,
    reviewReasons: reasons.map(r => WORKORDER_REASON_DESCRIPTIONS[r as keyof typeof WORKORDER_REASON_DESCRIPTIONS]),
    requiredDocuments: params.requiredDocuments,
    uploadedDocumentIds: [],
    reviewNotes: [],
    escalationLevel: 0,
    createdAt: now(),
    updatedAt: now(),
    createdBy: params.createdBy,
  };

  workorderStore.set(workorder.id, workorder);
  recordAuditTrail(workorder.id, {
    operationType: 'MANUAL_WORKORDER_CREATE',
    operatorId: params.createdBy,
    operatorName: params.createdByName,
    afterSnapshot: JSON.parse(JSON.stringify(workorder)),
    changeReason: reasons.map(r => WORKORDER_REASON_DESCRIPTIONS[r as keyof typeof WORKORDER_REASON_DESCRIPTIONS]).join('；'),
  });

  return workorder;
}

export function claimWorkorder(
  workorderId: string,
  claimerId: string,
  claimerName: string
): ManualUnderwritingWorkorder {
  const wo = requireWorkorder(workorderId);
  if (wo.status !== 'NEW') {
    throw new Error(`工单状态不允许领取: 当前状态=${wo.status}`);
  }
  wo.status = 'CLAIMED';
  wo.claimedBy = claimerId;
  wo.claimedByName = claimerName;
  wo.claimedAt = now();
  wo.assignedTo = claimerId;
  wo.assignedToName = claimerName;
  wo.assignedAt = now();
  wo.updatedAt = now();
  addReviewNote(wo, claimerId, claimerName, `核保员[${claimerName}]领取工单，开始处理`);
  recordAuditTrail(wo.id, {
    operationType: 'MANUAL_WORKORDER_CLAIM',
    operatorId: claimerId,
    operatorName: claimerName,
    afterSnapshot: JSON.parse(JSON.stringify(wo)),
    changeReason: '领取工单',
  });
  return wo;
}

export function updateWorkorderStatus(
  workorderId: string,
  newStatus: ManualUnderwritingWorkorder['status'],
  operatorId: string,
  operatorName: string,
  note?: string
): ManualUnderwritingWorkorder {
  const wo = requireWorkorder(workorderId);
  const validTransitions: Record<ManualUnderwritingWorkorder['status'], ManualUnderwritingWorkorder['status'][]> = {
    NEW: ['CLAIMED', 'CLOSED'],
    CLAIMED: ['IN_PROGRESS', 'PENDING_DOCS', 'CLOSED'],
    IN_PROGRESS: ['PENDING_DOCS', 'AWAITING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'CLOSED'],
    PENDING_DOCS: ['IN_PROGRESS', 'CLOSED'],
    AWAITING_APPROVAL: ['APPROVED', 'REJECTED', 'RETURNED', 'IN_PROGRESS', 'CLOSED'],
    APPROVED: ['CLOSED'],
    REJECTED: ['CLOSED'],
    RETURNED: ['IN_PROGRESS', 'CLOSED'],
    CLOSED: [],
  };
  const allowed = validTransitions[wo.status] ?? [];
  if (!allowed.includes(newStatus)) {
    throw new Error(`状态流转非法: ${wo.status} → ${newStatus}`);
  }
  const before = JSON.parse(JSON.stringify(wo));
  wo.status = newStatus;
  wo.updatedAt = now();
  if (newStatus === 'CLOSED') {
    wo.completedAt = now();
  }
  if (note) {
    addReviewNote(wo, operatorId, operatorName, note);
  }
  recordAuditTrail(wo.id, {
    operationType: `MANUAL_WORKORDER_STATUS_${newStatus}`,
    operatorId,
    operatorName,
    beforeSnapshot: before,
    afterSnapshot: JSON.parse(JSON.stringify(wo)),
    changeReason: note ?? `状态更新: ${wo.status} → ${newStatus}`,
  });
  return wo;
}

export function addReviewNote(
  wo: ManualUnderwritingWorkorder,
  authorId: string,
  authorName: string,
  content: string,
  decisionSuggestion?: string
): void {
  wo.reviewNotes.push({
    noteId: generateId('NOTE-'),
    author: authorName,
    content,
    createdAt: now(),
    decisionSuggestion,
  });
}

export function submitManualDecision(
  workorderId: string,
  decision: {
    finalApproval: UnderwritingDecision['finalApproval'];
    loadingPercent: number;
    excludedCoverageCodes: string[];
    decisionComment: string;
  },
  approverId: string,
  approverName: string
): ManualUnderwritingWorkorder {
  const wo = requireWorkorder(workorderId);
  if (!['IN_PROGRESS', 'PENDING_DOCS', 'AWAITING_APPROVAL'].includes(wo.status)) {
    throw new Error(`当前状态不允许提交决策: ${wo.status}`);
  }
  const before = JSON.parse(JSON.stringify(wo));
  wo.decision = {
    ...decision,
    approvedAt: now(),
    approvedBy: approverId,
    approvedByName: approverName,
  };
  const targetStatus: ManualUnderwritingWorkorder['status'] =
    decision.finalApproval === 'DECLINED' ? 'REJECTED' :
    decision.finalApproval === 'STANDARD' || decision.finalApproval?.startsWith('SUBSTANDARD') ||
    decision.finalApproval === 'RATED_UP' || decision.finalApproval === 'EXCLUSION'
      ? 'APPROVED' : 'AWAITING_APPROVAL';
  wo.status = targetStatus;
  wo.updatedAt = now();
  addReviewNote(
    wo,
    approverId,
    approverName,
    `决策提交：${decision.finalApproval}，加费${(decision.loadingPercent * 100).toFixed(0)}%，${decision.excludedCoverageCodes.length > 0 ? '除外责任：' + decision.excludedCoverageCodes.join('、') : '无除外责任'}。备注：${decision.decisionComment}`,
    decision.finalApproval
  );
  recordAuditTrail(wo.id, {
    operationType: 'MANUAL_WORKORDER_DECISION',
    operatorId: approverId,
    operatorName: approverName,
    beforeSnapshot: before,
    afterSnapshot: JSON.parse(JSON.stringify(wo)),
    changeReason: decision.decisionComment,
  });
  return wo;
}

export function escalateWorkorder(
  workorderId: string,
  escalatorId: string,
  escalatorName: string,
  reason: string
): ManualUnderwritingWorkorder {
  const wo = requireWorkorder(workorderId);
  if (wo.escalationLevel >= 3) {
    throw new Error('已达最高升级级别（3级-总公司核保委员会）');
  }
  const before = JSON.parse(JSON.stringify(wo));
  wo.escalationLevel = (wo.escalationLevel + 1) as 0 | 1 | 2 | 3;
  const levels = ['分支公司核保员', '分公司核保主管', '总公司资深核保师', '总公司核保委员会'];
  wo.updatedAt = now();
  addReviewNote(
    wo,
    escalatorId,
    escalatorName,
    `工单升级：${levels[wo.escalationLevel - 1]} → ${levels[wo.escalationLevel]}，升级原因：${reason}`
  );
  recordAuditTrail(wo.id, {
    operationType: `MANUAL_WORKORDER_ESCALATE_L${wo.escalationLevel}`,
    operatorId: escalatorId,
    operatorName: escalatorName,
    beforeSnapshot: before,
    afterSnapshot: JSON.parse(JSON.stringify(wo)),
    changeReason: reason,
  });
  return wo;
}

export function getWorkorder(id: string): ManualUnderwritingWorkorder | undefined {
  return workorderStore.get(id);
}

export function listWorkorders(
  filters?: {
    status?: ManualUnderwritingWorkorder['status'];
    assignedTo?: string;
    policyApplicationId?: string;
  }
): ManualUnderwritingWorkorder[] {
  let result = Array.from(workorderStore.values());
  if (filters?.status) result = result.filter(w => w.status === filters.status);
  if (filters?.assignedTo) result = result.filter(w => w.assignedTo === filters.assignedTo);
  if (filters?.policyApplicationId) result = result.filter(w => w.policyApplicationId === filters.policyApplicationId);
  return result;
}

function requireWorkorder(id: string): ManualUnderwritingWorkorder {
  const wo = workorderStore.get(id);
  if (!wo) throw new Error(`工单不存在: ${id}`);
  return wo;
}

export { WORKORDER_REASON_DESCRIPTIONS };
