import type {
  QuestionnaireTemplate,
  QuestionnaireSection,
  Question,
  QuestionOption,
  UnderwritingFactorType,
  QuestionType,
} from './types';
import { generateId, now } from '../../common';

const templateStore: Map<string, QuestionnaireTemplate> = new Map();

export function createBooleanOptions(
  yesFlag: QuestionOption['flag'] = 'NORMAL',
  noFlag: QuestionOption['flag'] = 'NORMAL'
): QuestionOption[] {
  return [
    {
      optionId: generateId('OPT-'),
      optionCode: 'YES',
      optionText: '是',
      flag: yesFlag,
    },
    {
      optionId: generateId('OPT-'),
      optionCode: 'NO',
      optionText: '否',
      flag: noFlag,
    },
  ];
}

export function buildQuestion(params: {
  questionCode: string;
  section: QuestionnaireSection;
  sectionOrder: number;
  questionOrder: number;
  questionText: string;
  questionType: QuestionType;
  factorType: UnderwritingFactorType;
  options?: QuestionOption[];
  helpText?: string;
  conditions?: Question['conditions'];
  applicableProductCategories?: string[];
  createdBy: string;
  isRequired?: boolean;
}): Question {
  return {
    id: generateId('Q-'),
    questionCode: params.questionCode,
    sectionId: params.section.sectionId,
    sectionTitle: params.section.sectionTitle,
    sectionOrder: params.sectionOrder,
    questionOrder: params.questionOrder,
    questionText: params.questionText,
    questionType: params.questionType,
    factorType: params.factorType,
    options: params.options,
    helpText: params.helpText,
    isRequired: params.isRequired ?? true,
    conditions: params.conditions,
    applicableProductCategories: params.applicableProductCategories,
    createdAt: now(),
    updatedAt: now(),
    createdBy: params.createdBy,
  };
}

export function createSection(params: {
  sectionCode: string;
  sectionTitle: string;
  sectionDescription: string;
  sectionOrder: number;
  applicableProductCategories?: string[];
}): QuestionnaireSection {
  return {
    sectionId: generateId('SEC-'),
    sectionCode: params.sectionCode,
    sectionTitle: params.sectionTitle,
    sectionDescription: params.sectionDescription,
    sectionOrder: params.sectionOrder,
    applicableProductCategories: params.applicableProductCategories,
  };
}

export function buildStandardQuestionnaire(createdBy: string): QuestionnaireTemplate {
  const section1 = createSection({
    sectionCode: 'SEC-BASIC-INFO',
    sectionTitle: '基本信息',
    sectionDescription: '请填写被保险人的基本信息',
    sectionOrder: 1,
  });
  const section2 = createSection({
    sectionCode: 'SEC-HEALTH-DISCLOSURE',
    sectionTitle: '健康告知',
    sectionDescription: '请如实告知以下健康状况',
    sectionOrder: 2,
  });
  const section3 = createSection({
    sectionCode: 'SEC-LIFESTYLE-HABIT',
    sectionTitle: '生活习惯',
    sectionDescription: '请告知生活习惯与既往症',
    sectionOrder: 3,
  });
  const section4 = createSection({
    sectionCode: 'SEC-FINANCIAL-OCCUPATION',
    sectionTitle: '财务与职业',
    sectionDescription: '请告知财务状况与职业信息',
    sectionOrder: 4,
  });
  const section5 = createSection({
    sectionCode: 'SEC-INSURANCE-HISTORY',
    sectionTitle: '投保历史',
    sectionDescription: '请告知过往投保情况',
    sectionOrder: 5,
  });

  const qBasicHeight = buildQuestion({
    questionCode: 'Q-BASIC-HEIGHT',
    section: section1,
    sectionOrder: 1,
    questionOrder: 1,
    questionText: '身高（厘米）',
    questionType: 'NUMBER',
    factorType: 'HEALTH_DISCLOSURE',
    createdBy,
    applicableProductCategories: ['LIFE', 'CRITICAL_ILLNESS', 'MEDICAL'],
    isRequired: true,
  });

  const qBasicWeight = buildQuestion({
    questionCode: 'Q-BASIC-WEIGHT',
    section: section1,
    sectionOrder: 1,
    questionOrder: 2,
    questionText: '体重（公斤）',
    questionType: 'NUMBER',
    factorType: 'HEALTH_DISCLOSURE',
    createdBy,
    applicableProductCategories: ['LIFE', 'CRITICAL_ILLNESS', 'MEDICAL'],
    isRequired: true,
  });

  const qHealth1 = buildQuestion({
    questionCode: 'Q-HEALTH-TUMOR',
    section: section2,
    sectionOrder: 2,
    questionOrder: 1,
    questionText: '是否曾被诊断或怀疑患有肿瘤、癌症、肿块、结节、息肉、囊肿等疾病？',
    questionType: 'BOOLEAN',
    factorType: 'HEALTH_DISCLOSURE',
    options: createBooleanOptions('CRITICAL', 'NORMAL'),
    helpText: '包含良性与恶性，如甲状腺结节、乳腺结节、胃肠息肉、肝囊肿等',
    createdBy,
  });

  const qHealth2 = buildQuestion({
    questionCode: 'Q-HEALTH-CARDIOVASCULAR',
    section: section2,
    sectionOrder: 2,
    questionOrder: 2,
    questionText: '是否曾患有高血压、冠心病、心肌梗死、心律失常、心功能不全等心血管疾病？',
    questionType: 'BOOLEAN',
    factorType: 'HEALTH_DISCLOSURE',
    options: createBooleanOptions('CRITICAL', 'NORMAL'),
    createdBy,
  });

  const qHealth3 = buildQuestion({
    questionCode: 'Q-HEALTH-DIABETES',
    section: section2,
    sectionOrder: 2,
    questionOrder: 3,
    questionText: '是否曾被诊断患有糖尿病、糖耐量异常或空腹血糖异常？',
    questionType: 'BOOLEAN',
    factorType: 'HEALTH_DISCLOSURE',
    options: createBooleanOptions('CRITICAL', 'NORMAL'),
    createdBy,
  });

  const qHealth4 = buildQuestion({
    questionCode: 'Q-HEALTH-LIVER',
    section: section2,
    sectionOrder: 2,
    questionOrder: 4,
    questionText: '是否曾患有肝炎、脂肪肝、肝硬化、肝功能异常等肝脏疾病？',
    questionType: 'BOOLEAN',
    factorType: 'HEALTH_DISCLOSURE',
    options: createBooleanOptions('RISK', 'NORMAL'),
    createdBy,
  });

  const qHealth5 = buildQuestion({
    questionCode: 'Q-HEALTH-KIDNEY',
    section: section2,
    sectionOrder: 2,
    questionOrder: 5,
    questionText: '是否曾患有肾炎、肾病综合征、肾功能异常、尿蛋白等肾脏疾病？',
    questionType: 'BOOLEAN',
    factorType: 'HEALTH_DISCLOSURE',
    options: createBooleanOptions('RISK', 'NORMAL'),
    createdBy,
  });

  const qHealth6 = buildQuestion({
    questionCode: 'Q-HEALTH-RESPIRATORY',
    section: section2,
    sectionOrder: 2,
    questionOrder: 6,
    questionText: '是否曾患有哮喘、慢性支气管炎、肺气肿、肺结核等呼吸系统疾病？',
    questionType: 'BOOLEAN',
    factorType: 'HEALTH_DISCLOSURE',
    options: createBooleanOptions('ATTENTION', 'NORMAL'),
    createdBy,
  });

  const qHealth7 = buildQuestion({
    questionCode: 'Q-HEALTH-SURGERY',
    section: section2,
    sectionOrder: 2,
    questionOrder: 7,
    questionText: '过去2年内是否曾住院治疗或接受过手术？',
    questionType: 'BOOLEAN',
    factorType: 'HEALTH_DISCLOSURE',
    options: createBooleanOptions('ATTENTION', 'NORMAL'),
    helpText: '包含门诊手术与住院手术，感冒发烧等常规门诊除外',
    createdBy,
  });

  const qHabit1 = buildQuestion({
    questionCode: 'Q-HABIT-SMOKING',
    section: section3,
    sectionOrder: 3,
    questionOrder: 1,
    questionText: '是否吸烟？（每日吸烟≥1支且连续6个月以上）',
    questionType: 'SINGLE_CHOICE',
    factorType: 'HABIT',
    options: [
      {
        optionId: generateId('OPT-'),
        optionCode: 'NON_SMOKER',
        optionText: '从不吸烟',
        flag: 'NORMAL',
      },
      {
        optionId: generateId('OPT-'),
        optionCode: 'EX_SMOKER',
        optionText: '已戒烟超过2年',
        flag: 'NORMAL',
      },
      {
        optionId: generateId('OPT-'),
        optionCode: 'LIGHT',
        optionText: '每日吸烟≤10支',
        flag: 'ATTENTION',
      },
      {
        optionId: generateId('OPT-'),
        optionCode: 'HEAVY',
        optionText: '每日吸烟>10支',
        flag: 'RISK',
      },
    ],
    createdBy,
  });

  const qHabit2 = buildQuestion({
    questionCode: 'Q-HABIT-ALCOHOL',
    section: section3,
    sectionOrder: 3,
    questionOrder: 2,
    questionText: '饮酒情况？',
    questionType: 'SINGLE_CHOICE',
    factorType: 'HABIT',
    options: [
      {
        optionId: generateId('OPT-'),
        optionCode: 'NON_DRINKER',
        optionText: '从不饮酒',
        flag: 'NORMAL',
      },
      {
        optionId: generateId('OPT-'),
        optionCode: 'OCCASIONAL',
        optionText: '偶尔少量（每周≤1次）',
        flag: 'NORMAL',
      },
      {
        optionId: generateId('OPT-'),
        optionCode: 'MODERATE',
        optionText: '经常适量（每周2-4次）',
        flag: 'ATTENTION',
      },
      {
        optionId: generateId('OPT-'),
        optionCode: 'HEAVY',
        optionText: '频繁大量（每周≥5次）',
        flag: 'RISK',
      },
    ],
    createdBy,
  });

  const qHabit3 = buildQuestion({
    questionCode: 'Q-HABIT-FAMILY-HISTORY',
    section: section3,
    sectionOrder: 3,
    questionOrder: 3,
    questionText: '直系亲属（父母、兄弟姐妹）中是否有在60岁前被诊断癌症、心脏病、糖尿病等重大疾病？',
    questionType: 'SINGLE_CHOICE',
    factorType: 'FAMILY_HISTORY',
    options: [
      {
        optionId: generateId('OPT-'),
        optionCode: 'NONE',
        optionText: '无',
        flag: 'NORMAL',
      },
      {
        optionId: generateId('OPT-'),
        optionCode: 'ONE_PARENT',
        optionText: '一方父母在60岁前患病',
        flag: 'ATTENTION',
      },
      {
        optionId: generateId('OPT-'),
        optionCode: 'BOTH_PARENTS',
        optionText: '双方父母或多位亲属患病',
        flag: 'RISK',
      },
    ],
    createdBy,
  });

  const qFin1 = buildQuestion({
    questionCode: 'Q-FIN-INCOME',
    section: section4,
    sectionOrder: 4,
    questionOrder: 1,
    questionText: '被保险人的年收入（万元）',
    questionType: 'NUMBER',
    factorType: 'FINANCIAL',
    helpText: '用于评估保险金额与收入的匹配合理性（保险金额一般不超过年收入的10-20倍）',
    createdBy,
  });

  const qFin2 = buildQuestion({
    questionCode: 'Q-FIN-OCCUPATION',
    section: section4,
    sectionOrder: 4,
    questionOrder: 2,
    questionText: '职业类别',
    questionType: 'SINGLE_CHOICE',
    factorType: 'OCCUPATION',
    options: [
      { optionId: generateId('OPT-'), optionCode: 'CLASS_1', optionText: '1类 - 办公室内勤、文职人员', flag: 'NORMAL' },
      { optionId: generateId('OPT-'), optionCode: 'CLASS_2', optionText: '2类 - 外勤、销售人员、一般技术人员', flag: 'NORMAL' },
      { optionId: generateId('OPT-'), optionCode: 'CLASS_3', optionText: '3类 - 一般生产工人、服务业', flag: 'ATTENTION' },
      { optionId: generateId('OPT-'), optionCode: 'CLASS_4', optionText: '4类 - 高风险操作工人', flag: 'RISK' },
      { optionId: generateId('OPT-'), optionCode: 'CLASS_5_6', optionText: '5-6类 - 高空、井下、特种作业', flag: 'CRITICAL' },
    ],
    createdBy,
  });

  const qIns1 = buildQuestion({
    questionCode: 'Q-INS-PAST-DECLINE',
    section: section5,
    sectionOrder: 5,
    questionOrder: 1,
    questionText: '过去2年内投保人身保险是否曾被延期、加费、拒保、除外或解除合同？',
    questionType: 'BOOLEAN',
    factorType: 'INSURANCE_HISTORY',
    options: createBooleanOptions('RISK', 'NORMAL'),
    createdBy,
  });

  const qIns2 = buildQuestion({
    questionCode: 'Q-INS-EXISTING-AMOUNT',
    section: section5,
    sectionOrder: 5,
    questionOrder: 2,
    questionText: '现有有效人身保险累计身故/重疾保额（万元）',
    questionType: 'NUMBER',
    factorType: 'INSURANCE_HISTORY',
    helpText: '用于评估累计风险保额是否超标',
    createdBy,
  });

  const sections = [section1, section2, section3, section4, section5];
  const questions = [
    qBasicHeight, qBasicWeight,
    qHealth1, qHealth2, qHealth3, qHealth4, qHealth5, qHealth6, qHealth7,
    qHabit1, qHabit2, qHabit3,
    qFin1, qFin2,
    qIns1, qIns2,
  ];

  const template: QuestionnaireTemplate = {
    id: generateId('QT-'),
    templateCode: 'UW-QUESTIONNAIRE-STANDARD',
    templateName: '人身保险标准智能核保问卷',
    templateVersion: '1.0.0',
    applicableProductCategories: ['LIFE', 'CRITICAL_ILLNESS', 'MEDICAL', 'ACCIDENT', 'ANNUITY'],
    sections,
    questions,
    description: '适用于人身险全品类的标准智能核保问卷，包含健康告知、生活习惯、财务职业等维度',
    status: 'PUBLISHED',
    ruleSetId: '',
    ruleSetVersion: '1.0.0',
    boundAt: now(),
    boundBy: createdBy,
    createdAt: now(),
    updatedAt: now(),
    createdBy,
  };

  templateStore.set(template.id, template);
  return template;
}

export function getQuestionnaireTemplate(id: string): QuestionnaireTemplate | undefined {
  return templateStore.get(id);
}

export function listQuestionnaireTemplates(): QuestionnaireTemplate[] {
  return Array.from(templateStore.values());
}
