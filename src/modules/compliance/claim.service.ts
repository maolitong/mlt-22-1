import type {
  ClaimRegistration,
  ClaimType,
  ClaimStatus,
} from './types';
import type { Policy } from '../policy-ledger';
import {
  generateId,
  now,
  addDays,
  recordAuditTrail,
  type ID,
  type Money,
  type DateTime,
  type Person,
} from '../../common';

const claimStore: Map<string, ClaimRegistration> = new Map();
const claimNumberIndex: Map<string, string> = new Map();
const caseNumberCounter: Record<string, number> = {};

export interface ReportClaimParams {
  policy: Policy;
  claimType: ClaimType;
  claimant: Person & { relationship: string };
  reporterName: string;
  reporterPhone: string;
  reporterRelationship: string;
  reportSource: ClaimRegistration['reportSource'];
  incidentDateTime: DateTime;
  incidentDescription: string;
  claimedAmount?: Money;
  diagnosisCode?: string;
  diagnosisDescription?: string;
  hospitalName?: string;
  admissionDate?: DateTime;
  dischargeDate?: DateTime;
  deathDate?: DateTime;
  causeOfDeath?: string;
  accidentLocation?: string;
  accidentDescription?: string;
  disabilityGrade?: number;
  reportedBy: ID;
  reportedByName: string;
}

export function reportClaim(params: ReportClaimParams): {
  claim: ClaimRegistration;
  caseNumber: string;
  requiredDocs: string[];
  slaInfo: string;
} {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const prefix = `CLM${year}${month}`;
  caseNumberCounter[prefix] = (caseNumberCounter[prefix] ?? 0) + 1;
  const seq = String(caseNumberCounter[prefix]).padStart(6, '0');
  const caseNumber = `${prefix}${seq}`;
  const claimNumber = generateId('CLM');

  const slaHoursMap: Record<ClaimType, number> = {
    DEATH: 240,
    CRITICAL_ILLNESS: 360,
    HOSPITALIZATION: 180,
    SURGERY: 180,
    ACCIDENT_DEATH: 120,
    ACCIDENT_DISABILITY: 240,
    MEDICAL_REIMBURSEMENT: 180,
    ANNUITY_PAYMENT: 240,
    MATURITY: 120,
    SURRENDER_VALUE: 72,
    OTHER: 360,
  };
  const slaHours = slaHoursMap[params.claimType] ?? 360;

  const requiredDocs = buildRequiredDocuments(params.claimType);
  const reserveAmount = calculateInitialReserve(params.policy, params.claimType, params.claimedAmount);

  const claim: ClaimRegistration = {
    id: generateId('CR-'),
    claimNumber,
    caseNumber,
    policyId: params.policy.id,
    policyNumber: params.policy.policyNumber,
    claimant: params.claimant,
    insuredAtEvent: params.policy.insured,
    reportSource: params.reportSource,
    reporterName: params.reporterName,
    reporterPhone: params.reporterPhone,
    reporterRelationship: params.reporterRelationship,
    dateReported: now(),
    incidentDateTime: params.incidentDateTime,
    incidentDescription: params.incidentDescription,
    claimType: params.claimType,
    claimedAmount: params.claimedAmount ?? params.policy.sumInsured,
    diagnosisCode: params.diagnosisCode,
    diagnosisDescription: params.diagnosisDescription,
    hospitalName: params.hospitalName,
    admissionDate: params.admissionDate,
    dischargeDate: params.dischargeDate,
    deathDate: params.deathDate,
    causeOfDeath: params.causeOfDeath,
    accidentLocation: params.accidentLocation,
    accidentDescription: params.accidentDescription,
    disabilityGrade: params.disabilityGrade,
    claimStatus: 'REGISTERED',
    requiredDocuments: requiredDocs.map(dt => ({
      documentType: dt,
      documentName: DOCUMENT_NAMES[dt] ?? dt,
      required: MANDATORY_DOCS[params.claimType]?.includes(dt) ?? false,
      received: false,
    })),
    reserveAmount,
    slaDueDate: addDays(now(), Math.ceil(slaHours / 24)),
    escalationLevel: 0,
    internalNotes: [{
      authorId: params.reportedBy,
      authorName: params.reportedByName,
      note: `报案登记：${params.claimType}，事故时间${params.incidentDateTime.slice(0, 10)}，描述：${params.incidentDescription}`,
      timestamp: now(),
      visibility: 'INTERNAL',
    }],
    createdAt: now(),
    updatedAt: now(),
    createdBy: params.reportedBy,
  };

  claimStore.set(claim.id, claim);
  claimNumberIndex.set(claimNumber, claim.id);
  claimNumberIndex.set(caseNumber, claim.id);

  recordAuditTrail(claim.id, {
    operationType: 'CLAIM_REGISTER',
    operatorId: params.reportedBy,
    operatorName: params.reportedByName,
    afterSnapshot: JSON.parse(JSON.stringify(claim)),
    changeReason: `理赔报案：案件号${caseNumber}，${CLAIM_TYPE_NAMES[params.claimType]}`,
  });

  return {
    claim,
    caseNumber,
    requiredDocs: requiredDocs,
    slaInfo: `案件号：${caseNumber}，承诺结案时效：${Math.ceil(slaHours / 24)}个工作日内（${addDays(now(), Math.ceil(slaHours / 24)).slice(0, 10)}前）`,
  };
}

export function updateClaimStatus(
  claimId: ID,
  newStatus: ClaimStatus,
  operatorId: ID,
  operatorName: string,
  note?: string,
  assessment?: string
): ClaimRegistration {
  const claim = requireClaim(claimId);
  const before = JSON.parse(JSON.stringify(claim));
  const validTransitions: Record<ClaimStatus, ClaimStatus[]> = {
    REPORTED: ['REGISTERED', 'CLOSED'],
    REGISTERED: ['DOCUMENTS_PENDING', 'INVESTIGATING', 'ASSESSING', 'CLOSED'],
    DOCUMENTS_PENDING: ['DOCUMENTS_RECEIVED', 'INVESTIGATING', 'CLOSED'],
    DOCUMENTS_RECEIVED: ['ASSESSING', 'INVESTIGATING', 'CLOSED'],
    INVESTIGATING: ['ASSESSING', 'DOCUMENTS_PENDING', 'CLOSED'],
    ASSESSING: ['APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'INVESTIGATING', 'APPEALED', 'CLOSED'],
    APPROVED: ['PAID', 'CLOSED'],
    PARTIALLY_APPROVED: ['PAID', 'APPEALED', 'CLOSED'],
    REJECTED: ['APPEALED', 'CLOSED'],
    PAID: ['CLOSED'],
    APPEALED: ['ASSESSING', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'CLOSED'],
    CLOSED: [],
  };
  const allowed = validTransitions[claim.claimStatus] ?? [];
  if (!allowed.includes(newStatus)) {
    throw new Error(`状态流转非法: ${claim.claimStatus} → ${newStatus}`);
  }
  claim.claimStatus = newStatus;
  claim.updatedAt = now();
  if (assessment) claim.initialAssessment = assessment;
  if (note) {
    claim.internalNotes.push({
      authorId: operatorId,
      authorName: operatorName,
      note,
      timestamp: now(),
      visibility: 'INTERNAL',
    });
  }
  recordAuditTrail(claim.id, {
    operationType: `CLAIM_STATUS_${newStatus}`,
    operatorId,
    operatorName,
    beforeSnapshot: before,
    afterSnapshot: JSON.parse(JSON.stringify(claim)),
    changeReason: note ?? `状态变更: ${claim.claimStatus} → ${newStatus}`,
  });
  return claim;
}

export function uploadClaimDocument(
  claimId: ID,
  documentType: string,
  operatorId: ID,
  operatorName: string
): ClaimRegistration {
  const claim = requireClaim(claimId);
  const doc = claim.requiredDocuments.find(d => d.documentType === documentType);
  if (doc) {
    doc.received = true;
    doc.receivedDate = now();
  }
  const allMandatory = claim.requiredDocuments
    .filter(d => d.required)
    .every(d => d.received);
  if (allMandatory && claim.claimStatus === 'DOCUMENTS_PENDING') {
    claim.claimStatus = 'DOCUMENTS_RECEIVED';
  }
  claim.updatedAt = now();
  claim.internalNotes.push({
    authorId: operatorId,
    authorName: operatorName,
    note: `收到理赔材料：${DOCUMENT_NAMES[documentType] ?? documentType}`,
    timestamp: now(),
    visibility: 'INTERNAL',
  });
  return claim;
}

export function getClaim(idOrNumber: string): ClaimRegistration | undefined {
  const id = claimNumberIndex.get(idOrNumber) ?? idOrNumber;
  return claimStore.get(id);
}

export function listClaimsByPolicy(policyId: ID): ClaimRegistration[] {
  return Array.from(claimStore.values()).filter(c => c.policyId === policyId);
}

function requireClaim(id: string): ClaimRegistration {
  const c = getClaim(id);
  if (!c) throw new Error(`理赔案件不存在: ${id}`);
  return c;
}

function buildRequiredDocuments(claimType: ClaimType): string[] {
  const base = ['CLAIM_FORM', 'ID_CARD', 'BANK_ACCOUNT'];
  switch (claimType) {
    case 'DEATH':
    case 'ACCIDENT_DEATH':
      return [...base, 'DEATH_CERTIFICATE', 'HOUSEHOLD_CANCELLATION', 'CREMATION_CERTIFICATE', 'POLICE_REPORT'];
    case 'CRITICAL_ILLNESS':
      return [...base, 'DIAGNOSIS_REPORT', 'PATHOLOGY_REPORT', 'MEDICAL_RECORDS', 'DISCHARGE_SUMMARY'];
    case 'HOSPITALIZATION':
    case 'MEDICAL_REIMBURSEMENT':
      return [...base, 'DISCHARGE_SUMMARY', 'INVOICE', 'EXPENSE_DETAILS', 'MEDICAL_RECORDS'];
    case 'SURGERY':
      return [...base, 'SURGERY_RECORD', 'ANESTHESIA_RECORD', 'INVOICE', 'DISCHARGE_SUMMARY'];
    case 'ACCIDENT_DISABILITY':
      return [...base, 'ACCIDENT_PROOF', 'DISABILITY_ASSESSMENT', 'POLICE_REPORT'];
    case 'MATURITY':
    case 'ANNUITY_PAYMENT':
    case 'SURRENDER_VALUE':
      return ['SURRENDER_FORM', 'ID_CARD', 'BANK_ACCOUNT', 'POLICY_ORIGINAL'];
    default:
      return base;
  }
}

function calculateInitialReserve(
  policy: Policy,
  claimType: ClaimType,
  claimed?: Money
): Money {
  const base = claimed ?? policy.sumInsured;
  const ratios: Record<ClaimType, number> = {
    DEATH: 1.0,
    CRITICAL_ILLNESS: 0.9,
    HOSPITALIZATION: 0.6,
    SURGERY: 0.7,
    ACCIDENT_DEATH: 1.0,
    ACCIDENT_DISABILITY: 0.8,
    MEDICAL_REIMBURSEMENT: 0.5,
    ANNUITY_PAYMENT: 1.0,
    MATURITY: 1.0,
    SURRENDER_VALUE: 1.0,
    OTHER: 0.5,
  };
  return Math.round(base * (ratios[claimType] ?? 0.5) * 100) / 100;
}

const MANDATORY_DOCS: Record<ClaimType, string[]> = {
  DEATH: ['CLAIM_FORM', 'ID_CARD', 'DEATH_CERTIFICATE', 'BANK_ACCOUNT'],
  CRITICAL_ILLNESS: ['CLAIM_FORM', 'ID_CARD', 'DIAGNOSIS_REPORT', 'PATHOLOGY_REPORT', 'BANK_ACCOUNT'],
  HOSPITALIZATION: ['CLAIM_FORM', 'ID_CARD', 'DISCHARGE_SUMMARY', 'INVOICE', 'BANK_ACCOUNT'],
  SURGERY: ['CLAIM_FORM', 'ID_CARD', 'SURGERY_RECORD', 'INVOICE', 'BANK_ACCOUNT'],
  ACCIDENT_DEATH: ['CLAIM_FORM', 'ID_CARD', 'DEATH_CERTIFICATE', 'POLICE_REPORT', 'BANK_ACCOUNT'],
  ACCIDENT_DISABILITY: ['CLAIM_FORM', 'ID_CARD', 'ACCIDENT_PROOF', 'DISABILITY_ASSESSMENT', 'BANK_ACCOUNT'],
  MEDICAL_REIMBURSEMENT: ['CLAIM_FORM', 'ID_CARD', 'INVOICE', 'EXPENSE_DETAILS', 'BANK_ACCOUNT'],
  ANNUITY_PAYMENT: ['ID_CARD', 'BANK_ACCOUNT'],
  MATURITY: ['ID_CARD', 'BANK_ACCOUNT'],
  SURRENDER_VALUE: ['SURRENDER_FORM', 'ID_CARD', 'BANK_ACCOUNT'],
  OTHER: ['CLAIM_FORM', 'ID_CARD'],
};

const DOCUMENT_NAMES: Record<string, string> = {
  CLAIM_FORM: '理赔申请书',
  ID_CARD: '身份证件',
  BANK_ACCOUNT: '银行账户信息',
  DEATH_CERTIFICATE: '死亡证明',
  HOUSEHOLD_CANCELLATION: '户口注销证明',
  CREMATION_CERTIFICATE: '火化证明',
  POLICE_REPORT: '公安机关报案证明/事故认定书',
  DIAGNOSIS_REPORT: '诊断证明书',
  PATHOLOGY_REPORT: '病理检查报告',
  MEDICAL_RECORDS: '门诊/住院病历',
  DISCHARGE_SUMMARY: '出院小结/住院志',
  INVOICE: '医疗费用原始发票',
  EXPENSE_DETAILS: '费用明细清单',
  SURGERY_RECORD: '手术记录',
  ANESTHESIA_RECORD: '麻醉记录',
  ACCIDENT_PROOF: '意外事故证明',
  DISABILITY_ASSESSMENT: '伤残等级鉴定报告',
  SURRENDER_FORM: '保全申请/领取申请书',
  POLICY_ORIGINAL: '保险合同原件',
};

export const CLAIM_TYPE_NAMES: Record<ClaimType, string> = {
  DEATH: '身故保险金',
  CRITICAL_ILLNESS: '重大疾病保险金',
  HOSPITALIZATION: '住院医疗保险金',
  SURGERY: '手术津贴保险金',
  ACCIDENT_DEATH: '意外身故保险金',
  ACCIDENT_DISABILITY: '意外伤残保险金',
  MEDICAL_REIMBURSEMENT: '医疗费用报销',
  ANNUITY_PAYMENT: '年金给付',
  MATURITY: '满期保险金',
  SURRENDER_VALUE: '退保/现金价值领取',
  OTHER: '其他保险金',
};
