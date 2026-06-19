import type { WaitingPeriodConfig, WaitingPeriodType } from './types';
import { generateId, now, addDays } from '../../common';

const waitingPeriodStore: Map<string, WaitingPeriodConfig> = new Map();

export function createWaitingPeriod(params: {
  waitingPeriodCode: string;
  waitingPeriodName: string;
  waitingPeriodType: WaitingPeriodType;
  waitingDays: number;
  description: string;
  appliesToCoverageTypes: string[];
  createdBy: string;
}): WaitingPeriodConfig {
  const config: WaitingPeriodConfig = {
    id: generateId('WAIT-'),
    waitingPeriodCode: params.waitingPeriodCode,
    waitingPeriodName: params.waitingPeriodName,
    waitingPeriodType: params.waitingPeriodType,
    waitingDays: params.waitingDays,
    description: params.description,
    appliesToCoverageTypes: params.appliesToCoverageTypes,
    createdAt: now(),
    updatedAt: now(),
    createdBy: params.createdBy,
  };
  waitingPeriodStore.set(config.id, config);
  return config;
}

export function getWaitingPeriod(id: string): WaitingPeriodConfig | undefined {
  return waitingPeriodStore.get(id);
}

export function isWithinWaitingPeriod(
  config: WaitingPeriodConfig,
  policyEffectiveDate: string,
  eventOccurrenceDate: string
): { withinWaitingPeriod: boolean; waitingPeriodEndDate: string; daysRemaining: number } {
  const effective = new Date(policyEffectiveDate);
  const event = new Date(eventOccurrenceDate);
  const waitingEnd = new Date(effective);
  waitingEnd.setDate(waitingEnd.getDate() + config.waitingDays);
  const within = event < waitingEnd;
  const daysRemaining = within
    ? Math.ceil((waitingEnd.getTime() - event.getTime()) / (1000 * 60 * 60 * 24))
    : 0;
  return {
    withinWaitingPeriod: within,
    waitingPeriodEndDate: waitingEnd.toISOString(),
    daysRemaining,
  };
}

export const BUILTIN_WAITING_PERIOD_TEMPLATES: Record<
  string,
  Omit<Parameters<typeof createWaitingPeriod>[0], 'createdBy'>
> = {
  GENERAL_30_DAYS: {
    waitingPeriodCode: 'WAITING-MED-30',
    waitingPeriodName: '医疗保险30天等待期',
    waitingPeriodType: 'GENERAL',
    waitingDays: 30,
    description: '保单生效后30天内发生的疾病不承担责任，意外伤害无等待期',
    appliesToCoverageTypes: ['HOSPITALIZATION', 'MEDICAL'],
  },
  CRITICAL_ILLNESS_90_DAYS: {
    waitingPeriodCode: 'WAITING-CI-90',
    waitingPeriodName: '重大疾病90天等待期',
    waitingPeriodType: 'DISEASE',
    waitingDays: 90,
    description: '保单生效后90天内确诊的重大疾病不承担责任',
    appliesToCoverageTypes: ['CRITICAL_ILLNESS'],
  },
  SURGERY_180_DAYS: {
    waitingPeriodCode: 'WAITING-SURG-180',
    waitingPeriodName: '手术相关180天等待期',
    waitingPeriodType: 'SURGERY',
    waitingDays: 180,
    description: '保单生效后180天内因疾病住院手术不承担责任',
    appliesToCoverageTypes: ['HOSPITALIZATION', 'MEDICAL'],
  },
  DEATH_2_YEARS_SUICIDE: {
    waitingPeriodCode: 'WAITING-DEATH-730',
    waitingPeriodName: '身故2年等待期（自杀）',
    waitingPeriodType: 'DEATH',
    waitingDays: 730,
    description: '2年内自杀不承担责任（无民事行为能力人除外）',
    appliesToCoverageTypes: ['DEATH'],
  },
};
