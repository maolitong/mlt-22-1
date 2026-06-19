import type { ID, Version, DateTime } from './types';
import { generateId, now } from './utils';

export interface RuleDefinition<T = any> {
  ruleId: ID;
  ruleCode: string;
  ruleName: string;
  description: string;
  ruleType: 'ELIGIBILITY' | 'PRICING' | 'EXCLUSION' | 'WAITING_PERIOD' | 'DEDUCTIBLE' | 'CUSTOM';
  condition: RuleCondition<T>;
  action: RuleAction;
  priority: number;
  severity: 'INFO' | 'WARNING' | 'ERROR' | 'BLOCKING';
  createdAt: DateTime;
  updatedAt: DateTime;
}

export interface RuleCondition<T = any> {
  field: keyof T | string;
  operator: 'EQ' | 'NE' | 'GT' | 'GTE' | 'LT' | 'LTE' | 'IN' | 'NOT_IN' | 'BETWEEN' | 'CUSTOM';
  value: any;
  customEvaluator?: string;
}

export interface RuleAction {
  type: 'ACCEPT' | 'REJECT' | 'DEFER' | 'RATE_UP' | 'EXCLUDE' | 'WARN' | 'REQUIRE_DOC';
  description: string;
  params?: Record<string, any>;
  humanReadable: string;
}

export interface RuleSet {
  ruleSetId: ID;
  ruleSetCode: string;
  ruleSetName: string;
  scope: string;
  version: Version;
  rules: RuleDefinition[];
  status: 'DRAFT' | 'PUBLISHED' | 'DEPRECATED' | 'ARCHIVED';
  publishedAt?: DateTime;
  parentVersion?: Version;
  changeLog: string[];
}

export interface RuleEvaluationTrace {
  ruleId: ID;
  ruleCode: string;
  ruleName: string;
  evaluated: boolean;
  matched: boolean;
  conditionValue?: any;
  actualValue?: any;
  actionTaken?: RuleAction;
  executionOrder: number;
  durationMs: number;
}

export interface RuleEvaluationResult {
  ruleSetId: ID;
  ruleSetVersion: Version;
  evaluatedAt: DateTime;
  overallDecision: RuleAction['type'];
  overallDescription: string;
  traces: RuleEvaluationTrace[];
  matchedRules: RuleEvaluationTrace[];
  blockedBy?: RuleEvaluationTrace;
  inputSnapshot: Record<string, any>;
}

const ruleSets: Map<ID, RuleSet> = new Map();
const ruleSetCodeIndex: Map<string, RuleSet[]> = new Map();

export function createRuleSet(
  code: string,
  name: string,
  scope: string,
  rules: Omit<RuleDefinition, 'ruleId' | 'createdAt' | 'updatedAt'>[],
  changeLog: string[] = ['初始版本']
): RuleSet {
  const ruleSetId = generateId('RS-');
  const version = '1.0.0';
  const fullRules: RuleDefinition[] = rules.map((r, idx) => ({
    ...r,
    ruleId: generateId('R-'),
    createdAt: now(),
    updatedAt: now(),
    priority: r.priority ?? idx,
  }));
  const ruleSet: RuleSet = {
    ruleSetId,
    ruleSetCode: code,
    ruleSetName: name,
    scope,
    version,
    rules: fullRules,
    status: 'DRAFT',
    changeLog,
  };
  ruleSets.set(ruleSetId, ruleSet);
  if (!ruleSetCodeIndex.has(code)) {
    ruleSetCodeIndex.set(code, []);
  }
  ruleSetCodeIndex.get(code)!.push(ruleSet);
  return ruleSet;
}

export function publishRuleSet(ruleSetId: ID): RuleSet {
  const rs = ruleSets.get(ruleSetId);
  if (!rs) throw new Error(`RuleSet not found: ${ruleSetId}`);
  rs.status = 'PUBLISHED';
  rs.publishedAt = now();
  return rs;
}

export function createRuleSetVersion(
  ruleSetCode: string,
  changes: Partial<RuleSet>,
  changeLog: string[]
): RuleSet {
  const versions = ruleSetCodeIndex.get(ruleSetCode);
  if (!versions || versions.length === 0) {
    throw new Error(`RuleSet code not found: ${ruleSetCode}`);
  }
  const latest = versions
    .filter(v => v.status === 'PUBLISHED')
    .sort((a, b) => compareVersions(b.version, a.version))[0];
  if (!latest) throw new Error(`No published version found for: ${ruleSetCode}`);
  const newVersion = bumpVersion(latest.version);
  const newRuleSet: RuleSet = {
    ...latest,
    ...changes,
    ruleSetId: generateId('RS-'),
    version: newVersion,
    parentVersion: latest.version,
    status: 'DRAFT',
    publishedAt: undefined,
    changeLog: [...latest.changeLog, ...changeLog],
    rules: (changes.rules ?? latest.rules).map(r => ({
      ...r,
      ruleId: generateId('R-'),
      createdAt: now(),
      updatedAt: now(),
    })),
  };
  ruleSets.set(newRuleSet.ruleSetId, newRuleSet);
  ruleSetCodeIndex.get(ruleSetCode)!.push(newRuleSet);
  return newRuleSet;
}

export function getLatestPublishedRuleSet(ruleSetCode: string): RuleSet | undefined {
  const versions = ruleSetCodeIndex.get(ruleSetCode);
  if (!versions) return undefined;
  return versions
    .filter(v => v.status === 'PUBLISHED')
    .sort((a, b) => compareVersions(b.version, a.version))[0];
}

export function evaluateRuleSet<T extends Record<string, any>>(
  ruleSet: RuleSet,
  input: T
): RuleEvaluationResult {
  const startTime = Date.now();
  const traces: RuleEvaluationTrace[] = [];
  const sortedRules = [...ruleSet.rules].sort((a, b) => a.priority - b.priority);
  let blockedBy: RuleEvaluationTrace | undefined;
  let overallDecision: RuleAction['type'] = 'ACCEPT';
  const descriptions: string[] = [];

  for (let i = 0; i < sortedRules.length; i++) {
    const rule = sortedRules[i];
    const ruleStart = Date.now();
    const { matched, actualValue } = evaluateCondition(rule.condition, input);
    const trace: RuleEvaluationTrace = {
      ruleId: rule.ruleId,
      ruleCode: rule.ruleCode,
      ruleName: rule.ruleName,
      evaluated: true,
      matched,
      conditionValue: rule.condition.value,
      actualValue,
      executionOrder: i,
      durationMs: Date.now() - ruleStart,
    };
    if (matched) {
      trace.actionTaken = rule.action;
      descriptions.push(rule.action.humanReadable);
      if (rule.severity === 'BLOCKING' || rule.action.type === 'REJECT') {
        overallDecision = 'REJECT';
        blockedBy = trace;
      } else if (rule.action.type === 'DEFER' && overallDecision !== 'REJECT') {
        overallDecision = 'DEFER';
      } else if (
        (rule.action.type === 'RATE_UP' ||
          rule.action.type === 'EXCLUDE' ||
          rule.action.type === 'REQUIRE_DOC' ||
          rule.action.type === 'WARN') &&
        overallDecision === 'ACCEPT'
      ) {
        overallDecision = 'ACCEPT';
      }
    }
    traces.push(trace);
  }

  return {
    ruleSetId: ruleSet.ruleSetId,
    ruleSetVersion: ruleSet.version,
    evaluatedAt: new Date(startTime).toISOString(),
    overallDecision,
    overallDescription: descriptions.length > 0 ? descriptions.join('; ') : '全部规则通过',
    traces,
    matchedRules: traces.filter(t => t.matched),
    blockedBy,
    inputSnapshot: JSON.parse(JSON.stringify(input)),
  };
}

function evaluateCondition<T>(condition: RuleCondition<T>, input: T): { matched: boolean; actualValue: any } {
  const key = condition.field as string;
  const actualValue = getNestedValue(input, key);
  let matched = false;
  switch (condition.operator) {
    case 'EQ':
      matched = actualValue === condition.value;
      break;
    case 'NE':
      matched = actualValue !== condition.value;
      break;
    case 'GT':
      matched = actualValue > condition.value;
      break;
    case 'GTE':
      matched = actualValue >= condition.value;
      break;
    case 'LT':
      matched = actualValue < condition.value;
      break;
    case 'LTE':
      matched = actualValue <= condition.value;
      break;
    case 'IN':
      matched = Array.isArray(condition.value) && condition.value.includes(actualValue);
      break;
    case 'NOT_IN':
      matched = Array.isArray(condition.value) && !condition.value.includes(actualValue);
      break;
    case 'BETWEEN':
      matched = Array.isArray(condition.value) && condition.value.length === 2 &&
        actualValue >= condition.value[0] && actualValue <= condition.value[1];
      break;
    default:
      matched = false;
  }
  return { matched, actualValue };
}

function getNestedValue(obj: any, path: string): any {
  return path.split('.').reduce((acc, part) => acc && acc[part], obj);
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

function bumpVersion(version: string): string {
  const parts = version.split('.').map(Number);
  parts[parts.length - 1]++;
  return parts.join('.');
}
