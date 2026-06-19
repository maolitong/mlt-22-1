import type {
  Policy,
  PolicyPremiumSchedule,
} from '../policy-ledger';
import type {
  RenewalBatchItem,
  RenewalBatchSummary,
  RenewalAction,
  RenewalActionResult,
  AutoPremiumLoanRecord,
  RenewalNotification,
  AutoDebitRequest,
} from './types';
import {
  transitionPolicyStatus,
  createLedgerEntry,
} from '../policy-ledger';
import {
  IdempotentBatchProcessor,
  generateId,
  now,
  addDays,
  type ID,
  type Money,
  type DateTime,
} from '../../common';

type PolicyForRenewal = Pick<
  Policy,
  | 'id'
  | 'policyNumber'
  | 'insured'
  | 'applicant'
  | 'policyStatus'
  | 'premiumSchedule'
  | 'nextPremiumDueDate'
  | 'annualPremium'
  | 'gracePeriodDays'
  | 'autoPremiumLoanEnabled'
  | 'cashValueBalance'
  | 'outstandingLoanAmount'
  | 'automaticBankTransferEnabled'
  | 'bankAccountLast4'
>;

interface RenewalBatchInput {
  policy: PolicyForRenewal;
  processingDate: DateTime;
}

interface RenewalBatchOutput {
  item: RenewalBatchItem;
  policyUpdates: {
    newPremiumScheduleStatus?: PolicyPremiumSchedule['paymentStatus'];
    newPolicyStatus?: Policy['policyStatus'];
    newLastPaidDate?: DateTime;
    newNextDueDate?: DateTime;
    newOutstandingLoan?: Money;
  };
  notifications: RenewalNotification[];
  debitRequests: AutoDebitRequest[];
  loanRecord?: AutoPremiumLoanRecord;
}

export class RenewalBatchProcessor extends IdempotentBatchProcessor<RenewalBatchInput, RenewalBatchOutput> {
  private readonly operatorId: ID;
  private readonly operatorName: string;
  private notifications: RenewalNotification[] = [];
  private debitRequests: AutoDebitRequest[] = [];
  private errors: { policyId: ID; policyNumber: string; error: string }[] = [];

  constructor(
    operatorId: ID,
    operatorName: string,
  ) {
    super('RENEWAL', 'PROCESS');
    this.operatorId = operatorId;
    this.operatorName = operatorName;
  }

  protected getItemKey(item: RenewalBatchInput): string {
    return item.policy.id;
  }

  protected processItem(
    item: RenewalBatchInput,
    batchDate: DateTime
  ): RenewalBatchOutput {
    const { policy, processingDate } = item;
    const baseItem: RenewalBatchItem = {
      policyId: policy.id,
      policyNumber: policy.policyNumber,
      insuredName: policy.insured.name,
      premiumDueDate: policy.nextPremiumDueDate ?? policy.premiumSchedule[0]?.dueDate ?? processingDate,
      premiumAmount: policy.annualPremium,
      policyYear: this.getPolicyYearFromSchedule(policy),
      currentStatus: policy.policyStatus,
      gracePeriodEndDate: this.getGraceEndDate(policy),
      hasAutoDebit: policy.automaticBankTransferEnabled,
      sufficientCashValue: policy.cashValueBalance >= policy.annualPremium,
      outstandingDays: this.getDaysBetween(processingDate, policy.nextPremiumDueDate),
      actionTaken: 'SKIP_NOT_DUE',
      actionResult: 'SKIPPED',
      detailMessage: '',
      replayed: false,
    };

    const result: RenewalBatchOutput = {
      item: baseItem,
      policyUpdates: {},
      notifications: [],
      debitRequests: [],
    };

    try {
      this.executeRenewalLogic(policy, processingDate, result, batchDate);
    } catch (err: any) {
      result.item.detailMessage = `处理异常: ${err.message}`;
      this.errors.push({
        policyId: policy.id,
        policyNumber: policy.policyNumber,
        error: err.message,
      });
    }

    return result;
  }

  private executeRenewalLogic(
    policy: PolicyForRenewal,
    processingDate: DateTime,
    result: RenewalBatchOutput,
    batchDate: DateTime
  ): void {
    const item = result.item;
    const today = new Date(processingDate);
    const dueDate = new Date(policy.nextPremiumDueDate ?? policy.premiumSchedule[0]?.dueDate ?? processingDate);
    const graceEnd = new Date(dueDate);
    graceEnd.setDate(graceEnd.getDate() + policy.gracePeriodDays);

    if (policy.policyStatus === 'SURRENDERED' ||
        policy.policyStatus === 'LAPSED' ||
        policy.policyStatus === 'MATURED' ||
        policy.policyStatus === 'DEATH_CLAIMED' ||
        policy.policyStatus === 'CANCELLED') {
      item.actionTaken = policy.policyStatus === 'LAPSED' ? 'SKIP_LAPSED' : 'SKIP_SURRENDERED';
      item.actionResult = 'SKIPPED';
      item.detailMessage = `保单状态[${policy.policyStatus}]，跳过续期`;
      return;
    }

    const unpaid = policy.premiumSchedule.find(s =>
      s.paymentStatus === 'PENDING' || s.paymentStatus === 'OVERDUE' || s.paymentStatus === 'GRACE_PERIOD'
    );

    if (!unpaid) {
      item.actionTaken = 'SKIP_ALREADY_PAID';
      item.actionResult = 'SKIPPED';
      item.detailMessage = '所有保费已缴清';
      return;
    }

    if (unpaid.paymentStatus === 'PAID') {
      item.actionTaken = 'SKIP_ALREADY_PAID';
      item.actionResult = 'SKIPPED';
      item.detailMessage = '本期保费已缴清';
      return;
    }

    item.policyYear = unpaid.policyYear;
    item.premiumDueDate = unpaid.dueDate;
    item.gracePeriodEndDate = unpaid.gracePeriodEndDate;
    item.premiumAmount = unpaid.annualPremium;
    item.currentStatus = unpaid.paymentStatus;
    item.outstandingDays = this.getDaysBetween(processingDate, unpaid.dueDate);

    const daysPastDue = item.outstandingDays;

    if (daysPastDue < -15) {
      this.sendPremiumReminder(policy, item, result, batchDate);
      return;
    }

    if (daysPastDue >= -15 && daysPastDue < 0) {
      this.sendPremiumReminder(policy, item, result, batchDate, 'URGENT');
      return;
    }

    if (daysPastDue >= 0 && daysPastDue < policy.gracePeriodDays) {
      if (policy.automaticBankTransferEnabled && unpaid.paymentStatus === 'PENDING') {
      this.attemptAutoDebit(policy, unpaid, item, result, batchDate);
      if (result.item.actionResult === 'SUCCESS') return;
    }
      this.enterGracePeriod(policy, unpaid, item, result);
      this.sendGraceNotice(policy, item, result, batchDate);
      return;
    }

    if (daysPastDue >= policy.gracePeriodDays && daysPastDue < policy.gracePeriodDays + 5) {
      if (policy.autoPremiumLoanEnabled && policy.cashValueBalance >= unpaid.annualPremium) {
        this.applyAutoPremiumLoan(policy, unpaid, item, result);
        return;
      }
      this.sendLapseWarning(policy, item, result, batchDate);
      return;
    }

    if (daysPastDue >= policy.gracePeriodDays + 5) {
      this.lapsePolicy(policy, unpaid, item, result);
      return;
    }
  }

  private sendPremiumReminder(
    policy: PolicyForRenewal,
    item: RenewalBatchItem,
    result: RenewalBatchOutput,
    batchDate: DateTime,
    urgency: 'NORMAL' | 'URGENT' = 'NORMAL'
  ): void {
    const template = urgency === 'URGENT'
      ? `【紧急提醒】尊敬的${policy.insured.name}，您的保单${policy.policyNumber}保费¥${item.premiumAmount.toLocaleString()}将于${item.premiumDueDate.slice(0, 10)}到期，请及时缴费避免保障中断。`
      : `【温馨提醒】尊敬的${policy.insured.name}，您的保单${policy.policyNumber}保费¥${item.premiumAmount.toLocaleString()}将于${item.premiumDueDate.slice(0, 10)}到期，请您留意。`;

    const notif: RenewalNotification = {
      id: generateId('NOT-'),
      policyId: policy.id,
      policyNumber: policy.policyNumber,
      notificationType: 'PREMIUM_REMINDER',
      channel: 'SMS',
      recipient: policy.insured.phone ?? policy.applicant?.phone ?? 'UNKNOWN',
      content: template,
      scheduledAt: batchDate,
      sentAt: batchDate,
      deliveryStatus: 'SENT',
      referenceBatchId: this.generateBatchRequestId(batchDate, 'RENEWAL'),
      createdAt: batchDate,
      updatedAt: batchDate,
      createdBy: this.operatorId,
    };
    result.notifications.push(notif);
    this.notifications.push(notif);
    item.actionTaken = 'SEND_PREMIUM_REMINDER';
    item.actionResult = 'SUCCESS';
    item.detailMessage = `已发送${urgency === 'URGENT' ? '紧急' : ''}缴费提醒短信`;
  }

  private attemptAutoDebit(
    policy: PolicyForRenewal,
    unpaid: PolicyPremiumSchedule,
    item: RenewalBatchItem,
    result: RenewalBatchOutput,
    batchDate: DateTime
  ): void {
    const success = Math.random() > 0.3;
    const request: AutoDebitRequest = {
      id: generateId('DEB-'),
      requestId: generateId('REQ-'),
      policyId: policy.id,
      policyNumber: policy.policyNumber,
      amount: unpaid.annualPremium,
      dueDate: unpaid.dueDate,
      policyYear: unpaid.policyYear,
      bankAccountLast4: policy.bankAccountLast4 ?? '****',
      bankName: '模拟银行',
      paymentMethod: 'BANK_TRANSFER',
      submissionStatus: success ? 'ACK_SUCCESS' : 'ACK_FAILURE',
      submittedAt: batchDate,
      gatewayResponseCode: success ? '0000' : '5001',
      gatewayResponseMessage: success ? '扣款成功' : '余额不足',
      retryCount: 0,
      batchId: this.generateBatchRequestId(batchDate, 'RENEWAL'),
      createdAt: batchDate,
      updatedAt: batchDate,
      createdBy: this.operatorId,
    };
    result.debitRequests.push(request);
    this.debitRequests.push(request);

    if (success) {
      item.actionTaken = 'ATTEMPT_AUTO_DEBIT';
      item.actionResult = 'SUCCESS';
      item.detailMessage = `自动扣款成功：¥${item.premiumAmount.toLocaleString()}，交易号${request.requestId}`;
      result.policyUpdates.newPremiumScheduleStatus = 'PAID';
      result.policyUpdates.newLastPaidDate = batchDate;
      item.transactionId = request.requestId;
      this.recordPremiumReceived(policy, unpaid.annualPremium, request.requestId, batchDate);
    } else {
      item.actionTaken = 'ATTEMPT_AUTO_DEBIT';
      item.detailMessage = `自动扣款失败：${request.gatewayResponseMessage}，进入宽限期`;
    }
  }

  private enterGracePeriod(
    _policy: PolicyForRenewal,
    unpaid: PolicyPremiumSchedule,
    item: RenewalBatchItem,
    result: RenewalBatchOutput
  ): void {
    if (unpaid.paymentStatus !== 'GRACE_PERIOD') {
      result.policyUpdates.newPremiumScheduleStatus = 'GRACE_PERIOD';
    }
    item.actionTaken = 'APPLY_GRACE_PERIOD';
    item.actionResult = 'SUCCESS';
    item.detailMessage = `进入宽限期，宽限至${item.gracePeriodEndDate.slice(0, 10)}（共${_policy.gracePeriodDays}天）`;
  }

  private sendGraceNotice(
    policy: PolicyForRenewal,
    item: RenewalBatchItem,
    result: RenewalBatchOutput,
    batchDate: DateTime
  ): void {
    const notif: RenewalNotification = {
      id: generateId('NOT-'),
      policyId: policy.id,
      policyNumber: policy.policyNumber,
      notificationType: 'GRACE_NOTICE',
      channel: 'SMS',
      recipient: policy.insured.phone ?? 'UNKNOWN',
      content: `【宽限期通知】尊敬的${policy.insured.name}，您的保单${policy.policyNumber}保费已逾期，当前进入宽限期（至${item.gracePeriodEndDate.slice(0, 10)}），宽限期内保障继续有效，请尽快缴费。`,
      scheduledAt: batchDate,
      sentAt: batchDate,
      deliveryStatus: 'SENT',
      referenceBatchId: this.generateBatchRequestId(batchDate, 'RENEWAL'),
      createdAt: batchDate,
      updatedAt: batchDate,
      createdBy: this.operatorId,
    };
    result.notifications.push(notif);
    this.notifications.push(notif);
  }

  private applyAutoPremiumLoan(
    policy: PolicyForRenewal,
    unpaid: PolicyPremiumSchedule,
    item: RenewalBatchItem,
    result: RenewalBatchOutput
  ): void {
    const interestRate = 0.05;
    const loanRecord: AutoPremiumLoanRecord = {
      id: generateId('APL-'),
      policyId: policy.id,
      policyNumber: policy.policyNumber,
      loanId: generateId('LOAN-'),
      policyYear: unpaid.policyYear,
      amount: unpaid.annualPremium,
      interestRate,
      premiumCoverageAmount: unpaid.annualPremium,
      outstandingBalance: unpaid.annualPremium,
      dueDate: unpaid.dueDate,
      appliedAt: now(),
      repaymentStatus: 'OUTSTANDING',
      remarks: `自动垫缴第${unpaid.policyYear}年度保费`,
      createdAt: now(),
      updatedAt: now(),
      createdBy: this.operatorId,
    };
    result.loanRecord = loanRecord;
    result.policyUpdates.newPremiumScheduleStatus = 'PAID';
    result.policyUpdates.newLastPaidDate = now();
    result.policyUpdates.newOutstandingLoan = (policy.outstandingLoanAmount || 0) + unpaid.annualPremium;

    item.actionTaken = 'APPLY_AUTO_PREMIUM_LOAN';
    item.actionResult = 'SUCCESS';
    item.detailMessage = `启用自动垫缴：以现金价值垫缴保费¥${unpaid.annualPremium.toLocaleString()}，贷款利率${(interestRate * 100).toFixed(1)}%`;
  }

  private sendLapseWarning(
    policy: PolicyForRenewal,
    item: RenewalBatchItem,
    result: RenewalBatchOutput,
    batchDate: DateTime
  ): void {
    const notif: RenewalNotification = {
      id: generateId('NOT-'),
      policyId: policy.id,
      policyNumber: policy.policyNumber,
      notificationType: 'LAPSE_WARNING',
      channel: 'SMS',
      recipient: policy.insured.phone ?? 'UNKNOWN',
      content: `【失效预警】尊敬的${policy.insured.name}，您的保单${policy.policyNumber}宽限期即将届满仍未缴费，若${addDays(batchDate, 5).slice(0, 10)}前未完成缴费保单将失效，保障中止。`,
      scheduledAt: batchDate,
      sentAt: batchDate,
      deliveryStatus: 'SENT',
      referenceBatchId: this.generateBatchRequestId(batchDate, 'RENEWAL'),
      createdAt: batchDate,
      updatedAt: batchDate,
      createdBy: this.operatorId,
    };
    result.notifications.push(notif);
    this.notifications.push(notif);
    item.actionTaken = 'SEND_LAPSE_WARNING';
    item.actionResult = 'SUCCESS';
    item.detailMessage = '已发送失效预警通知';
  }

  private lapsePolicy(
    _policy: PolicyForRenewal,
    _unpaid: PolicyPremiumSchedule,
    item: RenewalBatchItem,
    result: RenewalBatchOutput
  ): void {
    result.policyUpdates.newPremiumScheduleStatus = 'LAPSED';
    result.policyUpdates.newPolicyStatus = 'LAPSED';
    item.actionTaken = 'LAPSE_POLICY';
    item.actionResult = 'SUCCESS';
    item.detailMessage = `宽限期届满未缴费，保单失效`;
  }

  private recordPremiumReceived(
    policy: PolicyForRenewal,
    amount: Money,
    txnId: ID,
    batchDate: DateTime
  ): void {
    createLedgerEntry({
      policy: policy as any,
      entryType: 'PREMIUM_RECEIVED',
      amount,
      direction: 'DEBIT',
      referenceId: txnId,
      referenceType: 'AUTO_DEBIT',
      remarks: `续期批处理自动扣费`,
      operatorId: this.operatorId,
    });
  }

  private getPolicyYearFromSchedule(policy: PolicyForRenewal): number {
    const firstUnpaid = policy.premiumSchedule.find(s => s.paymentStatus !== 'PAID');
    return firstUnpaid?.policyYear ?? 1;
  }

  private getGraceEndDate(policy: PolicyForRenewal): DateTime {
    const firstUnpaid = policy.premiumSchedule.find(s => s.paymentStatus !== 'PAID');
    return firstUnpaid?.gracePeriodEndDate ?? addDays(now(), policy.gracePeriodDays);
  }

  private getDaysBetween(a: DateTime, b?: DateTime): number {
    if (!b) return 0;
    const da = new Date(a);
    const db = new Date(b);
    return Math.floor((da.getTime() - db.getTime()) / (1000 * 60 * 60 * 24));
  }

  public getNotifications(): RenewalNotification[] { return this.notifications; }
  public getDebitRequests(): AutoDebitRequest[] { return this.debitRequests; }
  public getErrors(): { policyId: ID; policyNumber: string; error: string }[] { return this.errors; }
}

export function buildBatchSummary(
  batchResult: ReturnType<RenewalBatchProcessor['processBatch']>,
  processor: RenewalBatchProcessor,
  startTime: DateTime,
  endTime: DateTime
): RenewalBatchSummary {
  const items = batchResult.results.map(r => r.item);
  const summary: RenewalBatchSummary = {
    batchId: batchResult.batchRequestId,
    batchDate: new Date().toISOString(),
    batchType: 'REGULAR_RENEWAL',
    totalScanned: batchResult.results.length,
    dueForRenewal: items.filter(i =>
      !['SKIP_ALREADY_PAID', 'SKIP_LAPSED', 'SKIP_SURRENDERED'].includes(i.actionTaken)
    ).length,
    alreadyPaid: items.filter(i => i.actionTaken === 'SKIP_ALREADY_PAID').length,
    autoDebitAttempted: items.filter(i => i.actionTaken === 'ATTEMPT_AUTO_DEBIT').length,
    autoDebitSuccess: items.filter(i =>
      i.actionTaken === 'ATTEMPT_AUTO_DEBIT' && i.actionResult === 'SUCCESS'
    ).length,
    autoDebitFailed: items.filter(i =>
      i.actionTaken === 'ATTEMPT_AUTO_DEBIT' && i.actionResult !== 'SUCCESS'
    ).length,
    gracePeriodEntered: items.filter(i => i.actionTaken === 'APPLY_GRACE_PERIOD').length,
    autoPremLoanApplied: items.filter(i => i.actionTaken === 'APPLY_AUTO_PREMIUM_LOAN').length,
    lapsed: items.filter(i => i.actionTaken === 'LAPSE_POLICY').length,
    notificationsSent: processor.getNotifications().length,
    totalPremiumCollected: items
      .filter(i => i.actionTaken === 'ATTEMPT_AUTO_DEBIT' && i.actionResult === 'SUCCESS')
      .reduce((s, i) => s + i.premiumAmount, 0),
    skippedCount: batchResult.skippedCount,
    replayedFromCache: items.filter(i => i.replayed).length,
    startTime,
    endTime,
    durationSeconds: Math.round((new Date(endTime).getTime() - new Date(startTime).getTime()) / 1000),
    errors: processor.getErrors(),
  };
  return summary;
}
