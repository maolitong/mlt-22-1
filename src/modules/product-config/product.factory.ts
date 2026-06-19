import type {
  Product,
  ProductCategory,
  ProductType,
  PolicyTermUnit,
  PaymentTermUnit,
} from './types';
import {
  createCoverage,
  getCoverage,
  BUILTIN_COVERAGE_TEMPLATES,
} from './coverage.factory';
import {
  createDeductible,
  getDeductible,
  BUILTIN_DEDUCTIBLE_TEMPLATES,
} from './deductible.config';
import {
  createWaitingPeriod,
  getWaitingPeriod,
  BUILTIN_WAITING_PERIOD_TEMPLATES,
} from './waiting-period.config';
import { BUILTIN_AGE_RULES, validateAgeEligibility } from './age-rules';
import { calculateQuote } from './pricing.engine';
import { getLatestPublishedRuleSet, createRuleSet, publishRuleSet, type RuleSet } from '../../common';
import { generateId, now, recordAuditTrail, calculateAge, type Person } from '../../common';

const productStore: Map<string, Product> = new Map();
const productCodeIndex: Map<string, string> = new Map();

export interface CreateProductParams {
  productCode: string;
  productName: string;
  productCategory: ProductCategory;
  productType: ProductType;
  shortName: string;
  description: string;
  regulatoryProductCode: string;
  ageRuleSet: keyof typeof BUILTIN_AGE_RULES;
  coverageTemplates: (keyof typeof BUILTIN_COVERAGE_TEMPLATES)[];
  eligibleRiderProductIds?: string[];
  policyTermOptions: { value: number; unit: PolicyTermUnit }[];
  defaultPolicyTerm: { value: number; unit: PolicyTermUnit };
  paymentTermOptions: { value: number; unit: PaymentTermUnit }[];
  defaultPaymentTerm: { value: number; unit: PaymentTermUnit };
  gracePeriodDays?: number;
  reinstatementMaxDays?: number;
  filingNumber: string;
  filingDate: string;
  approvedBy: string;
  approvalDate: string;
  supervisoryAuthority: string;
  createdBy: string;
  tags?: string[];
}

export function createProduct(params: CreateProductParams): Product {
  if (productCodeIndex.has(params.productCode)) {
    throw new Error(`产品代码已存在: ${params.productCode}`);
  }

  const deductibleConfigIds: string[] = [];
  for (const key of Object.keys(BUILTIN_DEDUCTIBLE_TEMPLATES) as (keyof typeof BUILTIN_DEDUCTIBLE_TEMPLATES)[]) {
    const tpl = BUILTIN_DEDUCTIBLE_TEMPLATES[key];
    const config = createDeductible({ ...tpl, createdBy: params.createdBy });
    deductibleConfigIds.push(config.id);
  }

  const waitingPeriodConfigIds: string[] = [];
  for (const key of Object.keys(BUILTIN_WAITING_PERIOD_TEMPLATES) as (keyof typeof BUILTIN_WAITING_PERIOD_TEMPLATES)[]) {
    const tpl = BUILTIN_WAITING_PERIOD_TEMPLATES[key];
    const config = createWaitingPeriod({ ...tpl, createdBy: params.createdBy });
    waitingPeriodConfigIds.push(config.id);
  }

  const coverageIds: string[] = [];
  const defaultCoverageIds: string[] = [];
  for (const key of params.coverageTemplates) {
    const tpl = { ...BUILTIN_COVERAGE_TEMPLATES[key] };
    if (tpl.deductibleConfigId && BUILTIN_DEDUCTIBLE_TEMPLATES[tpl.deductibleConfigId as keyof typeof BUILTIN_DEDUCTIBLE_TEMPLATES]) {
      const dedKey = tpl.deductibleConfigId as keyof typeof BUILTIN_DEDUCTIBLE_TEMPLATES;
      const dedCode = BUILTIN_DEDUCTIBLE_TEMPLATES[dedKey].deductibleCode;
      for (const did of deductibleConfigIds) {
        const d = getDeductible(did);
        if (d && d.deductibleCode === dedCode) {
          tpl.deductibleConfigId = did;
          break;
        }
      }
    }
    if (tpl.waitingPeriodConfigId && BUILTIN_WAITING_PERIOD_TEMPLATES[tpl.waitingPeriodConfigId as keyof typeof BUILTIN_WAITING_PERIOD_TEMPLATES]) {
      const wpKey = tpl.waitingPeriodConfigId as keyof typeof BUILTIN_WAITING_PERIOD_TEMPLATES;
      const wpCode = BUILTIN_WAITING_PERIOD_TEMPLATES[wpKey].waitingPeriodCode;
      for (const wid of waitingPeriodConfigIds) {
        const w = getWaitingPeriod(wid);
        if (w && w.waitingPeriodCode === wpCode) {
          tpl.waitingPeriodConfigId = wid;
          break;
        }
      }
    }
    const cov = createCoverage({ ...tpl, createdBy: params.createdBy });
    coverageIds.push(cov.id);
    if (cov.isMandatory) defaultCoverageIds.push(cov.id);
  }

  const eligibilityRules = BUILTIN_AGE_RULES[params.ageRuleSet];
  if (!eligibilityRules) {
    throw new Error(`未找到年龄规则集: ${params.ageRuleSet}`);
  }

  const ruleSet = buildProductRuleSet(params.productCode, params.productName, params.createdBy);
  publishRuleSet(ruleSet.ruleSetId);

  const product: Product = {
    id: generateId('PROD-'),
    productCode: params.productCode,
    productName: params.productName,
    productCategory: params.productCategory,
    productType: params.productType,
    shortName: params.shortName,
    description: params.description,
    regulatoryProductCode: params.regulatoryProductCode,
    coverageIds,
    defaultCoverageIds: defaultCoverageIds.length > 0 ? defaultCoverageIds : coverageIds.slice(0, 1),
    eligibleRiderProductIds: params.eligibleRiderProductIds ?? [],
    ageEligibilityRules: eligibilityRules,
    pricing: {
      premiumCalculationMethod: 'SUM_INSURED_RATE',
      loadingFactors: {
        STANDARD: 0,
        SUBSTANDARD_A: 0.2,
        SUBSTANDARD_B: 0.5,
        SUBSTANDARD_C: 1.0,
      },
      discountFactors: {
        FAMILY_PACKAGE: 0.1,
        LONG_TERM: 0.05,
      },
      roundingMethod: 'HALF_UP',
      roundingPrecision: 2,
    },
    policyTermOptions: params.policyTermOptions,
    defaultPolicyTerm: params.defaultPolicyTerm,
    paymentTermOptions: params.paymentTermOptions,
    defaultPaymentTerm: params.defaultPaymentTerm,
    gracePeriodDays: params.gracePeriodDays ?? 60,
    autoReinstatementAllowed: true,
    reinstatementMaxDays: params.reinstatementMaxDays ?? 730,
    surrenderAllowed: true,
    surrenderPenaltySchedule: [
      { yearFrom: 1, yearTo: 1, penaltyPercent: 0.05 },
      { yearFrom: 2, yearTo: 2, penaltyPercent: 0.04 },
      { yearFrom: 3, yearTo: 3, penaltyPercent: 0.03 },
      { yearFrom: 4, yearTo: 5, penaltyPercent: 0.02 },
      { yearFrom: 6, yearTo: 10, penaltyPercent: 0.01 },
    ],
    status: 'APPROVED',
    effectiveFrom: params.approvalDate,
    regulatoryFiling: {
      filingNumber: params.filingNumber,
      filingDate: params.filingDate,
      approvedBy: params.approvedBy,
      approvalDate: params.approvalDate,
      supervisoryAuthority: params.supervisoryAuthority,
      documentReferences: [
        { docType: 'PRODUCT_SPEC', docId: generateId('DOC-') },
        { docType: 'RATE_FILING', docId: generateId('DOC-') },
      ],
    },
    ruleSetId: ruleSet.ruleSetId,
    ruleSetVersion: ruleSet.version,
    boundAt: now(),
    boundBy: params.createdBy,
    tags: params.tags ?? [],
    createdAt: now(),
    updatedAt: now(),
    createdBy: params.createdBy,
  };
  productStore.set(product.id, product);
  productCodeIndex.set(params.productCode, product.id);

  recordAuditTrail(product.id, {
    operationType: 'PRODUCT_CREATE',
    operatorId: params.createdBy,
    operatorName: 'SYSTEM',
    afterSnapshot: JSON.parse(JSON.stringify(product)),
    changeReason: '产品创建',
  });

  return product;
}

function buildProductRuleSet(productCode: string, productName: string, createdBy: string): RuleSet {
  return createRuleSet(
    `PROD-${productCode}-ELIGIBILITY`,
    `${productName}产品资格规则集`,
    `PRODUCT:${productCode}`,
    [
      {
        ruleCode: `RULE-${productCode}-SUM-INSURED-MIN`,
        ruleName: '最低保险金额',
        description: '保险金额不得低于10000元',
        ruleType: 'ELIGIBILITY',
        condition: { field: 'sumInsured', operator: 'GTE', value: 10000 },
        action: {
          type: 'REJECT',
          description: '保险金额低于最低要求',
          humanReadable: '保险金额需≥10,000元',
        },
        priority: 10,
        severity: 'BLOCKING',
      },
      {
        ruleCode: `RULE-${productCode}-SUM-INSURED-MAX`,
        ruleName: '最高保险金额',
        description: '保险金额不得超过1000万元',
        ruleType: 'ELIGIBILITY',
        condition: { field: 'sumInsured', operator: 'LTE', value: 10000000 },
        action: {
          type: 'REJECT',
          description: '保险金额超出最高限额',
          humanReadable: '保险金额需≤10,000,000元，超出需人工核保',
        },
        priority: 20,
        severity: 'BLOCKING',
      },
      {
        ruleCode: `RULE-${productCode}-SUM-INSURED-HIGH`,
        ruleName: '高额人工核保',
        description: '保险金额超过300万需人工核保',
        ruleType: 'ELIGIBILITY',
        condition: { field: 'sumInsured', operator: 'GT', value: 3000000 },
        action: {
          type: 'DEFER',
          description: '高额保单需人工核保',
          humanReadable: '保险金额>3,000,000元，转人工核保（需财务问卷/体检）',
          params: { requiredDocs: ['FINANCIAL_STATEMENT', 'PHYSICAL_EXAM'] },
        },
        priority: 30,
        severity: 'WARNING',
      },
    ],
    [`产品${productCode}初始规则集`]
  );
}

export function getProduct(id: string): Product | undefined {
  return productStore.get(id);
}

export function getProductByCode(code: string): Product | undefined {
  const id = productCodeIndex.get(code);
  return id ? productStore.get(id) : undefined;
}

export function listProducts(): Product[] {
  return Array.from(productStore.values());
}

export function updateProductStatus(
  id: string,
  status: Product['status'],
  operatorId: string,
  operatorName: string,
  reason?: string
): Product {
  const product = productStore.get(id);
  if (!product) throw new Error(`Product not found: ${id}`);
  const before = JSON.parse(JSON.stringify(product));
  product.status = status;
  product.updatedAt = now();
  if (status === 'ON_SALE' && !product.effectiveFrom) {
    product.effectiveFrom = now();
  }
  if (status === 'OFF_SALE') {
    product.effectiveTo = now();
  }
  recordAuditTrail(id, {
    operationType: `PRODUCT_STATUS_${status}`,
    operatorId,
    operatorName,
    beforeSnapshot: before,
    afterSnapshot: JSON.parse(JSON.stringify(product)),
    changeReason: reason,
  });
  return product;
}

export function getProductEligibilityCheck(
  product: Product,
  insured: Person,
  applicant: Person,
  asOf: string = now()
): {
  insuredResult: ReturnType<typeof validateAgeEligibility>;
  applicantResult: ReturnType<typeof validateAgeEligibility>;
  overallEligible: boolean;
} {
  const insuredResult = validateAgeEligibility(
    product.ageEligibilityRules,
    'INSURED',
    insured,
    asOf
  );
  const applicantResult = validateAgeEligibility(
    product.ageEligibilityRules,
    'APPLICANT',
    applicant,
    asOf
  );
  return {
    insuredResult,
    applicantResult,
    overallEligible: insuredResult.eligible && applicantResult.eligible,
  };
}

export function getProductCoverages(product: Product) {
  return product.coverageIds
    .map(id => getCoverage(id))
    .filter(Boolean) as ReturnType<typeof getCoverage>[];
}

export { calculateQuote, validateAgeEligibility };
