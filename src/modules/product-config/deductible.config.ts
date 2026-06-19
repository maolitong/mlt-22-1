import type { DeductibleConfig } from './types';
import { generateId, now } from '../../common';

const deductibleStore: Map<string, DeductibleConfig> = new Map();

export function createDeductible(params: {
  deductibleCode: string;
  deductibleName: string;
  deductibleType: DeductibleConfig['deductibleType'];
  fixedAmount?: number;
  percentOfClaim?: number;
  annualAggregateCap?: number;
  perEventCap?: number;
  description: string;
  createdBy: string;
}): DeductibleConfig {
  const config: DeductibleConfig = {
    id: generateId('DED-'),
    deductibleCode: params.deductibleCode,
    deductibleName: params.deductibleName,
    deductibleType: params.deductibleType,
    fixedAmount: params.fixedAmount,
    percentOfClaim: params.percentOfClaim,
    annualAggregateCap: params.annualAggregateCap,
    perEventCap: params.perEventCap,
    description: params.description,
    createdAt: now(),
    updatedAt: now(),
    createdBy: params.createdBy,
  };
  deductibleStore.set(config.id, config);
  return config;
}

export function getDeductible(id: string): DeductibleConfig | undefined {
  return deductibleStore.get(id);
}

export function calculateDeduction(
  config: DeductibleConfig,
  claimAmount: number,
  priorAnnualDeductions: number = 0
): { deductibleApplied: number; remainingClaim: number; annualCapExceeded: boolean } {
  let deductibleApplied = 0;
  let annualCapExceeded = false;
  const availableAnnualCap = (config.annualAggregateCap ?? Infinity) - priorAnnualDeductions;

  switch (config.deductibleType) {
    case 'FIXED':
      deductibleApplied = Math.min(config.fixedAmount ?? 0, claimAmount);
      if (deductibleApplied > availableAnnualCap) {
        deductibleApplied = availableAnnualCap;
        annualCapExceeded = true;
      }
      break;
    case 'PERCENT':
      deductibleApplied = claimAmount * (config.percentOfClaim ?? 0);
      if (config.perEventCap && deductibleApplied > config.perEventCap) {
        deductibleApplied = config.perEventCap;
      }
      if (deductibleApplied > availableAnnualCap) {
        deductibleApplied = availableAnnualCap;
        annualCapExceeded = true;
      }
      break;
    case 'PER_EVENT':
      deductibleApplied = Math.min(config.perEventCap ?? 0, claimAmount);
      break;
    case 'ANNUAL_AGGREGATE':
      deductibleApplied = Math.min(availableAnnualCap, claimAmount);
      if (deductibleApplied === availableAnnualCap && priorAnnualDeductions > 0) {
        annualCapExceeded = true;
      }
      break;
  }

  return {
    deductibleApplied,
    remainingClaim: claimAmount - deductibleApplied,
    annualCapExceeded,
  };
}

export const BUILTIN_DEDUCTIBLE_TEMPLATES: Record<string, Omit<Parameters<typeof createDeductible>[0], 'createdBy'>> = {
  MEDICAL_10K_ANNUAL: {
    deductibleCode: 'DED-MED-10K',
    deductibleName: '医疗保险年度1万元免赔额',
    deductibleType: 'ANNUAL_AGGREGATE',
    annualAggregateCap: 10000,
    description: '每个保单年度累计免赔额10000元，超出部分按约定比例赔付',
  },
  MEDICAL_1K_PER_EVENT: {
    deductibleCode: 'DED-MED-1K',
    deductibleName: '医疗保险每次事故1千元免赔额',
    deductibleType: 'PER_EVENT',
    perEventCap: 1000,
    description: '每次住院事故免赔额1000元',
  },
  HOSPITAL_20_PERCENT: {
    deductibleCode: 'DED-HOSP-20PCT',
    deductibleName: '住院20%自付比例',
    deductibleType: 'PERCENT',
    percentOfClaim: 0.2,
    perEventCap: 20000,
    description: '住院费用按20%自付，单次最高自付2万元',
  },
};
