import type { Product, ProductQuoteInput, ProductQuoteResult, Money } from './types';
import { getCoverage } from './coverage.factory';
import { now } from '../../common';

const GENDER_RATE_MULTIPLIER: Record<string, number> = {
  MALE: 1.0,
  FEMALE: 0.85,
};

function roundMoney(amount: Money, method: 'FLOOR' | 'CEIL' | 'HALF_UP', precision: number): Money {
  const factor = Math.pow(10, precision);
  const scaled = amount * factor;
  let result: number;
  switch (method) {
    case 'FLOOR':
      result = Math.floor(scaled);
      break;
    case 'CEIL':
      result = Math.ceil(scaled);
      break;
    case 'HALF_UP':
      result = Math.round(scaled);
      break;
  }
  return result / factor;
}

function getPolicyTermYears(input: ProductQuoteInput): number {
  const pt = input.policyTerm;
  if (pt.unit === 'WHOLE_LIFE') return 100;
  if (pt.unit === 'TO_AGE') return pt.value - input.insuredAge;
  if (pt.unit === 'YEAR') return pt.value;
  if (pt.unit === 'MONTH') return pt.value / 12;
  return 1;
}

function getPaymentTermYears(input: ProductQuoteInput): number {
  const pt = input.paymentTerm;
  if (pt.unit === 'ONCE') return 1;
  if (pt.unit === 'YEAR') return pt.value;
  if (pt.unit === 'MONTH') return pt.value / 12;
  return 1;
}

function getPaymentModalMultiplier(unit: string): number {
  switch (unit) {
    case 'MONTH':
      return 0.09;
    case 'YEAR':
      return 1;
    case 'ONCE':
      return 1;
    default:
      return 1;
  }
}

export function calculateQuote(
  product: Product,
  input: ProductQuoteInput
): ProductQuoteResult {
  const warnings: string[] = [];
  const genderMultiplier = GENDER_RATE_MULTIPLIER[input.insuredGender] ?? 1;
  const policyTermYears = getPolicyTermYears(input);
  const paymentTermYears = getPaymentTermYears(input);
  const termFactor = policyTermYears > 0 ? 1 / Math.pow(1 + 0.03, paymentTermYears) : 1;

  const selectedCoverageIds = input.selectedCoverageIds ?? product.defaultCoverageIds;
  const premiumBreakdown: ProductQuoteResult['premiumBreakdown'] = [];
  let annualPremium = 0;

  for (const cid of selectedCoverageIds) {
    const cov = getCoverage(cid);
    if (!cov) {
      warnings.push(`未找到责任配置: ${cid}`);
      continue;
    }
    if (cov.isMandatory && !selectedCoverageIds.includes(cid)) {
      warnings.push(`必选责任未包含: ${cov.coverageName}`);
    }
    const basePremium = input.sumInsured * cov.premiumRate * genderMultiplier * termFactor;
    let loadingPremium = 0;
    for (const loadingKey of input.healthLoadingFactors ?? []) {
      const lf = product.pricing.loadingFactors?.[loadingKey] ?? 0;
      loadingPremium += basePremium * lf;
    }
    const discount = 0;
    const netPremium = basePremium + loadingPremium - discount;
    annualPremium += netPremium;
    premiumBreakdown.push({
      coverageId: cid,
      coverageName: cov.coverageName,
      basePremium: roundMoney(basePremium, product.pricing.roundingMethod, 2),
      loadingPremium: roundMoney(loadingPremium, product.pricing.roundingMethod, 2),
      discount: roundMoney(discount, product.pricing.roundingMethod, 2),
      netPremium: roundMoney(netPremium, product.pricing.roundingMethod, 2),
    });
  }

  const riderPremiums: ProductQuoteResult['riderPremiums'] = [];
  let riderTotal = 0;
  for (const riderId of input.selectedRiderProductIds ?? []) {
    const eligible = product.eligibleRiderProductIds.includes(riderId);
    if (!eligible) {
      warnings.push(`附加险不在可选择范围内: ${riderId}`);
      continue;
    }
    const riderPremium = input.sumInsured * 0.0005 * genderMultiplier;
    riderPremiums.push({
      riderProductId: riderId,
      riderProductName: `附加险${riderId}`,
      premium: roundMoney(riderPremium, product.pricing.roundingMethod, 2),
    });
    riderTotal += riderPremium;
  }

  const totalAnnualPremium = roundMoney(
    annualPremium + riderTotal,
    product.pricing.roundingMethod,
    2
  );
  const modalMultiplier = getPaymentModalMultiplier(input.paymentTerm.unit);
  const modalPremium = roundMoney(
    totalAnnualPremium * modalMultiplier,
    product.pricing.roundingMethod,
    2
  );

  return {
    quotedAt: now(),
    productVersion: product.ruleSetVersion,
    annualPremium: roundMoney(annualPremium, product.pricing.roundingMethod, 2),
    modalPremium,
    premiumBreakdown,
    riderPremiums,
    totalAnnualPremium,
    totalModalPremium: modalPremium,
    warnings,
  };
}
