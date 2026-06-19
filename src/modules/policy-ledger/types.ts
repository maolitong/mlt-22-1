import type {
  BaseEntity,
  ID,
  DateTime,
  Person,
  Money,
  RuleVersionBinding,
  Gender,
} from '../../common';
export type { Person };

export type PolicyStatus =
  | 'PENDING_ISSUANCE'
  | 'AWAITING_PAYMENT'
  | 'IN_FORCE'
  | 'GRACE_PERIOD'
  | 'LAPSED'
  | 'REINSTATED'
  | 'SURRENDERED'
  | 'PAID_UP'
  | 'MATURED'
  | 'DEATH_CLAIMED'
  | 'CANCELLED';

export type PolicyStatusTransition =
  | 'ISSUE'
  | 'RECEIVE_PREMIUM'
  | 'ENTER_GRACE'
  | 'LAPSE'
  | 'REINSTATE'
  | 'SURRENDER'
  | 'MATURE'
  | 'PAY_DEATH_CLAIM'
  | 'CANCEL';

export type BeneficiaryType = 'PRIMARY' | 'CONTINGENT' | 'IRREVOCABLE';

export type BeneficiaryRelationship =
  | 'SPOUSE'
  | 'CHILD'
  | 'PARENT'
  | 'SIBLING'
  | 'GRANDCHILD'
  | 'GRANDPARENT'
  | 'OTHER_RELATIVE'
  | 'NON_RELATIVE'
  | 'ESTATE'
  | 'TRUST';

export type EndorsementType =
  | 'ADD_RIDER'
  | 'REMOVE_RIDER'
  | 'INCREASE_SUM_INSURED'
  | 'DECREASE_SUM_INSURED'
  | 'CHANGE_PAYMENT_TERM'
  | 'CHANGE_ADDRESS'
  | 'CHANGE_BENEFICIARY'
  | 'CHANGE_CONTACT'
  | 'CHANGE_PAYMENT_METHOD'
  | 'LOAN'
  | 'PARTIAL_WITHDRAWAL'
  | 'NAME_CORRECTION'
  | 'OTHER';

export interface Beneficiary extends BaseEntity {
  policyId: ID;
  beneficiaryType: BeneficiaryType;
  sharePercent: number;
  orderNumber: number;
  relationship: BeneficiaryRelationship;
  person: Omit<Person, 'phone' | 'address'> & { phone?: string; address?: string };
  isTrust: boolean;
  trustName?: string;
  remarks?: string;
}

export interface PolicyCoverageInstance extends BaseEntity {
  policyId: ID;
  coverageId: ID;
  coverageCode: string;
  coverageName: string;
  coverageType: string;
  sumInsured: Money;
  premium: Money;
  loadingPercent: number;
  excluded: boolean;
  excludedReason?: string;
  waitingPeriodDays: number;
  waitingPeriodEndDate: DateTime;
  deductibleConfigId?: ID;
}

export interface PolicyRiderInstance extends BaseEntity {
  policyId: ID;
  riderProductId: ID;
  riderProductCode: string;
  riderProductName: string;
  sumInsured: Money;
  annualPremium: Money;
  effectiveDate: DateTime;
  expiryDate: DateTime;
  coverageInstances: PolicyCoverageInstance[];
}

export interface PolicyPremiumSchedule {
  policyYear: number;
  dueDate: DateTime;
  annualPremium: Money;
  paymentStatus: 'PENDING' | 'PAID' | 'OVERDUE' | 'GRACE_PERIOD' | 'LAPSED';
  paidAt?: DateTime;
  paymentMethod?: string;
  paymentTransactionId?: ID;
  gracePeriodEndDate: DateTime;
  autoPayEnabled: boolean;
}

export interface CashValueEntry {
  policyYear: number;
  asOfDate: DateTime;
  cashValue: Money;
  surrenderValue: Money;
  loanValue: Money;
  premiumPaidToDate: Money;
  guaranteedCashValue: Money;
  nonGuaranteedBonus: Money;
}

export interface PolicyLedgerEntry extends BaseEntity {
  policyId: ID;
  entryType:
    | 'PREMIUM_RECEIVED'
    | 'PREMIUM_REFUND'
    | 'CLAIM_PAID'
    | 'SURRENDER_PAID'
    | 'SURRENDER_CHARGE'
    | 'BONUS_CREDITED'
    | 'LOAN_GRANTED'
    | 'LOAN_REPAYMENT'
    | 'LOAN_INTEREST'
    | 'PARTIAL_WITHDRAWAL'
    | 'ENDORSEMENT_PREMIUM_ADJUSTMENT'
    | 'AUTO_PREMIUM_LOAN';
  amount: Money;
  direction: 'DEBIT' | 'CREDIT';
  transactionDate: DateTime;
  referenceId?: ID;
  referenceType?: string;
  balanceAfter: Money;
  remarks?: string;
  accountingPeriod: string;
}

export interface PolicyApplication extends BaseEntity, RuleVersionBinding {
  applicationNumber: string;
  applicant: Person;
  insured: Person;
  productId: ID;
  productCode: string;
  productName: string;
  sumInsured: Money;
  policyTerm: { value: number; unit: string };
  paymentTerm: { value: number; unit: string };
  selectedCoverageIds: ID[];
  selectedRiderProductIds: ID[];
  underwritingDecisionId?: ID;
  manualWorkorderId?: ID;
  applicationStatus:
    | 'DRAFT'
    | 'SUBMITTED'
    | 'UW_IN_PROGRESS'
    | 'UW_APPROVED'
    | 'UW_REJECTED'
    | 'READY_TO_ISSUE'
    | 'ISSUED'
    | 'CANCELLED';
  quotedAnnualPremium: Money;
  quotedLoadingPercent: number;
  healthLoadingFactors: string[];
  excludedCoverageCodes: string[];
  salesChannel: string;
  agentCode?: string;
  branchCode: string;
  regulatoryReportingFields: Record<string, any>;
}

export interface Policy extends BaseEntity, RuleVersionBinding {
  policyNumber: string;
  applicationId: ID;
  applicant: Person;
  insured: Person;
  productId: ID;
  productCode: string;
  productName: string;
  productCategory: string;
  policyStatus: PolicyStatus;
  effectiveDate: DateTime;
  expiryDate: DateTime;
  maturityDate: DateTime;
  sumInsured: Money;
  originalSumInsured: Money;
  policyTermYears: number;
  paymentTermYears: number;
  paymentTermRemainingYears: number;
  annualPremium: Money;
  modalPremium: Money;
  paymentFrequency: 'ANNUAL' | 'SEMI_ANNUAL' | 'QUARTERLY' | 'MONTHLY' | 'SINGLE';
  loadingPercent: number;
  gracePeriodDays: number;
  reinstatementMaxDays: number;
  autoReinstatementAllowed: boolean;
  autoPremiumLoanEnabled: boolean;
  automaticBankTransferEnabled: boolean;
  bankAccountLast4?: string;
  coverageInstances: PolicyCoverageInstance[];
  riderInstances: PolicyRiderInstance[];
  beneficiaries: Beneficiary[];
  premiumSchedule: PolicyPremiumSchedule[];
  currentPolicyYear: number;
  nextPremiumDueDate?: DateTime;
  lastPremiumPaidDate?: DateTime;
  totalPremiumsPaid: Money;
  cashValueBalance: Money;
  surrenderPenaltyPercent: number;
  outstandingLoanAmount: Money;
  loanInterestRate: number;
  statusHistory: {
    status: PolicyStatus;
    transition: PolicyStatusTransition | 'INIT';
    fromStatus?: PolicyStatus;
    effectiveAt: DateTime;
    operatorId: ID;
    operatorName: string;
    remarks?: string;
  }[];
  lastEndorsementNumber?: string;
  endorsementCount: number;
  salesChannel: string;
  agentCode?: string;
  branchCode: string;
  regulatoryReportingFields: Record<string, any>;
}
