import type {
  BaseEntity,
  ID,
  DateTime,
  Money,
} from '../../common';

export type RenewalPaymentStatus =
  | 'PENDING'
  | 'NOTIFICATION_SENT'
  | 'PROCESSING'
  | 'AUTO_DEBIT_SUCCESS'
  | 'AUTO_DEBIT_FAILED'
  | 'MANUAL_PAID'
  | 'GRACE_PERIOD'
  | 'AUTO_PREM_LOAN_APPLIED'
  | 'OVERDUE_LAPSED';

export type NotificationChannel = 'SMS' | 'EMAIL' | 'APP_PUSH' | 'POSTAL_MAIL' | 'AGENT_NOTIFICATION';

export interface RenewalNotification extends BaseEntity {
  policyId: ID;
  policyNumber: string;
  notificationType: 'PREMIUM_REMINDER' | 'GRACE_NOTICE' | 'LAPSE_WARNING' | 'LAPSE_CONFIRMATION' | 'REINSTATEMENT_OFFER';
  channel: NotificationChannel;
  recipient: string;
  content: string;
  scheduledAt: DateTime;
  sentAt?: DateTime;
  deliveryStatus: 'PENDING' | 'SENT' | 'DELIVERED' | 'FAILED' | 'READ';
  failureReason?: string;
  referenceBatchId: ID;
}

export interface AutoDebitRequest extends BaseEntity {
  requestId: ID;
  policyId: ID;
  policyNumber: string;
  amount: Money;
  dueDate: DateTime;
  policyYear: number;
  bankAccountLast4: string;
  bankName: string;
  paymentMethod: 'BANK_TRANSFER' | 'CREDIT_CARD' | 'ALIPAY' | 'WECHAT';
  submissionStatus: 'PENDING_SUBMISSION' | 'SUBMITTED' | 'ACK_SUCCESS' | 'ACK_FAILURE';
  submittedAt?: DateTime;
  gatewayResponseCode?: string;
  gatewayResponseMessage?: string;
  retryCount: number;
  nextRetryAt?: DateTime;
  batchId: ID;
}

export interface RenewalBatchItem {
  policyId: ID;
  policyNumber: string;
  insuredName: string;
  premiumDueDate: DateTime;
  premiumAmount: Money;
  policyYear: number;
  currentStatus: string;
  gracePeriodEndDate: DateTime;
  hasAutoDebit: boolean;
  sufficientCashValue: boolean;
  outstandingDays: number;
  actionTaken: RenewalAction;
  actionResult: RenewalActionResult;
  transactionId?: ID;
  detailMessage: string;
  replayed: boolean;
}

export type RenewalAction =
  | 'SKIP_ALREADY_PAID'
  | 'SKIP_NOT_DUE'
  | 'SKIP_LAPSED'
  | 'SKIP_SURRENDERED'
  | 'SEND_PREMIUM_REMINDER'
  | 'ATTEMPT_AUTO_DEBIT'
  | 'APPLY_GRACE_PERIOD'
  | 'APPLY_AUTO_PREMIUM_LOAN'
  | 'LAPSE_POLICY'
  | 'MANUAL_PAYMENT_PENDING'
  | 'SEND_GRACE_NOTICE'
  | 'SEND_LAPSE_WARNING';

export type RenewalActionResult =
  | 'SUCCESS'
  | 'PARTIAL_SUCCESS'
  | 'FAILED'
  | 'SKIPPED'
  | 'REPLAYED_FROM_CACHE';

export interface RenewalBatchSummary {
  batchId: ID;
  batchDate: DateTime;
  batchType: 'REGULAR_RENEWAL' | 'GRACE_PERIOD_SWEEP' | 'LAPSE_SWEEP' | 'MANUAL_TRIGGER';
  totalScanned: number;
  dueForRenewal: number;
  alreadyPaid: number;
  autoDebitAttempted: number;
  autoDebitSuccess: number;
  autoDebitFailed: number;
  gracePeriodEntered: number;
  autoPremLoanApplied: number;
  lapsed: number;
  notificationsSent: number;
  totalPremiumCollected: Money;
  skippedCount: number;
  replayedFromCache: number;
  startTime: DateTime;
  endTime: DateTime;
  durationSeconds: number;
  errors: { policyId: ID; policyNumber: string; error: string }[];
}

export interface AutoPremiumLoanRecord extends BaseEntity {
  policyId: ID;
  policyNumber: string;
  loanId: ID;
  policyYear: number;
  amount: Money;
  interestRate: number;
  premiumCoverageAmount: Money;
  outstandingBalance: Money;
  dueDate: DateTime;
  appliedAt: DateTime;
  repaymentStatus: 'OUTSTANDING' | 'PARTIALLY_REPAID' | 'FULLY_REPAID';
  repaymentDate?: DateTime;
  remarks: string;
}
