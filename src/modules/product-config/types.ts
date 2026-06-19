import type { BaseEntity, ID, Version, Money, Percent, DateTime, RuleVersionBinding, Person } from '../../common';
export type { Person, Money, ID, DateTime, Version, Percent };

export type ProductCategory =
  | 'LIFE'
  | 'HEALTH'
  | 'ACCIDENT'
  | 'ANNUITY'
  | 'CRITICAL_ILLNESS'
  | 'MEDICAL';

export type ProductType = 'MAIN' | 'RIDING';

export type PaymentTermUnit = 'YEAR' | 'MONTH' | 'ONCE';

export type PolicyTermUnit = 'YEAR' | 'MONTH' | 'WHOLE_LIFE' | 'TO_AGE';

export type DeductibleType = 'FIXED' | 'PERCENT' | 'PER_EVENT' | 'ANNUAL_AGGREGATE';

export type WaitingPeriodType = 'DISEASE' | 'SURGERY' | 'DEATH' | 'GENERAL';

export type AgeEligibilityTarget = 'INSURED' | 'APPLICANT' | 'BENEFICIARY';

export interface Coverage extends BaseEntity {
  coverageCode: string;
  coverageName: string;
  coverageType: 'DEATH' | 'CRITICAL_ILLNESS' | 'MEDICAL' | 'HOSPITALIZATION' | 'ACCIDENT' | 'SURVIVAL' | 'ANNUITY' | 'DISABILITY' | 'OTHER';
  description: string;
  sumInsured: Money;
  premiumRate: Percent;
  isMandatory: boolean;
  deductibleConfigId?: ID;
  waitingPeriodConfigId?: ID;
  exclusions: CoverageExclusion[];
  metadata: Record<string, any>;
}

export interface CoverageExclusion {
  exclusionCode: string;
  exclusionName: string;
  description: string;
  effectivePeriodDays?: number;
}

export interface DeductibleConfig extends BaseEntity {
  deductibleCode: string;
  deductibleName: string;
  deductibleType: DeductibleType;
  fixedAmount?: Money;
  percentOfClaim?: Percent;
  annualAggregateCap?: Money;
  perEventCap?: Money;
  description: string;
}

export interface WaitingPeriodConfig extends BaseEntity {
  waitingPeriodCode: string;
  waitingPeriodName: string;
  waitingPeriodType: WaitingPeriodType;
  waitingDays: number;
  description: string;
  appliesToCoverageTypes: string[];
}

export interface AgeEligibilityRule {
  target: AgeEligibilityTarget;
  minAge: number;
  maxAge: number;
  minAgeAtMaturity?: number;
  maxAgeAtMaturity?: number;
  description: string;
}

export interface ProductPricingConfig {
  premiumCalculationMethod: 'SUM_INSURED_RATE' | 'TABLE_RATE' | 'COMMUNITY_RATE';
  baseRateTable?: Record<string, any>;
  loadingFactors?: Record<string, Percent>;
  discountFactors?: Record<string, Percent>;
  roundingMethod: 'FLOOR' | 'CEIL' | 'HALF_UP';
  roundingPrecision: number;
}

export interface Product extends BaseEntity, RuleVersionBinding {
  productCode: string;
  productName: string;
  productCategory: ProductCategory;
  productType: ProductType;
  shortName: string;
  description: string;
  regulatoryProductCode: string;
  coverageIds: ID[];
  defaultCoverageIds: ID[];
  eligibleRiderProductIds: ID[];
  ageEligibilityRules: AgeEligibilityRule[];
  pricing: ProductPricingConfig;
  policyTermOptions: { value: number; unit: PolicyTermUnit }[];
  defaultPolicyTerm: { value: number; unit: PolicyTermUnit };
  paymentTermOptions: { value: number; unit: PaymentTermUnit }[];
  defaultPaymentTerm: { value: number; unit: PaymentTermUnit };
  gracePeriodDays: number;
  autoReinstatementAllowed: boolean;
  reinstatementMaxDays: number;
  surrenderAllowed: boolean;
  surrenderPenaltySchedule?: { yearFrom: number; yearTo: number; penaltyPercent: Percent }[];
  status: 'DRAFT' | 'APPROVED' | 'ON_SALE' | 'SUSPENDED' | 'OFF_SALE' | 'ARCHIVED';
  effectiveFrom: DateTime;
  effectiveTo?: DateTime;
  regulatoryFiling: RegulatoryFilingInfo;
  tags: string[];
}

export interface RegulatoryFilingInfo {
  filingNumber: string;
  filingDate: DateTime;
  approvedBy: string;
  approvalDate: DateTime;
  supervisoryAuthority: string;
  documentReferences: { docType: string; docId: string }[];
}

export interface ProductQuoteInput {
  productId: ID;
  sumInsured: Money;
  policyTerm: { value: number; unit: PolicyTermUnit };
  paymentTerm: { value: number; unit: PaymentTermUnit };
  insuredAge: number;
  insuredGender: 'MALE' | 'FEMALE';
  healthLoadingFactors?: string[];
  selectedCoverageIds?: ID[];
  selectedRiderProductIds?: ID[];
}

export interface ProductQuoteResult {
  quotedAt: DateTime;
  productVersion: Version;
  annualPremium: Money;
  modalPremium: Money;
  premiumBreakdown: {
    coverageId: ID;
    coverageName: string;
    basePremium: Money;
    loadingPremium: Money;
    discount: Money;
    netPremium: Money;
  }[];
  riderPremiums: {
    riderProductId: ID;
    riderProductName: string;
    premium: Money;
  }[];
  totalAnnualPremium: Money;
  totalModalPremium: Money;
  warnings: string[];
}
