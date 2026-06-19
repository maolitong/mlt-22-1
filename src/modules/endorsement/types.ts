import type {
  BaseEntity,
  ID,
  DateTime,
  Money,
  ApprovalStatus,
  Person,
  RuleVersionBinding,
} from '../../common';
import type {
  EndorsementType,
  PolicyRiderInstance,
  PolicyCoverageInstance,
  Beneficiary,
} from '../policy-ledger';
export type { EndorsementType };

export type EndorsementStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UW_REVIEW_REQUIRED'
  | 'UW_APPROVED'
  | 'UW_REJECTED'
  | 'COMPLIANCE_REVIEW'
  | 'APPROVED'
  | 'EFFECTIVE'
  | 'CANCELLED';

export interface BaseEndorsementChange {
  fieldChanged: string;
  oldValue: any;
  newValue: any;
  description: string;
  premiumImpact?: Money;
  cashValueImpact?: Money;
}

export interface SumInsuredChange extends BaseEndorsementChange {
  fieldChanged: 'sumInsured';
  oldValue: Money;
  newValue: Money;
  deltaAmount: Money;
  deltaType: 'INCREASE' | 'DECREASE';
  newAnnualPremium: Money;
  premiumAdjustment: Money;
  affectedCoverageIds: ID[];
  requiresUnderwriting: boolean;
}

export interface RiderChange extends BaseEndorsementChange {
  fieldChanged: 'riders';
  oldValue: PolicyRiderInstance[];
  newValue: PolicyRiderInstance[];
  addedRiders: { riderProductId: ID; sumInsured: Money; premium: Money }[];
  removedRiders: { riderInstanceId: ID; riderProductCode: string; refundAmount: Money }[];
  premiumAdjustment: Money;
  requiresUnderwritingForAdd: boolean;
}

export interface CoverageChange extends BaseEndorsementChange {
  fieldChanged: 'coverages';
  oldValue: PolicyCoverageInstance[];
  newValue: PolicyCoverageInstance[];
  addedCoverages: ID[];
  removedCoverages: ID[];
  exclusionChanges: { coverageId: ID; excluded: boolean; reason?: string }[];
  premiumAdjustment: Money;
}

export interface BeneficiaryChange extends BaseEndorsementChange {
  fieldChanged: 'beneficiaries';
  oldValue: Beneficiary[];
  newValue: Beneficiary[];
  addedBeneficiaries: { person: Person; sharePercent: number }[];
  removedBeneficiaryIds: ID[];
  shareAdjustments: { beneficiaryId: ID; oldShare: number; newShare: number }[];
  requiresIrrevocableConsent: boolean;
}

export interface SurrenderDetails extends BaseEndorsementChange {
  fieldChanged: 'surrender';
  surrenderType: 'FULL' | 'PARTIAL';
  partialAmount?: Money;
  grossCashValue: Money;
  surrenderPenalty: Money;
  penaltyPercent: number;
  outstandingLoanDeducted: Money;
  interestDeducted: Money;
  netPayable: Money;
  paymentMethod: 'BANK_TRANSFER' | 'CHECK' | 'CASH';
  bankAccountLast4?: string;
  beneficiarySigned: boolean;
}

export interface ReinstatementDetails extends BaseEndorsementChange {
  fieldChanged: 'reinstatement';
  lapsedDate: DateTime;
  reinstatementReason: string;
  healthDeclaration: {
    noNewConditions: boolean;
    declaredConditions?: string[];
    signedByApplicant: boolean;
    signedAt: DateTime;
  };
  backPremiums: Money;
  backPremiumInterest: Money;
  interestRate: number;
  totalAmountDue: Money;
  requiredDocuments: { docType: string; uploaded: boolean }[];
  underwritingRecheck: 'NOT_REQUIRED' | 'SIMPLE' | 'FULL';
}

export interface EndorsementApplication extends BaseEntity, RuleVersionBinding {
  endorsementNumber: string;
  policyId: ID;
  policyNumber: string;
  endorsementType: EndorsementType;
  status: EndorsementStatus;
  applicantName: string;
  applicantIdNumber: string;
  requestedAt: DateTime;
  effectiveDate: DateTime;
  changes: (
    | SumInsuredChange
    | RiderChange
    | CoverageChange
    | BeneficiaryChange
    | SurrenderDetails
    | ReinstatementDetails
    | BaseEndorsementChange
  )[];
  totalPremiumAdjustment: Money;
  refundAmount: Money;
  additionalPremium: Money;
  underwritingDecisionId?: ID;
  underwritingNotes?: string;
  complianceCheckPassed: boolean;
  complianceNotes?: string;
  approvalChain: {
    level: number;
    approverRole: string;
    approverId: ID;
    approverName: string;
    decision: ApprovalStatus;
    decidedAt?: DateTime;
    comments?: string;
  }[];
  signedBy: {
    applicant: boolean;
    applicantSignedAt?: DateTime;
    insured: boolean;
    insuredSignedAt?: DateTime;
    agent: boolean;
    agentCode?: string;
  };
  processingFee: Money;
  remarks?: string;
  rejectionReason?: string;
}

export interface ReinstatementAssessment {
  eligible: boolean;
  reasons: string[];
  lapsedDays: number;
  maxAllowedDays: number;
  backPremiumsDue: Money;
  interestDue: Money;
  totalDue: Money;
  requiredUwLevel: 'NONE' | 'SIMPLE_DECLARATION' | 'FULL_UW';
  requiredDocuments: string[];
}

export interface SurrenderQuote {
  quotedAt: DateTime;
  policyYear: number;
  grossCashValue: Money;
  surrenderPenaltyPercent: number;
  surrenderPenaltyAmount: Money;
  outstandingPrincipal: Money;
  outstandingInterest: Money;
  partialWithdrawalPenalty?: Money;
  processingFee: Money;
  netPayable: Money;
  alternativeOptions: {
    option: string;
    description: string;
    amount?: Money;
  }[];
  warnings: string[];
}
