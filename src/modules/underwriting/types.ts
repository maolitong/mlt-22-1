import type { BaseEntity, ID, DateTime, Person, RuleVersionBinding, ApprovalStatus } from '../../common';

export type QuestionType = 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE' | 'BOOLEAN' | 'TEXT' | 'NUMBER' | 'DATE';

export type UnderwritingFactorType =
  | 'HEALTH_DISCLOSURE'
  | 'LIFESTYLE'
  | 'FINANCIAL'
  | 'OCCUPATION'
  | 'HABIT'
  | 'FAMILY_HISTORY'
  | 'TRAVEL'
  | 'INSURANCE_HISTORY';

export interface QuestionOption {
  optionId: ID;
  optionCode: string;
  optionText: string;
  score?: number;
  flag?: 'NORMAL' | 'ATTENTION' | 'RISK' | 'CRITICAL';
  nextQuestionId?: ID;
  triggerRuleIds?: ID[];
}

export interface QuestionCondition {
  dependsOnQuestionId: ID;
  expectedOptionCodes?: string[];
  expectedValue?: any;
  operator: 'EQ' | 'NE' | 'IN' | 'NOT_IN' | 'GTE' | 'LTE';
}

export interface Question extends BaseEntity {
  questionCode: string;
  sectionId: ID;
  sectionTitle: string;
  sectionOrder: number;
  questionOrder: number;
  questionText: string;
  questionType: QuestionType;
  factorType: UnderwritingFactorType;
  options?: QuestionOption[];
  placeholder?: string;
  helpText?: string;
  isRequired: boolean;
  conditions?: QuestionCondition[];
  applicableProductCategories?: string[];
  minValue?: number;
  maxValue?: number;
}

export interface QuestionnaireSection {
  sectionId: ID;
  sectionCode: string;
  sectionTitle: string;
  sectionDescription: string;
  sectionOrder: number;
  applicableProductCategories?: string[];
}

export interface QuestionnaireTemplate extends BaseEntity, RuleVersionBinding {
  templateCode: string;
  templateName: string;
  templateVersion: string;
  applicableProductCategories: string[];
  applicableProductIds?: ID[];
  sections: QuestionnaireSection[];
  questions: Question[];
  description: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
}

export interface QuestionAnswer {
  questionId: ID;
  questionCode: string;
  answerType: QuestionType;
  selectedOptionCodes?: string[];
  textValue?: string;
  numberValue?: number;
  dateValue?: DateTime;
  booleanValue?: boolean;
  answeredAt: DateTime;
}

export interface QuestionnaireSubmission {
  submissionId: ID;
  templateId: ID;
  templateVersion: string;
  applicant: Person;
  insured: Person;
  answers: QuestionAnswer[];
  completedQuestionsOrder: ID[];
  skippedQuestionIds: ID[];
  submittedAt: DateTime;
  healthDeclaration: {
    declaredTrue: boolean;
    signedBy: string;
    signedAt: DateTime;
    electronicSignature?: string;
  };
}

export interface UnderwritingHealthFactor {
  factorCode: string;
  factorName: string;
  factorType: UnderwritingFactorType;
  severity: 'NONE' | 'MILD' | 'MODERATE' | 'SEVERE' | 'CRITICAL';
  sourceQuestionIds: ID[];
  rawAnswerValues: any[];
  description: string;
  loadingPercent?: number;
  excludeCoverageCodes?: string[];
}

export interface UnderwritingDecision {
  decisionId: ID;
  policyApplicationId?: ID;
  questionnaireSubmissionId: ID;
  decision: Exclude<ApprovalStatus, 'PENDING'>;
  overallDescription: string;
  finalApproval: 'STANDARD' | 'SUBSTANDARD_A' | 'SUBSTANDARD_B' | 'SUBSTANDARD_C' | 'RATED_UP' | 'EXCLUSION' | 'DECLINED';
  overallLoadingPercent: number;
  excludedCoverageCodes: string[];
  requiredDocuments: RequiredDocument[];
  healthFactors: UnderwritingHealthFactor[];
  ruleTraces: {
    ruleId: ID;
    ruleCode: string;
    ruleName: string;
    matched: boolean;
    matchedEvidence: any;
    impact: string;
  }[];
  decisionSnapshot: Record<string, any>;
  madeAt: DateTime;
  madeBy?: ID;
  isManualDecision: boolean;
  manualWorkorderId?: ID;
}

export interface RequiredDocument {
  documentType: string;
  documentName: string;
  description: string;
  isMandatory: boolean;
  dueDays: number;
  placeholderUrl: string;
}

export interface ManualUnderwritingWorkorder extends BaseEntity {
  workorderNumber: string;
  workorderType: 'UNDERWRITING_REVIEW' | 'DOCUMENT_VERIFICATION' | 'MEDICAL_EXAM_REVIEW' | 'FINANCIAL_REVIEW' | 'FIELD_INVESTIGATION';
  source: 'AUTO_TRIGGERED' | 'AGENT_REQUESTED' | 'COMPLIANCE_REVIEW';
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
  status: 'NEW' | 'CLAIMED' | 'IN_PROGRESS' | 'PENDING_DOCS' | 'AWAITING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'RETURNED' | 'CLOSED';
  policyApplicationId: ID;
  insuredName: string;
  productName: string;
  sumInsured: number;
  assignedTo?: ID;
  assignedToName?: string;
  assignedAt?: DateTime;
  claimedBy?: ID;
  claimedByName?: string;
  claimedAt?: DateTime;
  completedAt?: DateTime;
  slaDeadline: DateTime;
  reviewReasons: string[];
  requiredDocuments: RequiredDocument[];
  uploadedDocumentIds: ID[];
  reviewNotes: {
    noteId: ID;
    author: string;
    content: string;
    createdAt: DateTime;
    decisionSuggestion?: string;
  }[];
  decision?: {
    finalApproval: UnderwritingDecision['finalApproval'];
    loadingPercent: number;
    excludedCoverageCodes: string[];
    decisionComment: string;
    approvedAt: DateTime;
    approvedBy: ID;
    approvedByName: string;
  };
  escalationLevel: 0 | 1 | 2 | 3;
}

export interface MedicalImageDocument extends BaseEntity {
  documentNumber: string;
  documentType:
    | 'ID_FRONT'
    | 'ID_BACK'
    | 'HEALTH_REPORT'
    | 'PHYSICAL_EXAM'
    | 'MEDICAL_RECORD'
    | 'DISCHARGE_SUMMARY'
    | 'LAB_REPORT'
    | 'IMAGING_REPORT'
    | 'FINANCIAL_PROOF'
    | 'INCOME_PROOF'
    | 'SIGNATURE_FORM'
    | 'OTHER';
  title: string;
  description?: string;
  placeholderFileName: string;
  placeholderFileSize: number;
  ocrExtractedData?: Record<string, any>;
  verificationStatus: 'NOT_REQUIRED' | 'PENDING' | 'VERIFIED' | 'REJECTED' | 'AWAITING_REUPLOAD';
  verificationNotes?: string;
  verifiedBy?: ID;
  verifiedByName?: string;
  verifiedAt?: DateTime;
  expirationDate?: DateTime;
  tags: string[];
  linkedEntityType: 'POLICY_APPLICATION' | 'CLAIM' | 'MANUAL_WORKORDER';
  linkedEntityId: ID;
}
