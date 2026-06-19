import type { Policy, PolicyLedgerEntry, CashValueEntry } from './types';
import type { Product } from '../product-config';
import { generateId, now, addYears, type ID, type Money } from '../../common';

const ledgerStore: Map<string, PolicyLedgerEntry[]> = new Map();

export function createLedgerEntry(params: {
  policy: Policy;
  entryType: PolicyLedgerEntry['entryType'];
  amount: Money;
  direction: 'DEBIT' | 'CREDIT';
  referenceId?: ID;
  referenceType?: string;
  remarks?: string;
  operatorId: ID;
}): { entry: PolicyLedgerEntry; newBalance: Money } {
  const entries = ledgerStore.get(params.policy.id) ?? [];
  const lastBalance = entries.length > 0 ? entries[entries.length - 1].balanceAfter : 0;
  const newBalance = params.direction === 'DEBIT'
    ? lastBalance + params.amount
    : lastBalance - params.amount;

  const entry: PolicyLedgerEntry = {
    id: generateId('LED-'),
    policyId: params.policy.id,
    entryType: params.entryType,
    amount: params.amount,
    direction: params.direction,
    transactionDate: now(),
    referenceId: params.referenceId,
    referenceType: params.referenceType,
    balanceAfter: Math.round(newBalance * 100) / 100,
    remarks: params.remarks,
    accountingPeriod: getAccountingPeriod(),
    createdAt: now(),
    updatedAt: now(),
    createdBy: params.operatorId,
  };

  entries.push(entry);
  ledgerStore.set(params.policy.id, entries);
  return { entry, newBalance: entry.balanceAfter };
}

export function getPolicyLedger(policyId: ID): PolicyLedgerEntry[] {
  return ledgerStore.get(policyId) ?? [];
}

export function getLedgerSummary(policyId: ID): {
  totalPremiumsReceived: Money;
  totalClaimsPaid: Money;
  totalSurrendersPaid: Money;
  totalWithdrawals: Money;
  totalLoanGrants: Money;
  totalLoanRepayments: Money;
  currentAccountBalance: Money;
  entryCount: number;
  accountingBreakdown: Record<string, Money>;
} {
  const entries = ledgerStore.get(policyId) ?? [];
  const summary = {
    totalPremiumsReceived: 0,
    totalClaimsPaid: 0,
    totalSurrendersPaid: 0,
    totalWithdrawals: 0,
    totalLoanGrants: 0,
    totalLoanRepayments: 0,
    currentAccountBalance: entries.length > 0 ? entries[entries.length - 1].balanceAfter : 0,
    entryCount: entries.length,
    accountingBreakdown: {} as Record<string, Money>,
  };
  for (const e of entries) {
    if (!summary.accountingBreakdown[e.entryType]) {
      summary.accountingBreakdown[e.entryType] = 0;
    }
    summary.accountingBreakdown[e.entryType] += e.direction === 'DEBIT' ? e.amount : -e.amount;
    switch (e.entryType) {
      case 'PREMIUM_RECEIVED':
        summary.totalPremiumsReceived += e.amount;
        break;
      case 'CLAIM_PAID':
        summary.totalClaimsPaid += e.amount;
        break;
      case 'SURRENDER_PAID':
        summary.totalSurrendersPaid += e.amount;
        break;
      case 'PARTIAL_WITHDRAWAL':
        summary.totalWithdrawals += e.amount;
        break;
      case 'LOAN_GRANTED':
        summary.totalLoanGrants += e.amount;
        break;
      case 'LOAN_REPAYMENT':
        summary.totalLoanRepayments += e.amount;
        break;
    }
  }
  return summary;
}

export function projectCashValues(
  policy: Policy,
  product: Product,
  upToYear: number = 30
): CashValueEntry[] {
  const result: CashValueEntry[] = [];
  const annualPremium = policy.annualPremium;
  let cumulativePremium = 0;
  let totalPaidYears = 0;

  for (let y = 1; y <= Math.min(upToYear, policy.policyTermYears); y++) {
    const asOf = addYears(policy.effectiveDate, y - 1);
    const isWithinPaymentTerm = y <= policy.paymentTermYears;
    if (isWithinPaymentTerm) {
      cumulativePremium += annualPremium;
      totalPaidYears++;
    }

    let penaltyPercent = 0;
    const schedule = product.surrenderPenaltySchedule ?? [];
    for (const range of schedule) {
      if (y >= range.yearFrom && (range.yearTo === 0 || y <= range.yearTo)) {
        penaltyPercent = range.penaltyPercent;
        break;
      }
    }

    const premiumFactor = y <= 2 ? 0.6 + (y - 1) * 0.15 :
      y <= 5 ? 0.8 + (y - 2) * 0.04 :
      y <= 10 ? 0.92 + (y - 5) * 0.01 :
      1.0;
    const growthRate = 0.03 + (y - 1) * 0.002;
    const guaranteedCashValue = Math.round(
      cumulativePremium * premiumFactor * (1 + growthRate * (y - 1)) * 100
    ) / 100;

    const nonGuaranteedBonus = y >= 3 ? Math.round(
      cumulativePremium * 0.02 * (y - 2) * 100
    ) / 100 : 0;

    const cashValue = guaranteedCashValue + nonGuaranteedBonus;
    const surrenderValue = Math.round(cashValue * (1 - penaltyPercent) * 100) / 100;
    const loanValue = Math.round(surrenderValue * 0.8 * 100) / 100;

    result.push({
      policyYear: y,
      asOfDate: asOf,
      cashValue,
      surrenderValue,
      loanValue,
      premiumPaidToDate: cumulativePremium,
      guaranteedCashValue,
      nonGuaranteedBonus,
    });
  }
  return result;
}

export function calculateSurrenderValue(
  policy: Policy,
  product: Product,
  asOfDate: string = now()
): {
  surrenderValue: Money;
  cashValue: Money;
  penaltyPercent: number;
  penaltyAmount: Money;
  outstandingLoanDeduction: Money;
  netPayable: Money;
  details: string[];
} {
  const projections = projectCashValues(policy, product, policy.policyTermYears);
  const policyYearAtDate = Math.floor(
    (new Date(asOfDate).getTime() - new Date(policy.effectiveDate).getTime()) /
    (365.25 * 24 * 60 * 60 * 1000)
  ) + 1;
  const safeYear = Math.max(1, Math.min(policyYearAtDate, projections.length));
  const proj = projections[safeYear - 1];

  let penaltyPercent = 0;
  const schedule = product.surrenderPenaltySchedule ?? [];
  for (const range of schedule) {
    if (safeYear >= range.yearFrom && (range.yearTo === 0 || safeYear <= range.yearTo)) {
      penaltyPercent = range.penaltyPercent;
      break;
    }
  }

  const penaltyAmount = Math.round(proj.cashValue * penaltyPercent * 100) / 100;
  const surrenderValue = Math.round((proj.cashValue - penaltyAmount) * 100) / 100;
  const outstandingLoanDeduction = policy.outstandingLoanAmount;
  const netPayable = Math.round((surrenderValue - outstandingLoanDeduction) * 100) / 100;

  const details = [
    `截至保单年度第${safeYear}年`,
    `保单现金价值: ${proj.cashValue.toLocaleString()}元`,
    `退保手续费比例: ${(penaltyPercent * 100).toFixed(0)}%`,
    `退保手续费扣除: -${penaltyAmount.toLocaleString()}元`,
    `未偿还保单贷款扣除: -${outstandingLoanDeduction.toLocaleString()}元`,
    `退保可领取金额: ${netPayable.toLocaleString()}元`,
  ];

  return {
    surrenderValue,
    cashValue: proj.cashValue,
    penaltyPercent,
    penaltyAmount,
    outstandingLoanDeduction,
    netPayable,
    details,
  };
}

function getAccountingPeriod(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export const ENTRY_TYPE_NAMES: Record<PolicyLedgerEntry['entryType'], { name: string; direction: '收入' | '支出' }> = {
  PREMIUM_RECEIVED: { name: '保费收入', direction: '收入' },
  PREMIUM_REFUND: { name: '保费退还', direction: '支出' },
  CLAIM_PAID: { name: '理赔金支出', direction: '支出' },
  SURRENDER_PAID: { name: '退保金支出', direction: '支出' },
  SURRENDER_CHARGE: { name: '退保手续费', direction: '收入' },
  BONUS_CREDITED: { name: '红利派发', direction: '支出' },
  LOAN_GRANTED: { name: '保单贷款发放', direction: '支出' },
  LOAN_REPAYMENT: { name: '保单贷款偿还', direction: '收入' },
  LOAN_INTEREST: { name: '贷款利息收入', direction: '收入' },
  PARTIAL_WITHDRAWAL: { name: '部分领取', direction: '支出' },
  ENDORSEMENT_PREMIUM_ADJUSTMENT: { name: '批单保费调整', direction: '收入' },
  AUTO_PREMIUM_LOAN: { name: '自动垫缴保费', direction: '支出' },
};
