import type { AgeEligibilityRule, AgeEligibilityTarget } from './types';
import type { Person } from '../../common';
import { calculateAge } from '../../common';

export function validateAgeEligibility(
  rules: AgeEligibilityRule[],
  target: AgeEligibilityTarget,
  person: Person,
  asOf: string,
  maturityYearsFromNow: number = 0
): {
  eligible: boolean;
  age: number;
  violations: string[];
  ruleDetails: { rule: AgeEligibilityRule; passed: boolean; actualAge: number }[];
} {
  const age = calculateAge(person.birthDate, asOf);
  const ageAtMaturity = age + maturityYearsFromNow;
  const violations: string[] = [];
  const ruleDetails: { rule: AgeEligibilityRule; passed: boolean; actualAge: number }[] = [];
  const applicableRules = rules.filter(r => r.target === target || r.target === 'INSURED');

  for (const rule of applicableRules) {
    let passed = true;
    const reasons: string[] = [];
    if (age < rule.minAge) {
      passed = false;
      reasons.push(`当前年龄${age}岁低于最低投保年龄${rule.minAge}岁`);
    }
    if (age > rule.maxAge) {
      passed = false;
      reasons.push(`当前年龄${age}岁超过最高投保年龄${rule.maxAge}岁`);
    }
    if (rule.minAgeAtMaturity !== undefined && ageAtMaturity < rule.minAgeAtMaturity) {
      passed = false;
      reasons.push(`期满时年龄${ageAtMaturity}岁低于最低期满年龄${rule.minAgeAtMaturity}岁`);
    }
    if (rule.maxAgeAtMaturity !== undefined && ageAtMaturity > rule.maxAgeAtMaturity) {
      passed = false;
      reasons.push(`期满时年龄${ageAtMaturity}岁超过最高期满年龄${rule.maxAgeAtMaturity}岁`);
    }
    if (!passed) {
      violations.push(`${rule.description}: ${reasons.join('，')}`);
    }
    ruleDetails.push({ rule, passed, actualAge: age });
  }

  return {
    eligible: violations.length === 0,
    age,
    violations,
    ruleDetails,
  };
}

export const BUILTIN_AGE_RULES: Record<string, AgeEligibilityRule[]> = {
  LIFE_STANDARD: [
    {
      target: 'INSURED',
      minAge: 18,
      maxAge: 55,
      maxAgeAtMaturity: 80,
      description: '寿险标准被保险人年龄规则',
    },
    {
      target: 'APPLICANT',
      minAge: 18,
      maxAge: 70,
      description: '投保人年龄规则（需具备完全民事行为能力）',
    },
  ],
  CRITICAL_ILLNESS: [
    {
      target: 'INSURED',
      minAge: 28,
      maxAge: 50,
      maxAgeAtMaturity: 75,
      description: '重疾险被保险人年龄规则（出生满28天至50周岁）',
    },
    {
      target: 'APPLICANT',
      minAge: 18,
      maxAge: 70,
      description: '投保人年龄规则',
    },
  ],
  MEDICAL: [
    {
      target: 'INSURED',
      minAge: 28,
      maxAge: 60,
      maxAgeAtMaturity: 80,
      description: '医疗险被保险人年龄规则',
    },
    {
      target: 'APPLICANT',
      minAge: 18,
      maxAge: 70,
      description: '投保人年龄规则',
    },
  ],
  ACCIDENT: [
    {
      target: 'INSURED',
      minAge: 3,
      maxAge: 70,
      description: '意外险被保险人年龄规则',
    },
    {
      target: 'APPLICANT',
      minAge: 18,
      maxAge: 75,
      description: '投保人年龄规则',
    },
  ],
  ANNUITY: [
    {
      target: 'INSURED',
      minAge: 28,
      maxAge: 60,
      description: '年金险被保险人年龄规则',
    },
    {
      target: 'APPLICANT',
      minAge: 18,
      maxAge: 70,
      description: '投保人年龄规则',
    },
  ],
};
