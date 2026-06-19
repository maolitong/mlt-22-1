import type {
  EndorsementApplication,
  EndorsementStatus,
  EndorsementType,
  SumInsuredChange,
  RiderChange,
  BeneficiaryChange,
  SurrenderDetails,
  ReinstatementDetails,
  ReinstatementAssessment,
  SurrenderQuote,
} from './types';
import type { Policy, AddBeneficiaryParams, Beneficiary } from '../policy-ledger';
import type { Product } from '../product-config';
import {
  generateId,
  now,
  addDays,
  recordAuditTrail,
  calculateAge,
  type ID,
  type Money,
  type DateTime,
  type Person,
} from '../../common';
import {
  calculateSurrenderValue,
  getPolicyLedger,
  createLedgerEntry,
} from '../policy-ledger';
import {
  transitionPolicyStatus,
} from '../policy-ledger';

const endorsementStore: Map<string, EndorsementApplication> = new Map();
const policyEndorsementIndex: Map<string, string[]> = new Map();

export function createEndorsement(params: {
  policy: Policy;
  endorsementType: EndorsementType;
  effectiveDate?: DateTime;
  changes: EndorsementApplication['changes'];
  applicantName: string;
  applicantIdNumber: string;
  createdBy: string;
  operatorName: string;
  remarks?: string;
  processingFee?: Money;
}): EndorsementApplication {
  const endorsementNumber = generateId('EN');
  const totalPremiumAdjustment = params.changes.reduce(
    (sum, c) => sum + (c.premiumImpact ?? 0),
    0
  );
  const endorsement: EndorsementApplication = {
    id: generateId('END-'),
    endorsementNumber,
    policyId: params.policy.id,
    policyNumber: params.policy.policyNumber,
    endorsementType: params.endorsementType,
    status: 'DRAFT',
    applicantName: params.applicantName,
    applicantIdNumber: params.applicantIdNumber,
    requestedAt: now(),
    effectiveDate: params.effectiveDate ?? now(),
    changes: params.changes,
    totalPremiumAdjustment: Math.round(totalPremiumAdjustment * 100) / 100,
    refundAmount: totalPremiumAdjustment < 0 ? -totalPremiumAdjustment : 0,
    additionalPremium: totalPremiumAdjustment > 0 ? totalPremiumAdjustment : 0,
    complianceCheckPassed: false,
    approvalChain: [],
    signedBy: { applicant: false, insured: false, agent: true, agentCode: params.policy.agentCode },
    processingFee: params.processingFee ?? 0,
    remarks: params.remarks,
    ruleSetId: params.policy.ruleSetId,
    ruleSetVersion: params.policy.ruleSetVersion,
    boundAt: now(),
    boundBy: params.createdBy,
    createdAt: now(),
    updatedAt: now(),
    createdBy: params.createdBy,
  };
  endorsementStore.set(endorsement.id, endorsement);
  const idxKey = params.policy.id;
  if (!policyEndorsementIndex.has(idxKey)) policyEndorsementIndex.set(idxKey, []);
  policyEndorsementIndex.get(idxKey)!.push(endorsement.id);
  recordAuditTrail(endorsement.id, {
    operationType: 'ENDORSEMENT_CREATE',
    operatorId: params.createdBy,
    operatorName: params.operatorName,
    afterSnapshot: JSON.parse(JSON.stringify(endorsement)),
    changeReason: params.remarks ?? `创建批单：${ENDORSEMENT_TYPE_NAMES[params.endorsementType]}`,
  });
  return endorsement;
}

export function buildSumInsuredChange(params: {
  policy: Policy;
  newSumInsured: Money;
  product: Product;
  createdBy: string;
}): SumInsuredChange {
  const oldSum = params.policy.sumInsured;
  const newSum = params.newSumInsured;
  const delta = newSum - oldSum;
  const deltaType: 'INCREASE' | 'DECREASE' = delta >= 0 ? 'INCREASE' : 'DECREASE';
  const premiumRate = params.policy.annualPremium / Math.max(oldSum, 1);
  const newAnnual = Math.round(newSum * premiumRate * 100) / 100;
  const premiumAdj = newAnnual - params.policy.annualPremium;
  const requiresUw = delta > 0;
  return {
    fieldChanged: 'sumInsured',
    oldValue: oldSum,
    newValue: newSum,
    description: `${deltaType === 'INCREASE' ? '保额增加' : '保额减少'}：${oldSum.toLocaleString()}元 → ${newSum.toLocaleString()}元`,
    deltaAmount: Math.abs(delta),
    deltaType,
    newAnnualPremium: newAnnual,
    premiumAdjustment: premiumAdj,
    premiumImpact: premiumAdj,
    affectedCoverageIds: params.policy.coverageInstances.map(c => c.coverageId),
    requiresUnderwriting: requiresUw,
  };
}

export function buildBeneficiaryChange(params: {
  policy: Policy;
  newBeneficiaries: AddBeneficiaryParams[];
  createdBy: string;
}): BeneficiaryChange {
  const oldBens = params.policy.beneficiaries;
  const newIds = new Set(params.newBeneficiaries.map(b => b.person.idNumber));
  const added = params.newBeneficiaries.filter(
    b => !oldBens.some(o => o.person.idNumber === b.person.idNumber)
  );
  const removed = oldBens.filter(o => !params.newBeneficiaries.some(n => n.person.idNumber === o.person.idNumber));
  const shareAdj = params.newBeneficiaries
    .map(n => {
      const old = oldBens.find(o => o.person.idNumber === n.person.idNumber);
      if (old && old.sharePercent !== n.sharePercent) {
        return { beneficiaryId: old.id, oldShare: old.sharePercent, newShare: n.sharePercent };
      }
      return null;
    })
    .filter(Boolean) as any[];
  const irrevocableChanged = oldBens.some(b => b.beneficiaryType === 'IRREVOCABLE') ||
    params.newBeneficiaries.some(b => b.beneficiaryType === 'IRREVOCABLE');
  const currentTime = now();
  const newBensWithIds: Beneficiary[] = params.newBeneficiaries.map(b => ({
    ...b,
    id: generateId('BEN-'),
    policyId: params.policy.id,
    createdAt: currentTime,
    updatedAt: currentTime,
    createdBy: params.createdBy,
    isTrust: b.isTrust ?? false,
  }));
  return {
    fieldChanged: 'beneficiaries',
    oldValue: JSON.parse(JSON.stringify(oldBens)),
    newValue: newBensWithIds,
    description: `受益人变更：原有${oldBens.length}人 → 新${params.newBeneficiaries.length}人，新增${added.length}人，移除${removed.length}人`,
    addedBeneficiaries: added.map(b => ({ person: b.person, sharePercent: b.sharePercent })),
    removedBeneficiaryIds: removed.map(r => r.id),
    shareAdjustments: shareAdj,
    requiresIrrevocableConsent: irrevocableChanged,
    premiumImpact: 0,
  };
}

export function buildSurrenderDetails(params: {
  policy: Policy;
  product: Product;
  surrenderType: 'FULL' | 'PARTIAL';
  partialAmount?: Money;
  paymentMethod: SurrenderDetails['paymentMethod'];
  bankAccountLast4?: string;
  createdBy: string;
}): { details: SurrenderDetails; quote: SurrenderQuote } {
  const calc = calculateSurrenderValue(params.policy, params.product);
  const grossCashValue = calc.cashValue;
  const penaltyAmount = calc.penaltyAmount;
  const loanDeducted = params.policy.outstandingLoanAmount;
  const interestDeducted = Math.round(loanDeducted * params.policy.loanInterestRate * 100) / 100;
  let netPayable = calc.netPayable;
  let partialPenalty = 0;
  if (params.surrenderType === 'PARTIAL' && params.partialAmount) {
    const ratio = Math.min(1, params.partialAmount / Math.max(grossCashValue, 1));
    partialPenalty = Math.round(penaltyAmount * ratio * 100) / 100;
    netPayable = Math.max(0, Math.round((params.partialAmount - partialPenalty - loanDeducted * ratio) * 100)) / 100;
  }
  const details: SurrenderDetails = {
    fieldChanged: 'surrender',
    oldValue: { status: params.policy.policyStatus, cashValue: grossCashValue },
    newValue: { status: params.surrenderType === 'FULL' ? 'SURRENDERED' : 'IN_FORCE', cashValue: grossCashValue - (params.partialAmount ?? grossCashValue) },
    surrenderType: params.surrenderType,
    partialAmount: params.partialAmount,
    grossCashValue,
    surrenderPenalty: penaltyAmount,
    penaltyPercent: calc.penaltyPercent,
    outstandingLoanDeducted: loanDeducted,
    interestDeducted,
    netPayable,
    paymentMethod: params.paymentMethod,
    bankAccountLast4: params.bankAccountLast4,
    beneficiarySigned: true,
    premiumImpact: params.surrenderType === 'FULL' ? -params.policy.totalPremiumsPaid * 0.1 : 0,
    description: params.surrenderType === 'FULL'
      ? `退保：退还现金价值${netPayable.toLocaleString()}元`
      : `部分领取：${params.partialAmount?.toLocaleString()}元，手续费${partialPenalty.toLocaleString()}元`,
  };
  const quote: SurrenderQuote = {
    quotedAt: now(),
    policyYear: params.policy.currentPolicyYear,
    grossCashValue,
    surrenderPenaltyPercent: calc.penaltyPercent,
    surrenderPenaltyAmount: penaltyAmount,
    outstandingPrincipal: loanDeducted,
    outstandingInterest: interestDeducted,
    partialWithdrawalPenalty: partialPenalty || undefined,
    processingFee: 10,
    netPayable,
    alternativeOptions: [
      {
        option: '保单贷款',
        description: `可贷现金价值的80%，当前可贷¥${Math.round(grossCashValue * 0.8).toLocaleString()}元，利率${(params.policy.loanInterestRate * 100).toFixed(1)}%`,
        amount: Math.round(grossCashValue * 0.8),
      },
      {
        option: '减额缴清',
        description: '降低保额以趸缴保费方式维持保单有效，无需再缴费',
      },
      {
        option: '展期定期',
        description: '以现金价值作为趸缴保费，购买与原保额相同的定期寿险',
      },
    ],
    warnings: [
      params.surrenderType === 'FULL' ? '退保后保单终止，所有保障失效' : '部分领取后保额相应降低',
      calc.penaltyPercent > 0 ? `当前退保手续费比例${(calc.penaltyPercent * 100).toFixed(0)}%，建议持有至${findNoPenaltyYear(params.product)}年后无手续费` : '退保手续费',
    ],
  };
  return { details, quote };
}

export function assessReinstatement(params: {
  policy: Policy;
  reinstatementDate?: DateTime;
  product: Product;
}): ReinstatementAssessment {
  const asOf = params.reinstatementDate ?? now();
  const lastPaidDate = new Date(params.policy.lastPremiumPaidDate ?? params.policy.effectiveDate);
  const lapsedDays = Math.floor((new Date(asOf).getTime() - new Date(lastPaidDate).getTime()) / (1000 * 60 * 60 * 24));
  const reasons: string[] = [];
  const maxDays = params.product.reinstatementMaxDays;
  let eligible = true;
  if (params.policy.policyStatus !== 'LAPSED') {
    eligible = false;
    reasons.push('保单当前状态不是失效，无需复效');
  }
  if (lapsedDays > maxDays) {
    eligible = false;
    reasons.push(`失效${lapsedDays}天，超过可复效期限${maxDays}天`);
  }
  const backPremiums = params.policy.annualPremium;
  const interestRate = 0.05;
  const interest = Math.round(backPremiums * interestRate * (lapsedDays / 365) * 100) / 100;
  let uwLevel: ReinstatementAssessment['requiredUwLevel'] = 'NONE';
  const requiredDocs: string[] = [];
  if (lapsedDays <= 60) {
    uwLevel = 'SIMPLE_DECLARATION';
    requiredDocs.push('健康声明书');
  } else {
    uwLevel = 'FULL_UW';
    requiredDocs.push('健康声明书', '近3个月体检报告', '人工核保');
  }
  if (!reasons.length && eligible) {
    reasons.push('符合复效条件');
  } else if (!eligible) {
    reasons.push('不符合复效条件');
  }
  return {
    eligible,
    reasons,
    lapsedDays,
    maxAllowedDays: maxDays,
    backPremiumsDue: backPremiums,
    interestDue: interest,
    totalDue: backPremiums + interest,
    requiredUwLevel: uwLevel,
    requiredDocuments: requiredDocs,
  };
}

export function buildReinstatementDetails(params: {
  policy: Policy;
  assessment: ReinstatementAssessment;
  healthDecl: { noNewConditions: boolean; declaredConditions?: string[] };
  createdBy: string;
}): ReinstatementDetails {
  return {
    fieldChanged: 'reinstatement',
    oldValue: { status: params.policy.policyStatus },
    newValue: { status: 'REINSTATED', paid: true },
    description: `保单复效：补缴保费¥${params.assessment.totalDue.toLocaleString()}元，${params.assessment.requiredUwLevel === 'FULL_UW' ? '需人工核保' : '健康声明即可'}`,
    lapsedDate: params.policy.lastPremiumPaidDate ?? params.policy.effectiveDate,
    reinstatementReason: '客户申请恢复保单效力',
    healthDeclaration: {
      noNewConditions: params.healthDecl.noNewConditions,
      declaredConditions: params.healthDecl.declaredConditions,
      signedByApplicant: true,
      signedAt: now(),
    },
    backPremiums: params.assessment.backPremiumsDue,
    backPremiumInterest: params.assessment.interestDue,
    interestRate: 0.05,
    totalAmountDue: params.assessment.totalDue,
    requiredDocuments: params.assessment.requiredDocuments.map(d => ({ docType: d, uploaded: false })),
    underwritingRecheck: params.assessment.requiredUwLevel === 'NONE'
      ? 'NOT_REQUIRED'
      : params.assessment.requiredUwLevel === 'SIMPLE_DECLARATION' ? 'SIMPLE' : 'FULL',
    premiumImpact: 0,
  };
}

export function submitEndorsement(
  endorsementId: ID,
  operatorId: ID,
  operatorName: string
): EndorsementApplication {
  const end = requireEndorsement(endorsementId);
  if (end.status !== 'DRAFT') throw new Error(`批单状态不允许提交: ${end.status}`);
  end.status = 'SUBMITTED';
  end.updatedAt = now();
  recordAuditTrail(end.id, {
    operationType: 'ENDORSEMENT_SUBMIT',
    operatorId,
    operatorName,
    afterSnapshot: JSON.parse(JSON.stringify(end)),
    changeReason: '提交批单审核',
  });
  return end;
}

export function approveEndorsement(
  endorsementId: ID,
  level: number,
  approverId: ID,
  approverName: string,
  approverRole: string,
  comments?: string
): EndorsementApplication {
  const end = requireEndorsement(endorsementId);
  const validFrom = ['SUBMITTED', 'UW_REVIEW_REQUIRED', 'COMPLIANCE_REVIEW'];
  if (!validFrom.includes(end.status)) {
    throw new Error(`状态不允许审批: ${end.status}`);
  }
  end.approvalChain.push({
    level,
    approverRole,
    approverId,
    approverName,
    decision: 'APPROVED',
    decidedAt: now(),
    comments,
  });
  const needsUw = end.changes.some((c: any) => !!c.requiresUnderwriting);
  const maxLevel = needsUw ? 2 : 1;
  if (level >= maxLevel) {
    end.status = 'APPROVED';
    executeEndorsement(end, approverId, approverName);
  } else {
    end.status = needsUw ? 'UW_REVIEW_REQUIRED' : 'COMPLIANCE_REVIEW';
  }
  end.updatedAt = now();
  return end;
}

function executeEndorsement(
  end: EndorsementApplication,
  operatorId: ID,
  operatorName: string
): void {
  end.status = 'EFFECTIVE';
}

export function rejectEndorsement(
  endorsementId: ID,
  approverId: ID,
  approverName: string,
  reason: string
): EndorsementApplication {
  const end = requireEndorsement(endorsementId);
  end.status = 'UW_REJECTED';
  end.rejectionReason = reason;
  end.updatedAt = now();
  recordAuditTrail(end.id, {
    operationType: 'ENDORSEMENT_REJECT',
    operatorId: approverId,
    operatorName: approverName,
    afterSnapshot: JSON.parse(JSON.stringify(end)),
    changeReason: reason,
  });
  return end;
}

export function applyEndorsementToPolicy(
  end: EndorsementApplication,
  policy: Policy,
  operatorId: ID,
  operatorName: string
): Policy {
  if (end.status !== 'APPROVED' && end.status !== 'EFFECTIVE') {
    throw new Error('批单尚未审批通过，不能执行变更');
  }
  for (const change of end.changes) {
    switch (change.fieldChanged) {
      case 'sumInsured': {
        const sumChange = change as SumInsuredChange;
        policy.sumInsured = sumChange.newValue;
        policy.annualPremium = sumChange.newAnnualPremium;
        policy.modalPremium = Math.round(sumChange.newAnnualPremium / 12 * 100) / 100;
        break;
      }
      case 'surrender': {
        const surr = change as SurrenderDetails;
        if (surr.surrenderType === 'FULL') {
          transitionPolicyStatus(policy, 'SURRENDER', operatorId, operatorName, surr.description);
          createLedgerEntry({
            policy,
            entryType: 'SURRENDER_PAID',
            amount: surr.netPayable,
            direction: 'CREDIT',
            referenceId: end.id,
            referenceType: 'ENDORSEMENT',
            remarks: surr.description,
            operatorId,
          });
          if (surr.surrenderPenalty > 0) {
            createLedgerEntry({
              policy,
              entryType: 'SURRENDER_CHARGE',
              amount: surr.surrenderPenalty,
              direction: 'DEBIT',
              referenceId: end.id,
              remarks: '退保手续费',
              operatorId,
            });
          }
        } else {
            createLedgerEntry({
              policy,
              entryType: 'PARTIAL_WITHDRAWAL',
              amount: surr.partialAmount!,
              direction: 'CREDIT',
              referenceId: end.id,
              referenceType: 'ENDORSEMENT',
              remarks: surr.description,
              operatorId,
            });
        }
        break;
      }
      case 'reinstatement': {
        transitionPolicyStatus(policy, 'REINSTATE', operatorId, operatorName, change.description);
        break;
      }
      case 'beneficiaries': {
        const bChange = change as BeneficiaryChange;
        policy.beneficiaries = change.newValue.map((b: any) => ({
          ...b,
          id: b.id ?? generateId('BEN-'),
          policyId: policy.id,
          createdAt: now(),
          updatedAt: now(),
          createdBy: operatorId,
        }));
        break;
      }
    }
  }
  policy.endorsementCount = (policy.endorsementCount ?? 0) + 1;
  policy.lastEndorsementNumber = end.endorsementNumber;
  policy.updatedAt = now();
  end.status = 'EFFECTIVE';
  return policy;
}

export function getEndorsementsByPolicy(policyId: ID): EndorsementApplication[] {
  const ids = policyEndorsementIndex.get(policyId) ?? [];
  return ids.map(id => endorsementStore.get(id)!).filter(Boolean);
}

function requireEndorsement(id: ID): EndorsementApplication {
  const end = endorsementStore.get(id);
  if (!end) throw new Error(`批单不存在: ${id}`);
  return end;
}

function findNoPenaltyYear(product: Product): number {
  const schedule = product.surrenderPenaltySchedule ?? [];
  if (!schedule.length) return 1;
  const last = schedule[schedule.length - 1];
  return (last.yearTo || last.yearFrom) + 1;
}

export const ENDORSEMENT_TYPE_NAMES: Record<EndorsementType, string> = {
  ADD_RIDER: '新增附加险',
  REMOVE_RIDER: '删除附加险',
  INCREASE_SUM_INSURED: '增加基本保额',
  DECREASE_SUM_INSURED: '减少基本保额',
  CHANGE_PAYMENT_TERM: '变更缴费方式',
  CHANGE_ADDRESS: '变更联系地址',
  CHANGE_BENEFICIARY: '变更受益人',
  CHANGE_CONTACT: '变更联系方式',
  CHANGE_PAYMENT_METHOD: '变更缴费账户',
  LOAN: '保单贷款',
  PARTIAL_WITHDRAWAL: '部分领取',
  NAME_CORRECTION: '姓名更正',
  OTHER: '其他变更事项',
};
