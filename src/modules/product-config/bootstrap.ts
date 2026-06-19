import type { Product } from './types';
import { createProduct } from './product.factory';

export function initializeSampleProducts(createdBy: string): {
  termLife: Product;
  criticalIllness: Product;
  medical: Product;
  accident: Product;
  annuity: Product;
} {
  const termLife = createProduct({
    productCode: 'TERM-LIFE-2024',
    productName: '安心守护定期寿险',
    productCategory: 'LIFE',
    productType: 'MAIN',
    shortName: '定期寿险',
    description: '为家庭经济支柱提供高性价比身故保障，保障期间可选10/20/30年或至60/70周岁',
    regulatoryProductCode: 'SBC-LL-TERM-2024-001',
    ageRuleSet: 'LIFE_STANDARD',
    coverageTemplates: ['DEATH_BASIC'],
    policyTermOptions: [
      { value: 10, unit: 'YEAR' },
      { value: 20, unit: 'YEAR' },
      { value: 30, unit: 'YEAR' },
      { value: 60, unit: 'TO_AGE' },
      { value: 70, unit: 'TO_AGE' },
    ],
    defaultPolicyTerm: { value: 20, unit: 'YEAR' },
    paymentTermOptions: [
      { value: 1, unit: 'YEAR' },
      { value: 5, unit: 'YEAR' },
      { value: 10, unit: 'YEAR' },
      { value: 20, unit: 'YEAR' },
      { value: 30, unit: 'YEAR' },
    ],
    defaultPaymentTerm: { value: 20, unit: 'YEAR' },
    gracePeriodDays: 60,
    reinstatementMaxDays: 730,
    filingNumber: '保监寿险〔2024〕001号',
    filingDate: '2024-01-15T00:00:00.000Z',
    approvedBy: '张三',
    approvalDate: '2024-02-01T00:00:00.000Z',
    supervisoryAuthority: '国家金融监督管理总局',
    createdBy,
    tags: ['高杠杆', '家庭保障', '纯保障型'],
  });

  const criticalIllness = createProduct({
    productCode: 'CI-2024-MULTI',
    productName: '康健无忧多次给付重疾险',
    productCategory: 'CRITICAL_ILLNESS',
    productType: 'MAIN',
    shortName: '多次重疾',
    description: '覆盖120种重大疾病，分5组最多给付5次，含中症/轻症保障，身故双重给付',
    regulatoryProductCode: 'SBC-HL-CI-2024-002',
    ageRuleSet: 'CRITICAL_ILLNESS',
    coverageTemplates: ['DEATH_BASIC', 'CRITICAL_ILLNESS_BASIC'],
    eligibleRiderProductIds: [],
    policyTermOptions: [
      { value: 30, unit: 'YEAR' },
      { value: 70, unit: 'TO_AGE' },
      { value: 0, unit: 'WHOLE_LIFE' },
    ],
    defaultPolicyTerm: { value: 0, unit: 'WHOLE_LIFE' },
    paymentTermOptions: [
      { value: 10, unit: 'YEAR' },
      { value: 15, unit: 'YEAR' },
      { value: 20, unit: 'YEAR' },
      { value: 30, unit: 'YEAR' },
    ],
    defaultPaymentTerm: { value: 20, unit: 'YEAR' },
    gracePeriodDays: 60,
    reinstatementMaxDays: 730,
    filingNumber: '保监寿险〔2024〕002号',
    filingDate: '2024-01-20T00:00:00.000Z',
    approvedBy: '李四',
    approvalDate: '2024-02-10T00:00:00.000Z',
    supervisoryAuthority: '国家金融监督管理总局',
    createdBy,
    tags: ['多次给付', '中症轻症', '终身保障'],
  });

  const medical = createProduct({
    productCode: 'MED-2024-MILLION',
    productName: '百万医疗住院医疗保险',
    productCategory: 'MEDICAL',
    productType: 'MAIN',
    shortName: '百万医疗',
    description: '年度最高保额400万，1万元年度免赔额，一般医疗/重疾医疗双保障，含质子重离子',
    regulatoryProductCode: 'SBC-HL-MED-2024-003',
    ageRuleSet: 'MEDICAL',
    coverageTemplates: ['MEDICAL_HOSPITALIZATION'],
    policyTermOptions: [{ value: 1, unit: 'YEAR' }],
    defaultPolicyTerm: { value: 1, unit: 'YEAR' },
    paymentTermOptions: [
      { value: 1, unit: 'YEAR' },
      { value: 1, unit: 'MONTH' },
    ],
    defaultPaymentTerm: { value: 1, unit: 'YEAR' },
    gracePeriodDays: 30,
    reinstatementMaxDays: 0,
    filingNumber: '保监寿险〔2024〕003号',
    filingDate: '2024-01-25T00:00:00.000Z',
    approvedBy: '王五',
    approvalDate: '2024-02-15T00:00:00.000Z',
    supervisoryAuthority: '国家金融监督管理总局',
    createdBy,
    tags: ['百万保额', '住院报销', '保证续保'],
  });

  const accident = createProduct({
    productCode: 'ACC-2024-COMP',
    productName: '综合意外伤害保险',
    productCategory: 'ACCIDENT',
    productType: 'MAIN',
    shortName: '综合意外',
    description: '意外身故/伤残/医疗全覆盖，交通意外额外给付，含意外住院津贴',
    regulatoryProductCode: 'SBC-HL-ACC-2024-004',
    ageRuleSet: 'ACCIDENT',
    coverageTemplates: ['ACCIDENT_DEATH_DISABILITY'],
    policyTermOptions: [{ value: 1, unit: 'YEAR' }],
    defaultPolicyTerm: { value: 1, unit: 'YEAR' },
    paymentTermOptions: [{ value: 1, unit: 'YEAR' }],
    defaultPaymentTerm: { value: 1, unit: 'YEAR' },
    gracePeriodDays: 30,
    reinstatementMaxDays: 0,
    filingNumber: '保监寿险〔2024〕004号',
    filingDate: '2024-01-28T00:00:00.000Z',
    approvedBy: '赵六',
    approvalDate: '2024-02-20T00:00:00.000Z',
    supervisoryAuthority: '国家金融监督管理总局',
    createdBy,
    tags: ['综合意外', '交通额外', '住院津贴'],
  });

  const annuity = createProduct({
    productCode: 'ANNUITY-2024-RETIRE',
    productName: '乐享年年养老年金保险',
    productCategory: 'ANNUITY',
    productType: 'MAIN',
    shortName: '养老年金',
    description: '60周岁起按年/月领取养老金，保证领取20年，终身领取，现金价值持续增长',
    regulatoryProductCode: 'SBC-AN-2024-005',
    ageRuleSet: 'ANNUITY',
    coverageTemplates: ['ANNUITY_BASIC', 'DEATH_BASIC'],
    policyTermOptions: [{ value: 0, unit: 'WHOLE_LIFE' }],
    defaultPolicyTerm: { value: 0, unit: 'WHOLE_LIFE' },
    paymentTermOptions: [
      { value: 1, unit: 'ONCE' },
      { value: 3, unit: 'YEAR' },
      { value: 5, unit: 'YEAR' },
      { value: 10, unit: 'YEAR' },
      { value: 20, unit: 'YEAR' },
    ],
    defaultPaymentTerm: { value: 10, unit: 'YEAR' },
    gracePeriodDays: 60,
    reinstatementMaxDays: 730,
    filingNumber: '保监寿险〔2024〕005号',
    filingDate: '2024-02-01T00:00:00.000Z',
    approvedBy: '孙七',
    approvalDate: '2024-02-25T00:00:00.000Z',
    supervisoryAuthority: '国家金融监督管理总局',
    createdBy,
    tags: ['养老规划', '终身领取', '保证给付'],
  });

  criticalIllness.eligibleRiderProductIds = [accident.id, medical.id];
  termLife.eligibleRiderProductIds = [criticalIllness.id, accident.id, medical.id];

  return { termLife, criticalIllness, medical, accident, annuity };
}
