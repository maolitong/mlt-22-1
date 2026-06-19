export type ID = string;
export type DateTime = string;
export type Version = string;
export type Money = number;
export type Percent = number;

export interface BaseEntity {
  id: ID;
  createdAt: DateTime;
  updatedAt: DateTime;
  createdBy: ID;
}

export interface AuditTrail {
  operationType: string;
  operatorId: ID;
  operatorName: string;
  operatedAt: DateTime;
  beforeSnapshot?: Record<string, any>;
  afterSnapshot: Record<string, any>;
  changeReason?: string;
  traceId: ID;
  ipAddress?: string;
}

export interface RuleVersionBinding {
  ruleSetId: ID;
  ruleSetVersion: Version;
  boundAt: DateTime;
  boundBy: ID;
}

export type ApprovalStatus =
  | 'PENDING'
  | 'AUTO_APPROVED'
  | 'MANUAL_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'RETURNED';

export interface IdempotentRequest {
  requestId: ID;
  resourceType: string;
  operation: string;
  processedAt?: DateTime;
  resultHash?: string;
}

export enum Gender {
  MALE = 'MALE',
  FEMALE = 'FEMALE',
  UNKNOWN = 'UNKNOWN',
}

export interface Person {
  name: string;
  idType: string;
  idNumber: string;
  gender: Gender;
  birthDate: DateTime;
  phone?: string;
  address?: string;
}

export type Currency = 'CNY' | 'USD' | 'HKD';

export interface MonetaryAmount {
  amount: Money;
  currency: Currency;
}
