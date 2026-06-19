import type { Coverage, CoverageExclusion } from './types';
import { generateId, now } from '../../common';

const coverageStore: Map<string, Coverage> = new Map();

export function createCoverage(params: {
  coverageCode: string;
  coverageName: string;
  coverageType: Coverage['coverageType'];
  description: string;
  sumInsured?: number;
  premiumRate?: number;
  isMandatory?: boolean;
  deductibleConfigId?: string;
  waitingPeriodConfigId?: string;
  exclusions?: Partial<CoverageExclusion>[];
  metadata?: Record<string, any>;
  createdBy: string;
}): Coverage {
  const exclusions: CoverageExclusion[] = (params.exclusions ?? []).map((e, i) => ({
    exclusionCode: e.exclusionCode ?? `EXCL-${params.coverageCode}-${i + 1}`,
    exclusionName: e.exclusionName ?? `免责条款${i + 1}`,
    description: e.description ?? '',
    effectivePeriodDays: e.effectivePeriodDays,
  }));
  const coverage: Coverage = {
    id: generateId('COV-'),
    coverageCode: params.coverageCode,
    coverageName: params.coverageName,
    coverageType: params.coverageType,
    description: params.description,
    sumInsured: params.sumInsured ?? 0,
    premiumRate: params.premiumRate ?? 0,
    isMandatory: params.isMandatory ?? false,
    deductibleConfigId: params.deductibleConfigId,
    waitingPeriodConfigId: params.waitingPeriodConfigId,
    exclusions,
    metadata: params.metadata ?? {},
    createdAt: now(),
    updatedAt: now(),
    createdBy: params.createdBy,
  };
  coverageStore.set(coverage.id, coverage);
  return coverage;
}

export function getCoverage(id: string): Coverage | undefined {
  return coverageStore.get(id);
}

export function listCoverages(): Coverage[] {
  return Array.from(coverageStore.values());
}

export const BUILTIN_COVERAGE_TEMPLATES: Record<string, Omit<Parameters<typeof createCoverage>[0], 'createdBy'>> = {
  DEATH_BASIC: {
    coverageCode: 'CVR-DEATH-BASIC',
    coverageName: '身故保险金',
    coverageType: 'DEATH',
    description: '被保险人身故时按保险金额给付身故保险金',
    premiumRate: 0.0012,
    isMandatory: true,
    exclusions: [
      {
        exclusionCode: 'EXCL-DEATH-001',
        exclusionName: '自杀免责',
        description: '合同成立之日起2年内被保险人自杀不承担责任（无民事行为能力人除外）',
        effectivePeriodDays: 730,
      },
      {
        exclusionCode: 'EXCL-DEATH-002',
        exclusionName: '故意犯罪免责',
        description: '被保险人故意犯罪或抗拒依法采取的刑事强制措施导致身故不承担责任',
      },
    ],
  },
  CRITICAL_ILLNESS_BASIC: {
    coverageCode: 'CVR-CI-BASIC',
    coverageName: '重大疾病保险金',
    coverageType: 'CRITICAL_ILLNESS',
    description: '被保险人确诊合同约定的重大疾病时给付保险金',
    premiumRate: 0.0025,
    isMandatory: false,
    waitingPeriodConfigId: 'WAITING-CI-90',
    exclusions: [
      {
        exclusionCode: 'EXCL-CI-001',
        exclusionName: '遗传性疾病免责',
        description: '因遗传性疾病、先天性畸形、变形或染色体异常导致的重大疾病不承担责任',
      },
    ],
  },
  MEDICAL_HOSPITALIZATION: {
    coverageCode: 'CVR-MED-HOSP',
    coverageName: '住院医疗保险金',
    coverageType: 'HOSPITALIZATION',
    description: '被保险人住院发生的医疗费用按约定比例报销',
    premiumRate: 0.0008,
    isMandatory: false,
    deductibleConfigId: 'DED-MED-10K',
    waitingPeriodConfigId: 'WAITING-MED-30',
    metadata: { reimbursementPercent: 0.8, annualLimit: 1000000 },
  },
  ACCIDENT_DEATH_DISABILITY: {
    coverageCode: 'CVR-ACC-DD',
    coverageName: '意外身故伤残保险金',
    coverageType: 'ACCIDENT',
    description: '因意外伤害导致身故或伤残按约定给付保险金',
    premiumRate: 0.0003,
    isMandatory: false,
  },
  ANNUITY_BASIC: {
    coverageCode: 'CVR-ANNUITY-BASIC',
    coverageName: '年金给付',
    coverageType: 'ANNUITY',
    description: '被保险人生存至约定领取年龄按年/月给付年金',
    premiumRate: 0.005,
    isMandatory: true,
  },
};
