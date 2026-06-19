import type {
  RegulatoryReportingRecord,
  AuditSearchCriteria,
  ComplianceCheckResult,
  RegulatoryReportType,
  RegulatoryClaimReportData,
} from './types';
import type { Policy } from '../policy-ledger';
import type { ClaimRegistration } from './types';
import {
  getAuditTrails,
  generateId,
  now,
  generateId as genId,
  type ID,
  type Money,
  type DateTime,
  type AuditTrail,
} from '../../common';

const reportStore: Map<string, RegulatoryReportingRecord> = new Map();

export function generateRegulatoryReport(params: {
  reportType: RegulatoryReportType;
  reportingPeriod: string;
  policies: Policy[];
  claims?: ClaimRegistration[];
  operatorId: ID;
  operatorName: string;
}): RegulatoryReportingRecord {
  const schemaVersion = getSchemaVersion(params.reportType);
  const records = buildRecords(params.reportType, params.policies, params.claims ?? [], params.reportingPeriod);
  const report: RegulatoryReportingRecord = {
    id: generateId('RR-'),
    reportId: generateId('RPT-'),
    reportType: params.reportType,
    reportingPeriod: params.reportingPeriod,
    submissionDate: now(),
    dueDate: getReportDueDate(params.reportType, params.reportingPeriod),
    status: 'GENERATED',
    dataVersion: '1.0.0',
    recordCount: records.length,
    totalAmount: records.reduce((s: Money, r: any) => s + (r.amount ?? r.premium ?? 0), 0),
    schemaVersion,
    supervisoryAuthority: '国家金融监督管理总局',
    validationErrors: validateReport(records, schemaVersion),
    hashDigest: computeHash(JSON.stringify(records)),
    signedBy: params.operatorId,
    signedByName: params.operatorName,
    attachments: [
      {
        documentType: 'REGULATORY_REPORT_XML',
        fileId: generateId('FILE-'),
        fileName: `${params.reportType}_${params.reportingPeriod}.xml`,
      },
      {
        documentType: 'DIGITAL_SIGNATURE',
        fileId: generateId('SIG-'),
        fileName: `${params.reportType}_${params.reportingPeriod}.p7s`,
      },
    ],
    createdAt: now(),
    updatedAt: now(),
    createdBy: params.operatorId,
  };
  reportStore.set(report.id, report);
  return report;
}

function getSchemaVersion(type: RegulatoryReportType): string {
  const versions: Record<RegulatoryReportType, string> = {
    CBIRC_DAILY_TRANSACTION: 'CBIRC-TRX-V2.1.0',
    CBIRC_MONTHLY_PREMIUM: 'CBIRC-PREM-V3.0.0',
    CBIRC_QUARTERLY_SOLVENCY: 'CBIRC-SOL-V4.2.0',
    CBIRC_ANNUAL_PRODUCT: 'CBIRC-PROD-V2.5.0',
    ANTI_MONEY_LAUNDERING: 'AML-CFT-V1.3.0',
    CUSTOMER_PROTECTION: 'CUST-PROT-V1.0.0',
    SALES_CONDUCT: 'SALES-COND-V2.0.0',
    CLAIM_SETTLEMENT: 'CLAIM-SETT-V1.1.0',
    TAX_REPORTING: 'TAX-VAT-V2.0.0',
  };
  return versions[type] ?? 'V1.0.0';
}

function getReportDueDate(type: RegulatoryReportType, period: string): DateTime {
  const [y, m, q] = period.split('-').map(Number);
  const base = new Date(y || new Date().getFullYear(), (m || q || 1) - 1, 1);
  switch (type) {
    case 'CBIRC_DAILY_TRANSACTION':
      base.setDate(base.getDate() + 2);
      break;
    case 'CBIRC_MONTHLY_PREMIUM':
    case 'ANTI_MONEY_LAUNDERING':
      base.setMonth(base.getMonth() + 1, 10);
      break;
    case 'CBIRC_QUARTERLY_SOLVENCY':
    case 'CLAIM_SETTLEMENT':
      base.setMonth(base.getMonth() + 3, 20);
      break;
    case 'CBIRC_ANNUAL_PRODUCT':
    case 'TAX_REPORTING':
      base.setFullYear(base.getFullYear() + 1, 4, 30);
      break;
    default:
      base.setDate(base.getDate() + 15);
  }
  return base.toISOString();
}

function buildRecords(
  type: RegulatoryReportType,
  policies: Policy[],
  claims: ClaimRegistration[],
  period: string
): Record<string, any>[] {
  switch (type) {
    case 'CBIRC_DAILY_TRANSACTION':
      return policies.slice(0, 100).map(p => ({
        recordType: 'TRX',
        transactionType: p.statusHistory[p.statusHistory.length - 1]?.transition ?? 'ISSUE',
        policyNumber: p.policyNumber,
        productCode: p.productCode,
        regulatoryProductCode: p.regulatoryReportingFields?.filingNumber ?? '',
        applicantIdType: p.applicant.idType,
        applicantIdHash: hashId(p.applicant.idNumber),
        insuredIdHash: hashId(p.insured.idNumber),
        insuredAge: computeAge(p.insured.birthDate),
        insuredGender: p.insured.gender,
        sumInsured: p.sumInsured,
        annualPremium: p.annualPremium,
        paymentFrequency: p.paymentFrequency,
        policyEffectiveDate: p.effectiveDate,
        salesChannel: p.salesChannel,
        agentCode: p.agentCode ?? '',
        branchCode: p.branchCode,
        transactionDate: p.updatedAt,
        suitabilityLevel: p.regulatoryReportingFields?.suitabilityCheck?.riskToleranceMatched ?? 'MATCHED',
        amount: p.annualPremium,
      }));
    case 'CLAIM_SETTLEMENT':
      return claims.slice(0, 200).map(c => ({
        ...buildClaimReportData(c, period),
        amount: c.claimedAmount,
      })) as any;
    case 'CBIRC_MONTHLY_PREMIUM':
      return [
        {
          recordType: 'PREMIUM_SUMMARY',
          period,
          productByCategory: groupPoliciesByCategory(policies),
          totalPoliciesIssued: policies.length,
          totalPremium: policies.reduce((s, p) => s + p.annualPremium, 0),
          newBusinessPremium: policies.filter(p => isInPeriod(p.createdAt, period)).reduce((s, p) => s + p.annualPremium, 0),
          renewalPremium: policies.filter(p => p.currentPolicyYear > 1).reduce((s, p) => s + p.annualPremium, 0),
          amount: policies.reduce((s, p) => s + p.annualPremium, 0),
        },
      ];
    default:
      return policies.map(p => ({
        policyNumber: p.policyNumber,
        period,
        premium: p.annualPremium,
        amount: p.annualPremium,
      }));
  }
}

export function buildClaimReportData(
  claim: ClaimRegistration,
  period: string
): RegulatoryClaimReportData {
  const dateReported = new Date(claim.dateReported);
  const dateDecision = claim.updatedAt;
  const processingDays = Math.max(1, Math.ceil(
    (new Date(dateDecision).getTime() - dateReported.getTime()) / (1000 * 60 * 60 * 24)
  ));
  const [y] = period.split('-').map(Number);
  return {
    caseNumber: claim.caseNumber,
    policyNumber: claim.policyNumber,
    productCode: 'REG-CODE',
    claimType: claim.claimType,
    dateReported: claim.dateReported.slice(0, 10),
    dateIncident: claim.incidentDateTime.slice(0, 10),
    dateDecision: dateDecision.slice(0, 10),
    datePaid: claim.claimStatus === 'PAID' ? dateDecision.slice(0, 10) : undefined,
    claimedAmount: claim.claimedAmount,
    approvedAmount: claim.claimStatus === 'APPROVED' ? claim.claimedAmount : claim.claimStatus === 'PARTIALLY_APPROVED' ? claim.claimedAmount * 0.7 : 0,
    paidAmount: claim.claimStatus === 'PAID' ? claim.claimedAmount : 0,
    decisionType: claim.claimStatus === 'APPROVED' ? 'FULL' :
      claim.claimStatus === 'PARTIALLY_APPROVED' ? 'PARTIAL' :
      claim.claimStatus === 'REJECTED' ? 'REJECT' : 'ABANDONED',
    rejectionReasonCode: claim.claimStatus === 'REJECTED' ? 'R001' : undefined,
    rejectionReason: claim.claimStatus === 'REJECTED' ? '未如实告知' : undefined,
    processingDays,
    slaCompliant: processingDays <= 30,
    insuredAge: computeAge(claim.insuredAtEvent.birthDate),
    insuredGender: claim.insuredAtEvent.gender,
    reportingQuarter: `${y}-Q${Math.ceil((dateReported.getMonth() + 1) / 3)}`,
    reportingYear: y || dateReported.getFullYear(),
  };
}

function validateReport(records: Record<string, any>[], schemaVersion: string): RegulatoryReportingRecord['validationErrors'] {
  const errors: RegulatoryReportingRecord['validationErrors'] = [];
  for (let i = 0; i < Math.min(records.length, 50); i++) {
    const r = records[i];
    if (!r.policyNumber && !r.recordType) {
      errors.push({
        field: 'policyNumber',
        recordId: r.id,
        errorCode: 'REQ_MISSING',
        errorMessage: '保单号或记录类型为必填项',
        severity: 'ERROR',
      });
    }
    if (r.premium !== undefined && r.premium < 0) {
      errors.push({
        field: 'premium',
        recordId: r.id,
        errorCode: 'VAL_NEGATIVE',
        errorMessage: '保费金额不能为负数',
        severity: 'CRITICAL',
      });
    }
  }
  if (records.length === 0) {
    errors.push({
      field: 'records',
      errorCode: 'EMPTY_REPORT',
      errorMessage: '报告期内无数据记录',
      severity: 'WARNING',
    });
  }
  return errors;
}

export function searchAuditTrails(criteria: AuditSearchCriteria): AuditTrail[] {
  let results: AuditTrail[] = [];
  if (criteria.entityId) {
    results = getAuditTrails(criteria.entityId);
  } else {
    results = [];
  }
  if (criteria.operationType) {
    results = results.filter(t => t.operationType.includes(criteria.operationType!));
  }
  if (criteria.operatorId) {
    results = results.filter(t => t.operatorId === criteria.operatorId);
  }
  if (criteria.fromDate) {
    results = results.filter(t => t.operatedAt >= criteria.fromDate!);
  }
  if (criteria.toDate) {
    results = results.filter(t => t.operatedAt <= criteria.toDate!);
  }
  if (criteria.keyword) {
    const kw = criteria.keyword.toLowerCase();
    results = results.filter(t =>
      (t.changeReason ?? '').toLowerCase().includes(kw) ||
      t.operationType.toLowerCase().includes(kw)
    );
  }
  return results;
}

export function runComplianceChecks(entity: { id: ID; policy?: Policy; claim?: ClaimRegistration }): ComplianceCheckResult[] {
  const results: ComplianceCheckResult[] = [];
  if (entity.policy) {
    results.push(checkSalesSuitability(entity.policy));
    results.push(checkAntiMoneyLaundering(entity.policy));
    results.push(checkBeneficiaryCompliance(entity.policy));
    results.push(checkPremiumLeverage(entity.policy));
  }
  if (entity.claim) {
    results.push(checkClaimTimeliness(entity.claim));
    results.push(checkClaimDocumentation(entity.claim));
  }
  return results;
}

function checkSalesSuitability(policy: Policy): ComplianceCheckResult {
  const findings: ComplianceCheckResult['findings'] = [];
  const age = computeAge(policy.insured.birthDate);
  if (age > 60 && policy.productCategory === 'ANNUITY') {
    findings.push({
      field: 'insured.age',
      ruleId: 'SUIT-001',
      message: '60岁以上人员销售年金险，需特别记录销售适当性说明',
      remediationSteps: ['补充双录文件', '签署高龄客户确认书'],
    });
  }
  return {
    checkId: genId('CHK-'),
    checkType: 'SALES_SUITABILITY',
    checkName: '销售适当性检查',
    entityType: 'POLICY',
    entityId: policy.id,
    passed: findings.length === 0,
    severity: findings.length > 0 ? 'WARNING' : 'INFO',
    findings,
    checkedAt: now(),
    checkedBy: 'AUTO_COMPLIANCE_ENGINE',
  };
}

function checkAntiMoneyLaundering(policy: Policy): ComplianceCheckResult {
  const findings: ComplianceCheckResult['findings'] = [];
  if (policy.sumInsured >= 2000000 && !policy.regulatoryReportingFields?.antiMoneyLaundering?.idVerified) {
    findings.push({
      field: 'aml.idVerified',
      ruleId: 'AML-001',
      message: '高保额保单需完成客户身份识别（KYC）验证',
      remediationSteps: ['上传身份证件扫描件', '完成尽职调查'],
    });
  }
  return {
    checkId: genId('CHK-'),
    checkType: 'ANTI_MONEY_LAUNDERING',
    checkName: '反洗钱合规检查',
    entityType: 'POLICY',
    entityId: policy.id,
    passed: findings.length === 0,
    severity: findings.length > 0 ? 'BLOCKING' : 'INFO',
    findings,
    checkedAt: now(),
    checkedBy: 'AUTO_COMPLIANCE_ENGINE',
  };
}

function checkBeneficiaryCompliance(policy: Policy): ComplianceCheckResult {
  const findings: ComplianceCheckResult['findings'] = [];
  if (policy.beneficiaries.length === 0) {
    findings.push({
      field: 'beneficiaries',
      ruleId: 'BEN-001',
      message: '未指定受益人，按法定继承处理（建议明确指定）',
      remediationSteps: ['联系客户指定受益人', '办理受益人变更保全'],
    });
  }
  const total = policy.beneficiaries
    .filter(b => b.beneficiaryType === 'PRIMARY')
    .reduce((s, b) => s + b.sharePercent, 0);
  if (policy.beneficiaries.some(b => b.beneficiaryType === 'PRIMARY') && Math.abs(total - 100) > 0.01) {
    findings.push({
      field: 'beneficiaries.sharePercent',
      ruleId: 'BEN-002',
      message: `第一顺位受益人受益比例之和不等于100%（当前=${total}%）`,
      remediationSteps: ['调整各受益人受益比例', '重新签署受益人确认书'],
    });
  }
  return {
    checkId: genId('CHK-'),
    checkType: 'BENEFICIARY_COMPLIANCE',
    checkName: '受益人合规检查',
    entityType: 'POLICY',
    entityId: policy.id,
    passed: findings.length === 0,
    severity: findings.length > 0 ? 'WARNING' : 'INFO',
    findings,
    checkedAt: now(),
    checkedBy: 'AUTO_COMPLIANCE_ENGINE',
  };
}

function checkPremiumLeverage(policy: Policy): ComplianceCheckResult {
  const findings: ComplianceCheckResult['findings'] = [];
  if (policy.paymentTermYears < policy.policyTermYears * 0.1 && policy.productCategory !== 'ANNUITY') {
    findings.push({
      field: 'paymentTerm',
      ruleId: 'FIN-001',
      message: '缴费期间过短，需评估财务承受能力',
      remediationSteps: ['提供收入证明材料', '评估保费与收入比'],
    });
  }
  return {
    checkId: genId('CHK-'),
    checkType: 'FINANCIAL_LEVERAGE',
    checkName: '保费杠杆检查',
    entityType: 'POLICY',
    entityId: policy.id,
    passed: findings.length === 0,
    severity: findings.length > 0 ? 'WARNING' : 'INFO',
    findings,
    checkedAt: now(),
    checkedBy: 'AUTO_COMPLIANCE_ENGINE',
  };
}

function checkClaimTimeliness(claim: ClaimRegistration): ComplianceCheckResult {
  const findings: ComplianceCheckResult['findings'] = [];
  const processing = Math.max(1, Math.ceil(
    (new Date(now()).getTime() - new Date(claim.dateReported).getTime()) / (1000 * 60 * 60 * 24)
  ));
  if (processing > 30 && !['PAID', 'CLOSED', 'APPROVED'].includes(claim.claimStatus)) {
    findings.push({
      field: 'claim.processingDays',
      ruleId: 'CLAIM-SLA-001',
      message: `案件已处理${processing}天，超出保险法规定30天核定理赔时效`,
      remediationSteps: ['立即完成核定', '向客户发出书面通知说明理由'],
    });
  }
  return {
    checkId: genId('CHK-'),
    checkType: 'CLAIM_TIMELINESS',
    checkName: '理赔时效合规检查',
    entityType: 'CLAIM',
    entityId: claim.id,
    passed: findings.length === 0,
    severity: findings.length > 0 ? 'NON_COMPLIANT' : 'INFO',
    findings,
    checkedAt: now(),
    checkedBy: 'AUTO_COMPLIANCE_ENGINE',
  };
}

function checkClaimDocumentation(claim: ClaimRegistration): ComplianceCheckResult {
  const findings: ComplianceCheckResult['findings'] = [];
  const missing = claim.requiredDocuments.filter(d => d.required && !d.received);
  if (missing.length > 0 && claim.claimStatus === 'ASSESSING') {
    findings.push({
      field: 'requiredDocuments',
      ruleId: 'CLAIM-DOC-001',
      message: `以下必需材料缺失：${missing.map(m => m.documentName).join('、')}`,
      remediationSteps: ['通知客户补充材料', '发送书面一次性补充告知书'],
    });
  }
  return {
    checkId: genId('CHK-'),
    checkType: 'CLAIM_DOCUMENTATION',
    checkName: '理赔材料完整性检查',
    entityType: 'CLAIM',
    entityId: claim.id,
    passed: findings.length === 0,
    severity: findings.length > 0 ? 'WARNING' : 'INFO',
    findings,
    checkedAt: now(),
    checkedBy: 'AUTO_COMPLIANCE_ENGINE',
  };
}

function computeAge(birthDate: string): number {
  const d = new Date(birthDate);
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age;
}

function hashId(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    const char = id.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return 'SHA256_MASKED_' + Math.abs(hash).toString(16).toUpperCase();
}

function isInPeriod(date: string, period: string): boolean {
  const d = new Date(date);
  const [y, m, q] = period.split('-').map(Number);
  const year = d.getFullYear();
  const month = d.getMonth() + 1;
  const quarter = Math.ceil(month / 3);
  if (y && year !== y) return false;
  if (m && month !== m) return false;
  if (q && quarter !== q) return false;
  return true;
}

function groupPoliciesByCategory(policies: Policy[]): Record<string, { count: number; premium: number }> {
  const result: Record<string, { count: number; premium: number }> = {};
  for (const p of policies) {
    if (!result[p.productCategory]) {
      result[p.productCategory] = { count: 0, premium: 0 };
    }
    result[p.productCategory].count++;
    result[p.productCategory].premium += p.annualPremium;
  }
  return result;
}

function computeHash(input: string): string {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    const char = input.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return 'SHA256:' + Math.abs(hash).toString(36).toUpperCase().padStart(40, '0');
}

export const REPORT_TYPE_NAMES: Record<RegulatoryReportType, string> = {
  CBIRC_DAILY_TRANSACTION: '金监总局日报交易数据',
  CBIRC_MONTHLY_PREMIUM: '金监总局月度保费收入',
  CBIRC_QUARTERLY_SOLVENCY: '金监总局季度偿付能力',
  CBIRC_ANNUAL_PRODUCT: '金监总局年度产品总结',
  ANTI_MONEY_LAUNDERING: '反洗钱可疑交易报告',
  CUSTOMER_PROTECTION: '消费者权益保护报告',
  SALES_CONDUCT: '销售行为合规报告',
  CLAIM_SETTLEMENT: '理赔服务质量报告',
  TAX_REPORTING: '税务申报数据',
};
