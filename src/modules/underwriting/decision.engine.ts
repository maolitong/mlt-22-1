import type {
  QuestionnaireSubmission,
  UnderwritingDecision,
  UnderwritingHealthFactor,
  RequiredDocument,
} from './types';
import {
  createRuleSet,
  publishRuleSet,
  evaluateRuleSet,
  type RuleSet,
  type RuleEvaluationResult,
} from '../../common';
import { generateId, now, recordAuditTrail } from '../../common';

const decisionStore: Map<string, UnderwritingDecision> = new Map();

export interface UnderwritingInput {
  heightCm: number;
  weightKg: number;
  hasTumor: boolean;
  hasCardiovascular: boolean;
  hasDiabetes: boolean;
  hasLiverDisease: boolean;
  hasKidneyDisease: boolean;
  hasRespiratory: boolean;
  hadSurgeryIn2Years: boolean;
  smokingStatus: 'NON_SMOKER' | 'EX_SMOKER' | 'LIGHT' | 'HEAVY';
  alcoholStatus: 'NON_DRINKER' | 'OCCASIONAL' | 'MODERATE' | 'HEAVY';
  familyHistory: 'NONE' | 'ONE_PARENT' | 'BOTH_PARENTS';
  annualIncomeWan: number;
  occupationClass: 'CLASS_1' | 'CLASS_2' | 'CLASS_3' | 'CLASS_4' | 'CLASS_5_6';
  pastInsuranceDeclined: boolean;
  existingInsuranceWan: number;
  sumInsured: number;
  insuredAge: number;
  insuredGender: 'MALE' | 'FEMALE';
  productCategory: string;
}

export function buildUnderwritingRuleSet(createdBy: string): RuleSet {
  const rs = createRuleSet(
    'UW-RULES-CORE',
    '人身险智能核保核心规则集',
    'UNDERWRITING',
    [
      {
        ruleCode: 'UW-BMI-OBESITY',
        ruleName: 'BMI肥胖检查',
        description: 'BMI≥30判定为肥胖',
        ruleType: 'ELIGIBILITY',
        condition: { field: 'bmi', operator: 'GTE', value: 30 },
        action: {
          type: 'RATE_UP',
          description: 'BMI超标-肥胖',
          humanReadable: 'BMI≥30（肥胖），需加费承保或转人工核保',
          params: { loadingPercent: 0.3 },
        },
        priority: 100,
        severity: 'WARNING',
      },
      {
        ruleCode: 'UW-BMI-OVERWEIGHT',
        ruleName: 'BMI超重检查',
        description: '28≤BMI<30判定为超重',
        ruleType: 'ELIGIBILITY',
        condition: { field: 'bmi', operator: 'BETWEEN', value: [28, 29.99] },
        action: {
          type: 'RATE_UP',
          description: 'BMI超标-超重',
          humanReadable: '28≤BMI<30（超重），轻度加费',
          params: { loadingPercent: 0.1 },
        },
        priority: 110,
        severity: 'WARNING',
      },
      {
        ruleCode: 'UW-TUMOR-DENY',
        ruleName: '肿瘤/癌症拒保',
        description: '曾被诊断肿瘤/癌症直接拒保',
        ruleType: 'EXCLUSION',
        condition: { field: 'hasTumor', operator: 'EQ', value: true },
        action: {
          type: 'REJECT',
          description: '肿瘤病史拒保',
          humanReadable: '存在肿瘤/癌症/结节/息肉/囊肿等病史，转人工核保或拒保',
          params: { requireManual: true },
        },
        priority: 10,
        severity: 'BLOCKING',
      },
      {
        ruleCode: 'UW-CARDIOVASCULAR',
        ruleName: '心血管疾病',
        description: '心血管疾病需人工核保',
        ruleType: 'ELIGIBILITY',
        condition: { field: 'hasCardiovascular', operator: 'EQ', value: true },
        action: {
          type: 'DEFER',
          description: '心血管疾病需人工核保',
          humanReadable: '存在高血压/冠心病等心血管疾病史，需人工核保（提供体检报告）',
          params: { requiredDocs: ['CARDIOLOGIST_REPORT', 'ECG', 'HOLTER'] },
        },
        priority: 20,
        severity: 'WARNING',
      },
      {
        ruleCode: 'UW-DIABETES-DENY',
        ruleName: '糖尿病拒保',
        description: '糖尿病或糖耐量异常直接拒保',
        ruleType: 'EXCLUSION',
        condition: { field: 'hasDiabetes', operator: 'EQ', value: true },
        action: {
          type: 'REJECT',
          description: '糖尿病拒保',
          humanReadable: '存在糖尿病/糖耐量异常/空腹血糖异常，拒保或转人工核保',
          params: { requireManual: true },
        },
        priority: 15,
        severity: 'BLOCKING',
      },
      {
        ruleCode: 'UW-LIVER',
        ruleName: '肝脏疾病',
        description: '肝脏疾病需人工核保',
        ruleType: 'ELIGIBILITY',
        condition: { field: 'hasLiverDisease', operator: 'EQ', value: true },
        action: {
          type: 'DEFER',
          description: '肝脏疾病需人工核保',
          humanReadable: '存在肝炎/脂肪肝/肝功能异常，需人工核保（提供肝功能检查）',
          params: { requiredDocs: ['LIVER_FUNCTION_TEST', 'ABDOMINAL_ULTRASOUND'] },
        },
        priority: 30,
        severity: 'WARNING',
      },
      {
        ruleCode: 'UW-KIDNEY',
        ruleName: '肾脏疾病',
        description: '肾脏疾病需人工核保',
        ruleType: 'ELIGIBILITY',
        condition: { field: 'hasKidneyDisease', operator: 'EQ', value: true },
        action: {
          type: 'DEFER',
          description: '肾脏疾病需人工核保',
          humanReadable: '存在肾炎/肾功能异常/尿蛋白，需人工核保',
          params: { requiredDocs: ['RENAL_FUNCTION_TEST', 'URINALYSIS'] },
        },
        priority: 35,
        severity: 'WARNING',
      },
      {
        ruleCode: 'UW-RESPIRATORY',
        ruleName: '呼吸系统疾病',
        description: '呼吸系统疾病轻度加费',
        ruleType: 'ELIGIBILITY',
        condition: { field: 'hasRespiratory', operator: 'EQ', value: true },
        action: {
          type: 'RATE_UP',
          description: '呼吸系统疾病加费',
          humanReadable: '存在哮喘/慢性支气管炎等呼吸系统疾病，加费20%承保',
          params: { loadingPercent: 0.2 },
        },
        priority: 40,
        severity: 'WARNING',
      },
      {
        ruleCode: 'UW-SURGERY-2YEARS',
        ruleName: '2年内手术/住院',
        description: '2年内住院手术需人工核保',
        ruleType: 'ELIGIBILITY',
        condition: { field: 'hadSurgeryIn2Years', operator: 'EQ', value: true },
        action: {
          type: 'DEFER',
          description: '2年内手术需人工核保',
          humanReadable: '过去2年内有住院/手术史，需人工核保（提供出院小结）',
          params: { requiredDocs: ['DISCHARGE_SUMMARY', 'OPERATION_RECORD'] },
        },
        priority: 50,
        severity: 'WARNING',
      },
      {
        ruleCode: 'UW-HEAVY-SMOKING',
        ruleName: '重度吸烟加费',
        description: '每日吸烟>10支加费',
        ruleType: 'PRICING',
        condition: { field: 'smokingStatus', operator: 'EQ', value: 'HEAVY' },
        action: {
          type: 'RATE_UP',
          description: '重度吸烟加费',
          humanReadable: '每日吸烟>10支，加费30%承保',
          params: { loadingPercent: 0.3 },
        },
        priority: 60,
        severity: 'INFO',
      },
      {
        ruleCode: 'UW-LIGHT-SMOKING',
        ruleName: '轻度吸烟加费',
        description: '每日吸烟≤10支轻度加费',
        ruleType: 'PRICING',
        condition: { field: 'smokingStatus', operator: 'EQ', value: 'LIGHT' },
        action: {
          type: 'RATE_UP',
          description: '轻度吸烟加费',
          humanReadable: '每日吸烟≤10支，加费10%承保',
          params: { loadingPercent: 0.1 },
        },
        priority: 65,
        severity: 'INFO',
      },
      {
        ruleCode: 'UW-HEAVY-DRINKING',
        ruleName: '重度饮酒',
        description: '频繁大量饮酒需人工核保',
        ruleType: 'ELIGIBILITY',
        condition: { field: 'alcoholStatus', operator: 'EQ', value: 'HEAVY' },
        action: {
          type: 'DEFER',
          description: '重度饮酒需人工核保',
          humanReadable: '频繁大量饮酒，需人工核保（需肝功能检查）',
          params: { requiredDocs: ['LIVER_FUNCTION_TEST'] },
        },
        priority: 70,
        severity: 'WARNING',
      },
      {
        ruleCode: 'UW-FAMILY-HISTORY-MULTIPLE',
        ruleName: '多位亲属家族病史',
        description: '多位亲属60岁前患病加费',
        ruleType: 'PRICING',
        condition: { field: 'familyHistory', operator: 'EQ', value: 'BOTH_PARENTS' },
        action: {
          type: 'RATE_UP',
          description: '家族病史加费',
          humanReadable: '双方父母或多位亲属60岁前患重大疾病，加费15%承保',
          params: { loadingPercent: 0.15 },
        },
        priority: 80,
        severity: 'INFO',
      },
      {
        ruleCode: 'UW-HIGH-RISK-OCCUPATION',
        ruleName: '高风险职业',
        description: '4类及以上职业限制',
        ruleType: 'ELIGIBILITY',
        condition: { field: 'occupationClass', operator: 'IN', value: ['CLASS_4', 'CLASS_5_6'] },
        action: {
          type: 'DEFER',
          description: '高风险职业需人工核保',
          humanReadable: '4类及以上高风险职业，需人工核保评估职业风险',
          params: { requiredDocs: ['OCCUPATION_CERTIFICATE', 'WORK_ENVIRONMENT_DESCRIPTION'] },
        },
        priority: 90,
        severity: 'WARNING',
      },
      {
        ruleCode: 'UW-INCOME-LEVERAGE',
        ruleName: '保额收入杠杆',
        description: '保额超过年收入20倍需人工核保',
        ruleType: 'ELIGIBILITY',
        condition: { field: 'incomeLeverageRatio', operator: 'GT', value: 20 },
        action: {
          type: 'DEFER',
          description: '保额过高需财务核保',
          humanReadable: '保额超过年收入20倍，需人工财务核保（提供收入证明）',
          params: { requiredDocs: ['INCOME_PROOF', 'TAX_RETURN'] },
        },
        priority: 120,
        severity: 'WARNING',
      },
      {
        ruleCode: 'UW-CUMULATIVE-RISK',
        ruleName: '累计风险保额',
        description: '累计保额超过500万需人工核保',
        ruleType: 'ELIGIBILITY',
        condition: { field: 'cumulativeRiskWan', operator: 'GT', value: 500 },
        action: {
          type: 'DEFER',
          description: '累计风险过高需人工核保',
          humanReadable: '本次+累计保额超过500万，需人工核保（财务问卷+生活调查）',
          params: { requiredDocs: ['FINANCIAL_QUESTIONNAIRE', 'FIELD_INVESTIGATION'] },
        },
        priority: 130,
        severity: 'WARNING',
      },
      {
        ruleCode: 'UW-PAST-DECLINE',
        ruleName: '过往拒保史',
        description: '2年内被拒保/延期/加费需人工核保',
        ruleType: 'ELIGIBILITY',
        condition: { field: 'pastInsuranceDeclined', operator: 'EQ', value: true },
        action: {
          type: 'DEFER',
          description: '过往承保异常史需人工核保',
          humanReadable: '2年内有被其他保险公司拒保/延期/加费/除外记录，需人工核保审查',
          params: { requiredDocs: ['PAST_INSURANCE_LETTER'] },
        },
        priority: 140,
        severity: 'WARNING',
      },
    ],
    ['初始智能核保规则集V1.0']
  );
  publishRuleSet(rs.ruleSetId);
  return rs;
}

export function extractUnderwritingInput(
  submission: QuestionnaireSubmission,
  sumInsured: number
): UnderwritingInput {
  const answerMap = new Map(submission.answers.map(a => [a.questionCode, a]));

  const getBoolean = (code: string): boolean => {
    const a = answerMap.get(code);
    if (!a) return false;
    if (a.booleanValue !== undefined) return a.booleanValue;
    return a.selectedOptionCodes?.[0] === 'YES';
  };

  const getOption = (code: string): string | undefined => {
    return answerMap.get(code)?.selectedOptionCodes?.[0];
  };

  const getNumber = (code: string): number => {
    return answerMap.get(code)?.numberValue ?? 0;
  };

  const heightCm = getNumber('Q-BASIC-HEIGHT');
  const weightKg = getNumber('Q-BASIC-WEIGHT');

  return {
    heightCm,
    weightKg,
    hasTumor: getBoolean('Q-HEALTH-TUMOR'),
    hasCardiovascular: getBoolean('Q-HEALTH-CARDIOVASCULAR'),
    hasDiabetes: getBoolean('Q-HEALTH-DIABETES'),
    hasLiverDisease: getBoolean('Q-HEALTH-LIVER'),
    hasKidneyDisease: getBoolean('Q-HEALTH-KIDNEY'),
    hasRespiratory: getBoolean('Q-HEALTH-RESPIRATORY'),
    hadSurgeryIn2Years: getBoolean('Q-HEALTH-SURGERY'),
    smokingStatus: (getOption('Q-HABIT-SMOKING') ?? 'NON_SMOKER') as any,
    alcoholStatus: (getOption('Q-HABIT-ALCOHOL') ?? 'NON_DRINKER') as any,
    familyHistory: (getOption('Q-HABIT-FAMILY-HISTORY') ?? 'NONE') as any,
    annualIncomeWan: getNumber('Q-FIN-INCOME'),
    occupationClass: (getOption('Q-FIN-OCCUPATION') ?? 'CLASS_1') as any,
    pastInsuranceDeclined: getBoolean('Q-INS-PAST-DECLINE'),
    existingInsuranceWan: getNumber('Q-INS-EXISTING-AMOUNT'),
    sumInsured,
    insuredAge: 0,
    insuredGender: 'MALE',
    productCategory: 'LIFE',
  };
}

export function enrichUnderwritingInput(
  input: UnderwritingInput,
  extra: Partial<UnderwritingInput>
): UnderwritingInput & {
  bmi: number;
  incomeLeverageRatio: number;
  cumulativeRiskWan: number;
} {
  const merged = { ...input, ...extra };
  const bmi = merged.heightCm > 0
    ? parseFloat((merged.weightKg / Math.pow(merged.heightCm / 100, 2)).toFixed(2))
    : 0;
  const sumInsuredWan = merged.sumInsured / 10000;
  const incomeLeverageRatio = merged.annualIncomeWan > 0
    ? parseFloat((sumInsuredWan / merged.annualIncomeWan).toFixed(2))
    : 999;
  const cumulativeRiskWan = sumInsuredWan + merged.existingInsuranceWan;
  return { ...merged, bmi, incomeLeverageRatio, cumulativeRiskWan };
}

export function makeUnderwritingDecision(
  ruleSet: RuleSet,
  input: UnderwritingInput & {
    bmi: number;
    incomeLeverageRatio: number;
    cumulativeRiskWan: number;
  },
  submissionId: string,
  policyApplicationId?: string,
  operatorId?: string,
  operatorName?: string
): {
  decision: UnderwritingDecision;
  ruleResult: RuleEvaluationResult;
  healthFactors: UnderwritingHealthFactor[];
} {
  const ruleResult = evaluateRuleSet(ruleSet, input as any);

  const healthFactors: UnderwritingHealthFactor[] = [];
  let totalLoading = 0;
  const excludedCoverageCodes: string[] = [];
  const requiredDocsMap = new Map<string, RequiredDocument>();

  if (input.bmi >= 30) {
    healthFactors.push({
      factorCode: 'HF-BMI-OBESITY',
      factorName: '肥胖（BMI≥30）',
      factorType: 'HEALTH_DISCLOSURE',
      severity: 'MODERATE',
      sourceQuestionIds: ['Q-BASIC-HEIGHT', 'Q-BASIC-WEIGHT'],
      rawAnswerValues: [input.heightCm, input.weightKg, input.bmi],
      description: `身高${input.heightCm}cm，体重${input.weightKg}kg，BMI=${input.bmi}，判定为肥胖`,
      loadingPercent: 0.3,
    });
  } else if (input.bmi >= 28) {
    healthFactors.push({
      factorCode: 'HF-BMI-OVERWEIGHT',
      factorName: '超重（28≤BMI<30）',
      factorType: 'HEALTH_DISCLOSURE',
      severity: 'MILD',
      sourceQuestionIds: ['Q-BASIC-HEIGHT', 'Q-BASIC-WEIGHT'],
      rawAnswerValues: [input.heightCm, input.weightKg, input.bmi],
      description: `身高${input.heightCm}cm，体重${input.weightKg}kg，BMI=${input.bmi}，判定为超重`,
      loadingPercent: 0.1,
    });
  }

  if (input.hasRespiratory) {
    healthFactors.push({
      factorCode: 'HF-RESPIRATORY',
      factorName: '呼吸系统疾病',
      factorType: 'HEALTH_DISCLOSURE',
      severity: 'MILD',
      sourceQuestionIds: ['Q-HEALTH-RESPIRATORY'],
      rawAnswerValues: [true],
      description: '存在哮喘/慢性支气管炎等呼吸系统疾病史',
      loadingPercent: 0.2,
    });
  }

  if (input.smokingStatus === 'HEAVY') {
    healthFactors.push({
      factorCode: 'HF-SMOKING-HEAVY',
      factorName: '重度吸烟',
      factorType: 'HABIT',
      severity: 'MILD',
      sourceQuestionIds: ['Q-HABIT-SMOKING'],
      rawAnswerValues: ['HEAVY'],
      description: '每日吸烟>10支，判定为重度吸烟',
      loadingPercent: 0.3,
    });
  } else if (input.smokingStatus === 'LIGHT') {
    healthFactors.push({
      factorCode: 'HF-SMOKING-LIGHT',
      factorName: '轻度吸烟',
      factorType: 'HABIT',
      severity: 'NONE',
      sourceQuestionIds: ['Q-HABIT-SMOKING'],
      rawAnswerValues: ['LIGHT'],
      description: '每日吸烟≤10支，判定为轻度吸烟',
      loadingPercent: 0.1,
    });
  }

  if (input.familyHistory === 'BOTH_PARENTS') {
    healthFactors.push({
      factorCode: 'HF-FAMILY-HX-MULTIPLE',
      factorName: '多位亲属家族病史',
      factorType: 'FAMILY_HISTORY',
      severity: 'MILD',
      sourceQuestionIds: ['Q-HABIT-FAMILY-HISTORY'],
      rawAnswerValues: ['BOTH_PARENTS'],
      description: '双方父母或多位亲属60岁前患重大疾病',
      loadingPercent: 0.15,
    });
  } else if (input.familyHistory === 'ONE_PARENT') {
    healthFactors.push({
      factorCode: 'HF-FAMILY-HX-ONE',
      factorName: '单方父母家族病史',
      factorType: 'FAMILY_HISTORY',
      severity: 'NONE',
      sourceQuestionIds: ['Q-HABIT-FAMILY-HISTORY'],
      rawAnswerValues: ['ONE_PARENT'],
      description: '一方父母60岁前患重大疾病，需关注',
      loadingPercent: 0,
    });
  }

  for (const trace of ruleResult.matchedRules) {
    const action = trace.actionTaken;
    if (!action) continue;
    if (action.params?.loadingPercent) {
      totalLoading += action.params.loadingPercent;
    }
    if (action.params?.excludeCoverage) {
      excludedCoverageCodes.push(...(action.params.excludeCoverage as string[]));
    }
    if (action.params?.requiredDocs) {
      for (const docType of action.params.requiredDocs as string[]) {
        if (!requiredDocsMap.has(docType)) {
          requiredDocsMap.set(docType, {
            documentType: docType,
            documentName: DOCUMENT_DISPLAY_NAMES[docType] ?? docType,
            description: DOCUMENT_DESCRIPTIONS[docType] ?? '请上传相关资料',
            isMandatory: true,
            dueDays: 15,
            placeholderUrl: `placeholder://documents/${docType}.pdf`,
          });
        }
      }
    }
  }

  const requiredDocuments = Array.from(requiredDocsMap.values());

  const decisionTypeMap: Record<string, UnderwritingDecision['finalApproval']> = {
    ACCEPT: totalLoading >= 0.5 ? 'SUBSTANDARD_C' :
            totalLoading >= 0.3 ? 'SUBSTANDARD_B' :
            totalLoading >= 0.1 ? 'SUBSTANDARD_A' : 'STANDARD',
    WARN: totalLoading >= 0.3 ? 'SUBSTANDARD_B' : 'SUBSTANDARD_A',
    RATE_UP: totalLoading >= 0.5 ? 'SUBSTANDARD_C' :
             totalLoading >= 0.3 ? 'SUBSTANDARD_B' :
             totalLoading >= 0.1 ? 'SUBSTANDARD_A' : 'RATED_UP',
    EXCLUDE: 'EXCLUSION',
    DEFER: 'STANDARD',
    REJECT: 'DECLINED',
  };

  const overallDecision = ruleResult.blockedBy ? 'REJECTED' :
    ruleResult.overallDecision === 'DEFER' || requiredDocuments.length > 0 ? 'MANUAL_REVIEW' :
    ruleResult.overallDecision === 'REJECT' ? 'REJECTED' : 'AUTO_APPROVED';

  const finalApproval = overallDecision === 'REJECTED' ? 'DECLINED' :
    overallDecision === 'MANUAL_REVIEW' ? 'STANDARD' :
    (decisionTypeMap[ruleResult.overallDecision] ?? 'STANDARD');

  const decision: UnderwritingDecision = {
    decisionId: generateId('UWD-'),
    policyApplicationId,
    questionnaireSubmissionId: submissionId,
    decision: overallDecision === 'AUTO_APPROVED' ? 'AUTO_APPROVED' :
              overallDecision === 'MANUAL_REVIEW' ? 'MANUAL_REVIEW' : 'REJECTED',
    overallDescription: overallDecision === 'AUTO_APPROVED'
      ? (healthFactors.length > 0
          ? `智能核保通过：${healthFactors.length}项健康因子，累计加费${(totalLoading * 100).toFixed(0)}%`
          : '智能核保通过：标准体承保，无健康加费')
      : overallDecision === 'MANUAL_REVIEW'
        ? `智能核保转人工：需提供${requiredDocuments.length}份材料${ruleResult.overallDescription}`
        : `智能核保拒保：${ruleResult.blockedBy?.actionTaken?.humanReadable ?? ruleResult.overallDescription}`,
    finalApproval,
    overallLoadingPercent: totalLoading,
    excludedCoverageCodes,
    requiredDocuments,
    healthFactors,
    ruleTraces: ruleResult.matchedRules.map(t => ({
      ruleId: t.ruleId,
      ruleCode: t.ruleCode,
      ruleName: t.ruleName,
      matched: t.matched,
      matchedEvidence: { conditionValue: t.conditionValue, actualValue: t.actualValue },
      impact: t.actionTaken?.humanReadable ?? '无影响',
    })),
    decisionSnapshot: {
      input,
      ruleResult: {
        ruleSetId: ruleResult.ruleSetId,
        ruleSetVersion: ruleResult.ruleSetVersion,
        overallDecision: ruleResult.overallDecision,
        matchedRuleCount: ruleResult.matchedRules.length,
        blockedByRule: ruleResult.blockedBy?.ruleCode,
      },
    },
    madeAt: now(),
    madeBy: overallDecision === 'AUTO_APPROVED' ? undefined : operatorId,
    isManualDecision: overallDecision !== 'AUTO_APPROVED',
  };

  decisionStore.set(decision.decisionId, decision);
  recordAuditTrail(decision.decisionId, {
    operationType: 'UW_DECISION_MADE',
    operatorId: operatorId ?? 'AUTO_UW_ENGINE',
    operatorName: operatorName ?? '智能核保引擎',
    afterSnapshot: JSON.parse(JSON.stringify(decision)),
    changeReason: `核保决策：${decision.decision}`,
  });

  return { decision, ruleResult, healthFactors };
}

const DOCUMENT_DISPLAY_NAMES: Record<string, string> = {
  CARDIOLOGIST_REPORT: '心内科专科医师报告',
  ECG: '心电图检查报告',
  HOLTER: '24小时动态心电图',
  LIVER_FUNCTION_TEST: '肝功能检查（谷丙/谷草转氨酶等）',
  ABDOMINAL_ULTRASOUND: '腹部B超报告',
  RENAL_FUNCTION_TEST: '肾功能检查（肌酐/尿素氮等）',
  URINALYSIS: '尿常规+尿微量白蛋白',
  DISCHARGE_SUMMARY: '出院小结/住院病历',
  OPERATION_RECORD: '手术记录',
  OCCUPATION_CERTIFICATE: '职业证明/在职证明',
  WORK_ENVIRONMENT_DESCRIPTION: '工作环境与岗位职责说明',
  INCOME_PROOF: '收入证明/工资流水',
  TAX_RETURN: '个人所得税完税证明',
  FINANCIAL_QUESTIONNAIRE: '财务核保问卷',
  FIELD_INVESTIGATION: '生存调查报告/契调报告',
  PAST_INSURANCE_LETTER: '过往保险公司核保结论通知书',
  FINANCIAL_STATEMENT: '财务状况声明',
  PHYSICAL_EXAM: '体检报告',
  HEALTH_REPORT: '健康告知补充声明',
};

const DOCUMENT_DESCRIPTIONS: Record<string, string> = {
  CARDIOLOGIST_REPORT: '请提供近6个月内心内科专科医师出具的诊断及治疗评估报告',
  ECG: '请提供近3个月内静息心电图检查报告',
  HOLTER: '请提供近3个月内24小时动态心电图监测报告',
  LIVER_FUNCTION_TEST: '请提供近3个月内肝功能全套检查报告',
  ABDOMINAL_ULTRASOUND: '请提供近6个月内腹部B超/彩超检查报告',
  RENAL_FUNCTION_TEST: '请提供近3个月内肾功能检查报告',
  URINALYSIS: '请提供近3个月内尿常规及尿微量白蛋白检查',
  DISCHARGE_SUMMARY: '请提供历次住院的出院小结或住院病历首页',
  OPERATION_RECORD: '请提供手术记录、麻醉记录及病理报告',
  OCCUPATION_CERTIFICATE: '请提供单位出具的在职证明及岗位说明',
  WORK_ENVIRONMENT_DESCRIPTION: '请详细描述工作内容、工作环境及安全防护措施',
  INCOME_PROOF: '请提供近6个月工资银行流水或单位收入证明',
  TAX_RETURN: '请提供近1年个人所得税纳税申报表或完税凭证',
  FINANCIAL_QUESTIONNAIRE: '请填写并签署财务核保问卷（系统生成后签字上传）',
  FIELD_INVESTIGATION: '请配合公司安排的生存调查人员完成面访',
  PAST_INSURANCE_LETTER: '请提供过往保险公司出具的核保结论通知书或批单',
  FINANCIAL_STATEMENT: '请提供个人资产负债表及收入来源说明',
  PHYSICAL_EXAM: '请完成保险公司指定项目的体检',
  HEALTH_REPORT: '请提供详细的病史陈述及近期复查报告',
};

export function getUnderwritingDecision(id: string): UnderwritingDecision | undefined {
  return decisionStore.get(id);
}
