import type {
  PolicyApplication,
  Policy,
  Beneficiary,
  PolicyCoverageInstance,
  PolicyPremiumSchedule,
  PolicyRiderInstance,
  BeneficiaryType,
  BeneficiaryRelationship,
} from './types';
import { transitionPolicyStatus } from './policy.state-machine';
import type { Product, ProductQuoteResult, Person } from '../product-config';
import type { UnderwritingDecision } from '../underwriting';
import { generateId, now, addYears, addDays, recordAuditTrail, addMonths } from '../../common';

const applicationStore: Map<string, PolicyApplication> = new Map();
const policyStore: Map<string, Policy> = new Map();
const policyNumberIndex: Map<string, string> = new Map();

export interface CreateApplicationParams {
  applicant: Person;
  insured: Person;
  product: Product;
  sumInsured: number;
  policyTerm: { value: number; unit: string };
  paymentTerm: { value: number; unit: string };
  quote: ProductQuoteResult;
  selectedCoverageIds?: string[];
  selectedRiderProductIds?: string[];
  salesChannel: string;
  agentCode?: string;
  branchCode: string;
  healthLoadingFactors?: string[];
  createdBy: string;
  beneficiaries?: Omit<Beneficiary, 'id' | 'policyId' | 'createdAt' | 'updatedAt' | 'createdBy'>[];
  underwritingDecision?: UnderwritingDecision;
}

export function createPolicyApplication(
  params: CreateApplicationParams
): PolicyApplication {
  const applicationNumber = generateId('APP-');
  const application: PolicyApplication = {
    id: generateId('PA-'),
    applicationNumber,
    applicant: params.applicant,
    insured: params.insured,
    productId: params.product.id,
    productCode: params.product.productCode,
    productName: params.product.productName,
    sumInsured: params.sumInsured,
    policyTerm: params.policyTerm,
    paymentTerm: params.paymentTerm,
    selectedCoverageIds: params.selectedCoverageIds ?? params.product.defaultCoverageIds,
    selectedRiderProductIds: params.selectedRiderProductIds ?? [],
    underwritingDecisionId: params.underwritingDecision?.decisionId,
    applicationStatus: params.underwritingDecision
      ? (params.underwritingDecision.decision === 'AUTO_APPROVED' || params.underwritingDecision.decision === 'APPROVED')
        ? 'READY_TO_ISSUE'
        : params.underwritingDecision.decision === 'MANUAL_REVIEW'
          ? 'UW_IN_PROGRESS'
          : 'UW_REJECTED'
      : 'DRAFT',
    quotedAnnualPremium: params.quote.totalAnnualPremium,
    quotedLoadingPercent: params.underwritingDecision?.overallLoadingPercent ?? 0,
    healthLoadingFactors: params.healthLoadingFactors ?? [],
    excludedCoverageCodes: params.underwritingDecision?.excludedCoverageCodes ?? [],
    salesChannel: params.salesChannel,
    agentCode: params.agentCode,
    branchCode: params.branchCode,
    ruleSetId: params.product.ruleSetId,
    ruleSetVersion: params.product.ruleSetVersion,
    boundAt: now(),
    boundBy: params.createdBy,
    regulatoryReportingFields: buildRegulatoryReportingFields(params),
    createdAt: now(),
    updatedAt: now(),
    createdBy: params.createdBy,
  };
  applicationStore.set(application.id, application);
  recordAuditTrail(application.id, {
    operationType: 'POLICY_APPLICATION_CREATE',
    operatorId: params.createdBy,
    operatorName: 'AGENT_SYSTEM',
    afterSnapshot: JSON.parse(JSON.stringify(application)),
    changeReason: `投保单创建：${params.product.productName} ${params.sumInsured.toLocaleString()}元`,
  });
  return application;
}

export function issuePolicy(params: {
  application: PolicyApplication;
  product: Product;
  beneficiaries?: Omit<Beneficiary, 'id' | 'policyId' | 'createdAt' | 'updatedAt' | 'createdBy'>[];
  paymentMethod?: string;
  autoPayEnabled?: boolean;
  createdBy: string;
  operatorName: string;
}): Policy {
  const app = params.application;
  if (app.applicationStatus !== 'READY_TO_ISSUE') {
    throw new Error(`投保单状态不允许签发: 当前状态=${app.applicationStatus}`);
  }

  const effectiveDate = now();
  const { coverageInstances, riderInstances } = buildCoverageInstances(
    app,
    params.product,
    effectiveDate
  );
  const beneficiaries = buildBeneficiaries(params.beneficiaries ?? buildDefaultBeneficiaries(app.insured));
  const premiumSchedule = buildPremiumSchedule(
    app,
    params.product,
    effectiveDate
  );

  const policyTermYears = calculatePolicyTermYears(app.policyTerm, app.insured.birthDate, effectiveDate);
  const paymentTermYears = calculatePaymentTermYears(app.paymentTerm);

  const policy: Policy = {
    id: generateId('POL-'),
    policyNumber: generatePolicyNumber(app.branchCode, effectiveDate),
    applicationId: app.id,
    applicant: app.applicant,
    insured: app.insured,
    productId: app.productId,
    productCode: app.productCode,
    productName: app.productName,
    productCategory: params.product.productCategory,
    policyStatus: 'AWAITING_PAYMENT',
    effectiveDate,
    expiryDate: addYears(effectiveDate, policyTermYears),
    maturityDate: addYears(effectiveDate, policyTermYears),
    sumInsured: app.sumInsured,
    originalSumInsured: app.sumInsured,
    policyTermYears,
    paymentTermYears,
    paymentTermRemainingYears: paymentTermYears,
    annualPremium: app.quotedAnnualPremium,
    modalPremium: Math.round(app.quotedAnnualPremium / 12 * 100) / 100,
    paymentFrequency: 'ANNUAL',
    loadingPercent: app.quotedLoadingPercent,
    gracePeriodDays: params.product.gracePeriodDays,
    reinstatementMaxDays: params.product.reinstatementMaxDays,
    autoReinstatementAllowed: params.product.autoReinstatementAllowed,
    autoPremiumLoanEnabled: false,
    automaticBankTransferEnabled: params.autoPayEnabled ?? true,
    bankAccountLast4: '****',
    coverageInstances,
    riderInstances,
    beneficiaries,
    premiumSchedule,
    currentPolicyYear: 1,
    nextPremiumDueDate: premiumSchedule[0]?.dueDate,
    lastPremiumPaidDate: undefined,
    totalPremiumsPaid: 0,
    cashValueBalance: 0,
    surrenderPenaltyPercent: params.product.surrenderPenaltySchedule?.[0]?.penaltyPercent ?? 0,
    outstandingLoanAmount: 0,
    loanInterestRate: 0.05,
    statusHistory: [{
      status: 'AWAITING_PAYMENT',
      transition: 'ISSUE',
      fromStatus: undefined,
      effectiveAt: effectiveDate,
      operatorId: params.createdBy,
      operatorName: params.operatorName,
      remarks: `保单签发：${app.productName}，保额${app.sumInsured.toLocaleString()}元`,
    }],
    endorsementCount: 0,
    salesChannel: app.salesChannel,
    agentCode: app.agentCode,
    branchCode: app.branchCode,
    ruleSetId: app.ruleSetId,
    ruleSetVersion: app.ruleSetVersion,
    boundAt: effectiveDate,
    boundBy: params.createdBy,
    regulatoryReportingFields: {
      ...app.regulatoryReportingFields,
      policyIssueDate: effectiveDate,
      policyNumber: undefined,
    },
    createdAt: now(),
    updatedAt: now(),
    createdBy: params.createdBy,
  };
  policy.regulatoryReportingFields.policyNumber = policy.policyNumber;

  policyStore.set(policy.id, policy);
  policyNumberIndex.set(policy.policyNumber, policy.id);
  app.applicationStatus = 'ISSUED';
  app.updatedAt = now();

  recordAuditTrail(policy.id, {
    operationType: 'POLICY_ISSUED',
    operatorId: params.createdBy,
    operatorName: params.operatorName,
    afterSnapshot: JSON.parse(JSON.stringify(policy)),
    changeReason: `保单签发：${policy.policyNumber}`,
  });

  return policy;
}

export function confirmFirstPremium(
  policy: Policy,
  transactionId: string,
  amount: number,
  operatorId: string,
  operatorName: string,
  paidAt?: string
): Policy {
  const paidDate = paidAt ?? now();
  transitionPolicyStatus(policy, 'RECEIVE_PREMIUM', operatorId, operatorName, `首期保费实收：${amount.toFixed(2)}元`, paidDate);
  policy.lastPremiumPaidDate = paidDate;
  policy.totalPremiumsPaid = amount;
  if (policy.premiumSchedule.length > 0) {
    policy.premiumSchedule[0].paymentStatus = 'PAID';
    policy.premiumSchedule[0].paidAt = paidDate;
    policy.premiumSchedule[0].paymentTransactionId = transactionId;
  }
  if (policy.premiumSchedule.length > 1) {
    policy.nextPremiumDueDate = policy.premiumSchedule[1].dueDate;
  }
  policy.cashValueBalance = Math.round(policy.totalPremiumsPaid * 0.8 * 100) / 100;
  return policy;
}

function buildCoverageInstances(
  app: PolicyApplication,
  product: Product,
  effectiveDate: string
): { coverageInstances: PolicyCoverageInstance[]; riderInstances: PolicyRiderInstance[] } {
  const coverageInstances: PolicyCoverageInstance[] = [];
  for (let i = 0; i < app.selectedCoverageIds.length; i++) {
    const covId = app.selectedCoverageIds[i];
    const cov = product.coverageIds.includes(covId) ? { id: covId, coverageCode: `COV-${i}`, coverageName: `责任${i + 1}`, coverageType: 'OTHER', premiumRate: 0.001, sumInsured: app.sumInsured, isMandatory: true, waitingPeriodConfigId: undefined, deductibleConfigId: undefined } as any : undefined;
    const excluded = app.excludedCoverageCodes.includes(`COV-${i}`);
    const waitingDays = i === 0 ? 0 : i === 1 ? 90 : 30;
    coverageInstances.push({
      id: generateId('PCI-'),
      policyId: 'PENDING',
      coverageId: covId,
      coverageCode: cov?.coverageCode ?? `COV-${i}`,
      coverageName: cov?.coverageName ?? `保障责任${i + 1}`,
      coverageType: cov?.coverageType ?? 'OTHER',
      sumInsured: app.sumInsured,
      premium: Math.round(app.quotedAnnualPremium * (0.5 + i * 0.1) * 100) / 100,
      loadingPercent: app.quotedLoadingPercent,
      excluded,
      excludedReason: excluded ? '核保除外责任' : undefined,
      waitingPeriodDays: waitingDays,
      waitingPeriodEndDate: addDays(effectiveDate, waitingDays),
      deductibleConfigId: cov?.deductibleConfigId,
      createdAt: now(),
      updatedAt: now(),
      createdBy: app.createdBy,
    });
  }

  const riderInstances: PolicyRiderInstance[] = app.selectedRiderProductIds.map((rid, idx) => ({
    id: generateId('PRI-'),
    policyId: 'PENDING',
    riderProductId: rid,
    riderProductCode: `RIDER-${idx}`,
    riderProductName: `附加险${idx + 1}`,
    sumInsured: Math.round(app.sumInsured * 0.5),
    annualPremium: Math.round(app.sumInsured * 0.0005 * 100) / 100,
    effectiveDate,
    expiryDate: addYears(effectiveDate, 1),
    coverageInstances: [],
    createdAt: now(),
    updatedAt: now(),
    createdBy: app.createdBy,
  }));

  for (const ci of coverageInstances) ci.policyId = 'PENDING';
  for (const ri of riderInstances) ri.policyId = 'PENDING';

  return { coverageInstances, riderInstances };
}

function buildBeneficiaries(
  rawBeneficiaries: Omit<Beneficiary, 'id' | 'policyId' | 'createdAt' | 'updatedAt' | 'createdBy'>[]
): Beneficiary[] {
  return rawBeneficiaries.map(b => ({
    ...b,
    id: generateId('BEN-'),
    policyId: 'PENDING',
    createdAt: now(),
    updatedAt: now(),
    createdBy: 'SYSTEM',
  }));
}

function buildDefaultBeneficiaries(insured: Person): Omit<Beneficiary, 'id' | 'policyId' | 'createdAt' | 'updatedAt' | 'createdBy'>[] {
  return [
    {
      beneficiaryType: 'PRIMARY',
      sharePercent: 100,
      orderNumber: 1,
      relationship: 'ESTATE',
      person: insured,
      isTrust: false,
      remarks: '默认法定受益人',
    },
  ];
}

function buildPremiumSchedule(
  app: PolicyApplication,
  product: Product,
  effectiveDate: string
): PolicyPremiumSchedule[] {
  const termYears = calculatePaymentTermYears(app.paymentTerm);
  const schedule: PolicyPremiumSchedule[] = [];
  for (let y = 0; y < termYears; y++) {
    const dueDate = y === 0 ? effectiveDate : addYears(effectiveDate, y);
    schedule.push({
      policyYear: y + 1,
      dueDate,
      annualPremium: app.quotedAnnualPremium,
      paymentStatus: y === 0 ? 'PENDING' : 'PENDING',
      gracePeriodEndDate: addDays(dueDate, product.gracePeriodDays),
      autoPayEnabled: true,
    });
  }
  return schedule;
}

function generatePolicyNumber(branchCode: string, date: string): string {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const random = Math.floor(Math.random() * 1000000).toString().padStart(6, '0');
  return `P${branchCode}${year}${month}${random}`;
}

function calculatePolicyTermYears(
  term: { value: number; unit: string },
  insuredBirthDate: string,
  asOf: string
): number {
  if (term.unit === 'WHOLE_LIFE') return 100;
  if (term.unit === 'TO_AGE') {
    const birth = new Date(insuredBirthDate);
    const target = new Date(birth);
    target.setFullYear(birth.getFullYear() + term.value);
    const asOfD = new Date(asOf);
    return Math.max(1, Math.ceil((target.getTime() - asOfD.getTime()) / (365.25 * 24 * 60 * 60 * 1000)));
  }
  if (term.unit === 'YEAR') return term.value;
  if (term.unit === 'MONTH') return Math.max(1, Math.ceil(term.value / 12));
  return term.value;
}

function calculatePaymentTermYears(term: { value: number; unit: string }): number {
  if (term.unit === 'ONCE') return 1;
  if (term.unit === 'YEAR') return term.value;
  if (term.unit === 'MONTH') return Math.max(1, Math.ceil(term.value / 12));
  return term.value;
}

function buildRegulatoryReportingFields(params: CreateApplicationParams): Record<string, any> {
  return {
    reportingStandard: 'CBIRC-LIFE-2024-V2',
    filingNumber: params.product.regulatoryFiling.filingNumber,
    supervisoryAuthority: params.product.regulatoryFiling.supervisoryAuthority,
    productRiskLevel: params.product.productCategory === 'ANNUITY' ? 'R1' :
                      params.product.productCategory === 'LIFE' ? 'R2' :
                      params.product.productCategory === 'CRITICAL_ILLNESS' ? 'R3' : 'R2',
    salesPersonType: params.agentCode ? 'AGENT' : 'DIRECT',
    suitabilityCheck: {
      ageAppropriate: true,
      incomeAppropriate: true,
      riskToleranceMatched: 'MATCHED',
      disclosureSigned: true,
    },
    antiMoneyLaundering: {
      customerRiskLevel: 'LOW',
      idVerified: true,
      pepCheck: 'CLEAR',
    },
    teleSalesRecordingId: params.salesChannel === 'TELE' ? generateId('REC-') : undefined,
    signatureTimestamp: now(),
  };
}

export function getPolicyApplication(id: string): PolicyApplication | undefined {
  return applicationStore.get(id);
}

export function getPolicy(id: string): Policy | undefined {
  return policyStore.get(id);
}

export function getPolicyByNumber(policyNumber: string): Policy | undefined {
  const id = policyNumberIndex.get(policyNumber);
  return id ? policyStore.get(id) : undefined;
}

export function listPolicies(filters?: { status?: Policy['policyStatus']; insuredId?: string; productId?: string }): Policy[] {
  let result = Array.from(policyStore.values());
  if (filters?.status) result = result.filter(p => p.policyStatus === filters.status);
  if (filters?.productId) result = result.filter(p => p.productId === filters.productId);
  return result;
}

export type { BeneficiaryType, BeneficiaryRelationship };
