import type {
  BaseEntity,
  ID,
  DateTime,
  Money,
  Person,
  AuditTrail,
} from '../../common';

export type ClaimStatus =
  | 'REPORTED'
  | 'REGISTERED'
  | 'DOCUMENTS_PENDING'
  | 'DOCUMENTS_RECEIVED'
  | 'INVESTIGATING'
  | 'ASSESSING'
  | 'APPROVED'
  | 'PARTIALLY_APPROVED'
  | 'REJECTED'
  | 'PAID'
  | 'APPEALED'
  | 'CLOSED';

export type ClaimType =
  | 'DEATH'
  | 'CRITICAL_ILLNESS'
  | 'HOSPITALIZATION'
  | 'SURGERY'
  | 'ACCIDENT_DEATH'
  | 'ACCIDENT_DISABILITY'
  | 'MEDICAL_REIMBURSEMENT'
  | 'ANNUITY_PAYMENT'
  | 'MATURITY'
  | 'SURRENDER_VALUE'
  | 'OTHER';

export type RegulatoryReportType =
  | 'CBIRC_DAILY_TRANSACTION'
  | 'CBIRC_MONTHLY_PREMIUM'
  | 'CBIRC_QUARTERLY_SOLVENCY'
  | 'CBIRC_ANNUAL_PRODUCT'
  | 'ANTI_MONEY_LAUNDERING'
  | 'CUSTOMER_PROTECTION'
  | 'SALES_CONDUCT'
  | 'CLAIM_SETTLEMENT'
  | 'TAX_REPORTING';

export interface RegulatoryReportingRecord extends BaseEntity {
  reportId: ID;
  reportType: RegulatoryReportType;
  reportingPeriod: string;
  submissionDate: DateTime;
  dueDate: DateTime;
  status: 'DRAFT' | 'GENERATED' | 'VALIDATED' | 'SUBMITTED' | 'ACKNOWLEDGED' | 'REJECTED' | 'CORRECTED';
  dataVersion: string;
  recordCount: number;
  totalAmount: Money;
  schemaVersion: string;
  supervisoryAuthority: string;
  validationErrors: {
    field: string;
    recordId?: ID;
    errorCode: string;
    errorMessage: string;
    severity: 'WARNING' | 'ERROR' | 'CRITICAL';
  }[];
  hashDigest: string;
  signedBy: ID;
  signedByName: string;
  acknowledgementId?: string;
  correctionNotes?: string;
  attachments: {
    documentType: string;
    fileId: ID;
    fileName: string;
  }[];
}

export interface ClaimRegistration extends BaseEntity {
  claimNumber: string;
  caseNumber: string;
  policyId: ID;
  policyNumber: string;
  claimant: Person & { relationship: string };
  insuredAtEvent: Person;
  reportSource: 'CUSTOMER_CALL' | 'ONLINE_PORTAL' | 'AGENT' | 'BRANCH' | 'THIRD_PARTY';
  reporterName: string;
  reporterPhone: string;
  reporterRelationship: string;
  dateReported: DateTime;
  incidentDateTime: DateTime;
  incidentDescription: string;
  claimType: ClaimType;
  claimedAmount: Money;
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
  claimStatus: ClaimStatus;
  assignedAdjuster?: ID;
  assignedAdjusterName?: string;
  requiredDocuments: {
    documentType: string;
    documentName: string;
    required: boolean;
    received: boolean;
    receivedDate?: DateTime;
  }[];
  reserveAmount: Money;
  initialAssessment?: string;
  slaDueDate: DateTime;
  referralReasons?: string[];
  escalationLevel: 0 | 1 | 2;
  internalNotes: {
    authorId: ID;
    authorName: string;
    note: string;
    timestamp: DateTime;
    visibility: 'INTERNAL' | 'EXTERNAL';
  }[];
}

export interface AuditSearchCriteria {
  entityId?: ID;
  entityType?: string;
  operationType?: string;
  operatorId?: ID;
  fromDate?: DateTime;
  toDate?: DateTime;
  keyword?: string;
  changeReason?: string;
}

export interface ComplianceCheckResult {
  checkId: ID;
  checkType: string;
  checkName: string;
  entityType: string;
  entityId: ID;
  passed: boolean;
  severity: 'INFO' | 'WARNING' | 'NON_COMPLIANT' | 'BLOCKING';
  findings: {
    field?: string;
    ruleId?: string;
    message: string;
    remediationSteps?: string[];
  }[];
  checkedAt: DateTime;
  checkedBy: string;
}

export interface RegulatoryClaimReportData {
  caseNumber: string;
  policyNumber: string;
  productCode: string;
  claimType: ClaimType;
  dateReported: string;
  dateIncident: string;
  dateDecision: string;
  datePaid?: string;
  claimedAmount: number;
  approvedAmount: number;
  paidAmount: number;
  decisionType: 'FULL' | 'PARTIAL' | 'REJECT' | 'ABANDONED';
  rejectionReasonCode?: string;
  rejectionReason?: string;
  processingDays: number;
  slaCompliant: boolean;
  insuredAge: number;
  insuredGender: string;
  reportingQuarter: string;
  reportingYear: number;
}
