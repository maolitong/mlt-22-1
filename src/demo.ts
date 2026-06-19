import {
  initializeSampleProducts,
  calculateQuote,
  getProductEligibilityCheck,
  getProductCoverages,
  type Product,
  type ProductQuoteResult,
} from './modules/product-config';

import {
  buildStandardQuestionnaire,
  submitQuestionnaire,
  buildUnderwritingRuleSet,
  extractUnderwritingInput,
  enrichUnderwritingInput,
  makeUnderwritingDecision,
  createManualWorkorder,
  claimWorkorder,
  updateWorkorderStatus,
  submitManualDecision,
  uploadImageDocument,
  type QuestionnaireTemplate,
  type QuestionAnswer,
  type UnderwritingDecision,
} from './modules/underwriting';

import type { RuleSet } from './common';

import {
  createPolicyApplication,
  issuePolicy,
  confirmFirstPremium,
  transitionPolicyStatus,
  calculateSurrenderValue,
  listBeneficiaries,
  projectCashValues,
  createLedgerEntry,
  type Policy,
  type PolicyApplication,
} from './modules/policy-ledger';

import {
  RenewalBatchProcessor,
  buildBatchSummary,
  buildRenewalScanList,
  applyRenewalResults,
} from './modules/renewal';

import {
  createEndorsement,
  buildSumInsuredChange,
  buildBeneficiaryChange,
  buildSurrenderDetails,
  assessReinstatement,
  submitEndorsement,
  approveEndorsement,
  applyEndorsementToPolicy,
  type EndorsementApplication,
} from './modules/endorsement';

import {
  reportClaim,
  updateClaimStatus,
  generateRegulatoryReport,
  runComplianceChecks,
  searchAuditTrails,
  type ClaimRegistration,
} from './modules/compliance';

import {
  generateId,
  now,
  addDays,
  addYears,
  Gender,
  type Person,
  type ID,
} from './common';

const SYS_ADMIN_ID = generateId('ADMIN');
const SYS_ADMIN_NAME = '系统管理员';
const OPERATOR_UW_ID = generateId('UW');
const OPERATOR_UW_NAME = '核保员-李明';
const OPERATOR_SVC_ID = generateId('CSR');
const OPERATOR_SVC_NAME = '客服专员-王芳';
const BRANCH_BJ = 'BR-BEIJING001';

function makePerson(name: string, idNo: string, g: Gender, birth: string): Person {
  return {
    name, idType: '居民身份证', idNumber: idNo,
    gender: g, birthDate: birth,
    phone: '138****8888', address: '北京市朝阳区建国路88号',
  };
}

function sep(title: string, emoji: string): void {
  const line = '═'.repeat(68);
  console.log('\n' + line);
  console.log(emoji + ' ' + title);
  console.log(line);
}

function kv(key: string, value: any, ind = 0): void {
  const pad = '  '.repeat(ind);
  let v: string;
  if (typeof value === 'string') v = value;
  else if (typeof value === 'number') v = value.toLocaleString();
  else if (typeof value === 'boolean') v = value ? '是' : '否';
  else if (Array.isArray(value)) v = '[共' + value.length + '项]';
  else v = JSON.stringify(value);
  console.log(pad + '· ' + key + ': ' + v);
}

function buildNumAnswer(qt: QuestionnaireTemplate, code: string, val: number): QuestionAnswer {
  const q = qt.questions.find(x => x.questionCode === code)!;
  return { questionId: q.id, questionCode: code, answerType: 'NUMBER', numberValue: val, answeredAt: now() };
}
function buildBoolAnswer(qt: QuestionnaireTemplate, code: string, val: boolean): QuestionAnswer {
  const q = qt.questions.find(x => x.questionCode === code)!;
  return { questionId: q.id, questionCode: code, answerType: 'BOOLEAN', selectedOptionCodes: [val ? 'YES' : 'NO'], booleanValue: val, answeredAt: now() };
}
function buildOptAnswer(qt: QuestionnaireTemplate, code: string, opt: string): QuestionAnswer {
  const q = qt.questions.find(x => x.questionCode === code)!;
  return { questionId: q.id, questionCode: code, answerType: 'SINGLE_CHOICE', selectedOptionCodes: [opt], answeredAt: now() };
}

function finalApprovalText(a: string): string {
  const m: Record<string, string> = {
    STANDARD: '标准体承保（无加费）',
    SUBSTANDARD_A: '次标准A（加费10-30%）',
    SUBSTANDARD_B: '次标准B（加费30-50%）',
    SUBSTANDARD_C: '次标准C（加费50-100%）',
    RATED_UP: '加费承保',
    EXCLUSION: '除外承保',
    DECLINED: '拒保',
  };
  return m[a] || a;
}

async function main(): Promise<void> {
  console.log('\n╔' + '═'.repeat(68) + '╗');
  console.log('║  人身保险核保与保单全生命周期 演示系统 v1.0                              ║');
  console.log('╚' + '═'.repeat(68) + '╝');

  // ========== 1. 产品工厂 ==========
  sep('1/13 · 产品工厂初始化', '🏭');
  const products = initializeSampleProducts(SYS_ADMIN_ID);
  kv('已初始化产品', Object.keys(products).length + '款');
  const termLife: Product = products.termLife;
  const criticalIllness: Product = products.criticalIllness;
  kv('主产品', termLife.productName);
  kv('产品代码', termLife.productCode, 1);
  kv('监管备案号', termLife.regulatoryFiling.filingNumber, 1);
  kv('绑定规则版本', termLife.ruleSetVersion, 1);
  kv('保险责任', termLife.coverageIds.length + '项', 1);
  getProductCoverages(termLife).forEach((c, i) => {
    const rate = ((c?.premiumRate ?? 0) * 1000).toFixed(1);
    console.log('    责任' + (i+1) + ': ' + (c?.coverageName || '') + '（费率 ' + rate + '‰）');
  });

  // ========== 2. 资格校验 ==========
  sep('2/13 · 投保人/被保险人资格校验', '👥');
  const applicant: Person = makePerson('张伟', '110101198503151234', Gender.MALE, '1985-03-15T00:00:00.000Z');
  const insured: Person = makePerson('张小明', '110101198503155678', Gender.MALE, '1985-03-15T00:00:00.000Z');
  kv('投保人', applicant.name + ' (' + applicant.birthDate.slice(0,10) + ')');
  kv('被保险人', insured.name + ' (同龄投保示例)');
  const elig = getProductEligibilityCheck(termLife, insured, applicant);
  kv('投保资格', elig.overallEligible ? '✅ 通过' : '❌ 不通过');

  // ========== 3. 保费试算 ==========
  sep('3/13 · 保费试算报价', '💰');
  const quoteIn = {
    productId: termLife.id, sumInsured: 1000000,
    policyTerm: termLife.defaultPolicyTerm as any,
    paymentTerm: termLife.defaultPaymentTerm as any,
    insuredAge: 39, insuredGender: 'MALE' as const,
    selectedCoverageIds: termLife.defaultCoverageIds,
  };
  const quote: ProductQuoteResult = calculateQuote(termLife, quoteIn);
  kv('保额', '1,000,000 元');
  kv('保险期间', '20年');
  kv('缴费方式', '20年缴');
  kv('年缴保费', quote.totalAnnualPremium.toLocaleString() + ' 元');
  kv('月缴保费', quote.totalModalPremium.toLocaleString() + ' 元');
  quote.premiumBreakdown.forEach((x, i) => {
    console.log('    责任' + (i+1) + ': ' + x.coverageName + ' — ¥' + x.netPremium.toLocaleString());
  });

  // ========== 4. 核保问卷 ==========
  sep('4/13 · 智能核保问卷填写', '📋');
  const questionnaire: QuestionnaireTemplate = buildStandardQuestionnaire(SYS_ADMIN_ID);
  kv('问卷版本', questionnaire.templateName + ' v' + questionnaire.templateVersion);
  kv('问题总数', questionnaire.questions.length, 1);
  const answers: QuestionAnswer[] = [
    buildNumAnswer(questionnaire, 'Q-BASIC-HEIGHT', 175),
    buildNumAnswer(questionnaire, 'Q-BASIC-WEIGHT', 78),
    buildBoolAnswer(questionnaire, 'Q-HEALTH-TUMOR', false),
    buildBoolAnswer(questionnaire, 'Q-HEALTH-CARDIOVASCULAR', false),
    buildBoolAnswer(questionnaire, 'Q-HEALTH-DIABETES', false),
    buildBoolAnswer(questionnaire, 'Q-HEALTH-LIVER', true),
    buildBoolAnswer(questionnaire, 'Q-HEALTH-KIDNEY', false),
    buildBoolAnswer(questionnaire, 'Q-HEALTH-RESPIRATORY', false),
    buildBoolAnswer(questionnaire, 'Q-HEALTH-SURGERY', false),
    buildOptAnswer(questionnaire, 'Q-HABIT-SMOKING', 'LIGHT'),
    buildOptAnswer(questionnaire, 'Q-HABIT-ALCOHOL', 'OCCASIONAL'),
    buildOptAnswer(questionnaire, 'Q-HABIT-FAMILY-HISTORY', 'NONE'),
    buildNumAnswer(questionnaire, 'Q-FIN-INCOME', 50),
    buildOptAnswer(questionnaire, 'Q-FIN-OCCUPATION', 'CLASS_2'),
    buildBoolAnswer(questionnaire, 'Q-INS-PAST-DECLINE', false),
    buildNumAnswer(questionnaire, 'Q-INS-EXISTING-AMOUNT', 50),
  ];
  console.log('  关键字段：身高175cm 体重78kg · 轻度吸烟 · 脂肪肝史 · 年收入50万');

  // ========== 5. 智能核保决策 ==========
  sep('5/13 · 可解释智能核保决策', '🧠');
  const { submission, validationErrors } = submitQuestionnaire({
    template: questionnaire, applicant, insured, answers, signedBy: applicant.name,
  });
  if (validationErrors.length) validationErrors.forEach(e => console.log('  ❌ ' + e));
  const uwRuleSet: RuleSet = buildUnderwritingRuleSet(SYS_ADMIN_ID);
  const rawIn = extractUnderwritingInput(submission, quoteIn.sumInsured);
  const uwIn = enrichUnderwritingInput(rawIn, { insuredAge: 39, insuredGender: 'MALE', productCategory: 'LIFE' });
  kv('BMI', uwIn.bmi);
  kv('保额/收入比', uwIn.incomeLeverageRatio + ' 倍', 1);
  kv('累计风险保额', uwIn.cumulativeRiskWan.toLocaleString() + ' 万', 1);
  const { decision, ruleResult, healthFactors } = makeUnderwritingDecision(
    uwRuleSet, uwIn, submission.submissionId, undefined, OPERATOR_UW_ID, OPERATOR_UW_NAME,
  );
  const decisionText = decision.decision === 'AUTO_APPROVED' ? '✅ 自动通过'
    : decision.decision === 'MANUAL_REVIEW' ? '⏳ 转人工核保' : '❌ 拒保';
  kv('核保结论', decisionText);
  kv('最终评级', finalApprovalText(decision.finalApproval), 1);
  kv('健康加费', (decision.overallLoadingPercent * 100).toFixed(0) + '%', 1);
  kv('规则集版本', ruleResult.ruleSetVersion + '（共' + ruleResult.traces.length + '条）', 1);
  kv('命中规则', ruleResult.matchedRules.length + ' 条', 1);
  console.log('  📊 命中规则明细（可解释路径）：');
  ruleResult.matchedRules.forEach((t, i) => {
    const desc = (t.actionTaken?.humanReadable || '').slice(0, 50);
    console.log('    ' + (i+1) + '. ' + t.ruleName + ' → ' + desc);
  });
  if (healthFactors.length) {
    console.log('  🩺 识别健康因子：');
    healthFactors.forEach(hf => {
      const load = (hf.loadingPercent ?? 0) * 100;
      console.log('    · ' + hf.factorName + ' (' + hf.severity + ') → 加费' + load.toFixed(0) + '%');
      console.log('      ' + hf.description);
    });
  }
  if (decision.requiredDocuments.length) {
    console.log('  📎 需补充材料：');
    decision.requiredDocuments.forEach(rd => {
      console.log('    · [' + (rd.isMandatory ? '必填' : '选填') + '] ' + rd.documentName);
    });
  }

  // ========== 6. 人工核保 ==========
  sep('6/13 · 人工核保工单与影像件', '📝');
  const workorder = createManualWorkorder({
    policyApplicationId: generateId('PA-'),
    insuredName: insured.name, productName: termLife.productName,
    sumInsured: quoteIn.sumInsured,
    reasons: ['HEALTH_RISK', 'SYSTEM_AUTO_TRIGGER'],
    requiredDocuments: decision.requiredDocuments,
    source: 'AUTO_TRIGGERED',
    createdBy: SYS_ADMIN_ID, createdByName: '智能核保引擎',
  });
  kv('工单编号', workorder.workorderNumber);
  kv('类型', workorder.workorderType, 1);
  kv('优先级', workorder.priority, 1);
  kv('SLA截止', workorder.slaDeadline.slice(0,10), 1);
  console.log('  🔍 核保员领取并处理：');
  const claimed = claimWorkorder(workorder.id, OPERATOR_UW_ID, OPERATOR_UW_NAME);
  kv('领取人', claimed.claimedByName || '', 1);
  updateWorkorderStatus(workorder.id, 'IN_PROGRESS', OPERATOR_UW_ID, OPERATOR_UW_NAME, '开始审核材料');
  console.log('  📤 上传影像件：');
  const docTypes: any = [
    ['LAB_REPORT', '肝功能检查报告'],
    ['IMAGING_REPORT', '腹部B超报告'],
    ['PHYSICAL_EXAM', '体检报告全套'],
  ];
  docTypes.forEach(([type, name]: [string, string]) => {
    const doc = uploadImageDocument({
      documentType: type as 'LAB_REPORT' | 'IMAGING_REPORT' | 'PHYSICAL_EXAM',
      title: name,
      linkedEntityType: 'MANUAL_WORKORDER', linkedEntityId: workorder.id,
      uploadedBy: OPERATOR_UW_ID, uploadedByName: OPERATOR_UW_NAME,
    });
    const conf = ((doc.ocrExtractedData?.ocrConfidence ?? 0.95) * 100).toFixed(0);
    console.log('    ✅ ' + name + '（OCR ' + conf + '%）');
    workorder.uploadedDocumentIds.push(doc.id);
  });
  console.log('  ✅ 人工核保结论：加费20%承保，肝脏疾病除外');
  submitManualDecision(workorder.id, {
    finalApproval: 'SUBSTANDARD_A', loadingPercent: 0.2,
    excludedCoverageCodes: decision.excludedCoverageCodes,
    decisionComment: '轻度脂肪肝，肝功能正常，加费20%+除外责任',
  }, OPERATOR_UW_ID, OPERATOR_UW_NAME);

  // ========== 7. 保单签发 ==========
  sep('7/13 · 保单签发与受益人指定', '📜');
  const policyApp: PolicyApplication = createPolicyApplication({
    applicant, insured, product: termLife,
    sumInsured: quoteIn.sumInsured,
    policyTerm: quoteIn.policyTerm as any, paymentTerm: quoteIn.paymentTerm as any,
    quote, selectedCoverageIds: termLife.defaultCoverageIds,
    salesChannel: 'AGENT', agentCode: 'AGENT001', branchCode: BRANCH_BJ,
    healthLoadingFactors: ['SUBSTANDARD_A'],
    createdBy: OPERATOR_SVC_ID, underwritingDecision: decision,
  });
  kv('投保单号', policyApp.applicationNumber);
  (policyApp as any).applicationStatus = 'READY_TO_ISSUE';
  const wife: Person = makePerson('李美丽', '110101198705200000', Gender.FEMALE, '1987-05-20T00:00:00.000Z');
  const son: Person = makePerson('张小宝', '110101201501010000', Gender.MALE, '2015-01-01T00:00:00.000Z');
  const policy: Policy = issuePolicy({
    application: policyApp, product: termLife,
    beneficiaries: [
      { beneficiaryType: 'PRIMARY', sharePercent: 60, orderNumber: 1, relationship: 'SPOUSE', person: wife, isTrust: false },
      { beneficiaryType: 'PRIMARY', sharePercent: 40, orderNumber: 2, relationship: 'CHILD', person: son, isTrust: false },
      { beneficiaryType: 'CONTINGENT', sharePercent: 100, orderNumber: 1, relationship: 'PARENT',
        person: makePerson('张父', '110101195501010000', Gender.MALE, '1955-01-01T00:00:00.000Z'), isTrust: false },
    ],
    autoPayEnabled: true, createdBy: OPERATOR_SVC_ID, operatorName: OPERATOR_SVC_NAME,
  });
  kv('正式保单号', policy.policyNumber);
  kv('当前状态', '待首期缴费', 1);
  kv('生效日期', policy.effectiveDate.slice(0,10), 1);
  kv('宽限期', policy.gracePeriodDays + '天', 1);
  kv('可复效期', policy.reinstatementMaxDays + '天', 1);
  kv('规则版本锁定', policy.ruleSetVersion, 1);
  console.log('  👨‍👩‍👧 受益人：' + listBeneficiaries(policy).summary);
  console.log('  💳 首期保费自动扣款...');
  confirmFirstPremium(policy, generateId('TXN'), policy.annualPremium, OPERATOR_SVC_ID, OPERATOR_SVC_NAME);
  kv('扣款金额', policy.totalPremiumsPaid.toLocaleString() + ' 元', 1);
  kv('保单状态', policy.policyStatus === 'IN_FORCE' ? '✅ 有效' : policy.policyStatus, 1);
  kv('下次缴费', policy.nextPremiumDueDate?.slice(0,10) || '-', 1);
  createLedgerEntry({
    policy, entryType: 'PREMIUM_RECEIVED',
    amount: policy.annualPremium, direction: 'DEBIT',
    referenceId: generateId('TXN'), referenceType: 'FIRST_PREMIUM',
    remarks: '首期保费收入', operatorId: SYS_ADMIN_ID,
  });

  // ========== 8. 现金价值 ==========
  sep('8/13 · 现金价值与退保试算', '💹');
  const cvProj = projectCashValues(policy, termLife, 10);
  console.log('  年度    已缴保费     现金价值     退保金额     可贷额度');
  console.log('  ──────────────────────────────────────────────────────');
  cvProj.forEach(cv => {
    const y = String(cv.policyYear).padEnd(6);
    const p = cv.premiumPaidToDate.toLocaleString().padEnd(12);
    const c = cv.cashValue.toLocaleString().padEnd(12);
    const s = cv.surrenderValue.toLocaleString().padEnd(12);
    const l = cv.loanValue.toLocaleString();
    console.log('  ' + y + p + c + s + l);
  });
  const surr = calculateSurrenderValue(policy, termLife, addYears(policy.effectiveDate, 3));
  console.log('\n  💸 第3年退保试算：');
  surr.details.forEach(d => console.log('    ' + d));

  // ========== 9. 受益人变更 ==========
  sep('9/13 · 受益人变更保全', '✍️');
  const mother: Person = makePerson('张母', '110101195601010000', Gender.FEMALE, '1956-01-01T00:00:00.000Z');
  const benChg = buildBeneficiaryChange({
    policy, createdBy: OPERATOR_SVC_ID,
    newBeneficiaries: [
      { beneficiaryType: 'PRIMARY', sharePercent: 70, orderNumber: 1, relationship: 'SPOUSE', person: wife, isTrust: false },
      { beneficiaryType: 'PRIMARY', sharePercent: 20, orderNumber: 2, relationship: 'CHILD', person: son, isTrust: false },
      { beneficiaryType: 'PRIMARY', sharePercent: 10, orderNumber: 3, relationship: 'PARENT', person: mother, isTrust: false },
      { beneficiaryType: 'CONTINGENT', sharePercent: 100, orderNumber: 1, relationship: 'PARENT',
        person: makePerson('张父', '110101195501010000', Gender.MALE, '1955-01-01T00:00:00.000Z'), isTrust: false },
    ],
  });
  const benEnd: EndorsementApplication = createEndorsement({
    policy, endorsementType: 'CHANGE_BENEFICIARY', changes: [benChg],
    applicantName: applicant.name, applicantIdNumber: applicant.idNumber,
    createdBy: OPERATOR_SVC_ID, operatorName: OPERATOR_SVC_NAME,
    remarks: '调整受益人分配比例，母亲加入第一顺位',
  });
  submitEndorsement(benEnd.id, OPERATOR_SVC_ID, OPERATOR_SVC_NAME);
  approveEndorsement(benEnd.id, 1, OPERATOR_SVC_ID, OPERATOR_SVC_NAME, '审批通过');
  applyEndorsementToPolicy(benEnd, policy, OPERATOR_SVC_ID, OPERATOR_SVC_NAME);
  kv('批单编号', benEnd.endorsementNumber);
  kv('变更后受益人', listBeneficiaries(policy).summary.split('；')[0], 1);

  // ========== 10. 保额增加 ==========
  sep('10/13 · 保额增加保全（批增）', '⬆️');
  const sumChg = buildSumInsuredChange({
    policy, newSumInsured: 1500000, product: termLife, createdBy: OPERATOR_SVC_ID,
  });
  kv('原保额', sumChg.oldValue.toLocaleString() + ' → ' + sumChg.newValue.toLocaleString() + ' 元');
  const delta = sumChg.premiumAdjustment;
  kv('保费调整', (delta >= 0 ? '+' : '') + delta.toLocaleString() + ' 元/年', 1);
  kv('需重新核保', sumChg.requiresUnderwriting ? '是' : '否', 1);
  const incrEnd: EndorsementApplication = createEndorsement({
    policy, endorsementType: 'INCREASE_SUM_INSURED', changes: [sumChg],
    applicantName: applicant.name, applicantIdNumber: applicant.idNumber,
    createdBy: OPERATOR_SVC_ID, operatorName: OPERATOR_SVC_NAME,
    remarks: '家庭责任增加，申请加保50万', processingFee: 50,
  });
  submitEndorsement(incrEnd.id, OPERATOR_SVC_ID, OPERATOR_SVC_NAME);
  kv('补收保费', incrEnd.additionalPremium.toLocaleString() + ' 元');

  // ========== 11. 续期批处理 ==========
  sep('11/13 · 续期批处理（幂等 + 宽限期 + 自动垫缴）', '🔄');
  policy.policyStatus = 'IN_FORCE';
  policy.currentPolicyYear = 2;
  policy.nextPremiumDueDate = addDays(now(), -10);
  policy.lastPremiumPaidDate = addYears(policy.effectiveDate, 1);
  const scanList = buildRenewalScanList([policy], now(), 45);
  kv('扫描待续期保单', scanList.length + ' 张');
  const batchIn = scanList.map(p => ({ policy: p as any, processingDate: now() }));
  const proc = new RenewalBatchProcessor(OPERATOR_SVC_ID, OPERATOR_SVC_NAME);
  const t0 = now();
  const batch = proc.processBatch(now(), 'DAILY-001', batchIn);
  const t1 = now();
  const summary = buildBatchSummary(batch, proc, t0, t1);
  kv('批次ID', summary.batchId.slice(0, 20) + '...');
  kv('耗时', summary.durationSeconds + ' 秒', 1);
  kv('幂等控制', '跳过' + summary.skippedCount + ' / 重放' + summary.replayedFromCache, 1);
  kv('自动扣款', summary.autoDebitSuccess + ' / ' + summary.autoDebitAttempted, 1);
  kv('进入宽限期', summary.gracePeriodEntered, 1);
  kv('自动垫缴', summary.autoPremLoanApplied, 1);
  kv('失效保单', summary.lapsed, 1);
  kv('通知发送', summary.notificationsSent, 1);
  batch.results.forEach(r => {
    const item = r.item;
    console.log('    [' + item.policyNumber.slice(-10) + '] ' + item.actionTaken + ' → ' + (item.detailMessage || '').slice(0, 40));
  });
  batch.results.forEach(r => {
    if (r.policyUpdates && Object.keys(r.policyUpdates).length) {
      applyRenewalResults(policy, r.policyUpdates, OPERATOR_SVC_ID, OPERATOR_SVC_NAME);
    }
  });

  // ========== 12. 理赔报案 ==========
  sep('12/13 · 理赔报案入口与案件号', '📞');
  const claimRes = reportClaim({
    policy, claimType: 'CRITICAL_ILLNESS',
    claimant: { ...wife, relationship: '配偶' } as any,
    reporterName: wife.name, reporterPhone: wife.phone!, reporterRelationship: 'SPOUSE',
    reportSource: 'CUSTOMER_CALL',
    incidentDateTime: addDays(now(), -7),
    incidentDescription: '体检发现甲状腺乳头状癌，已手术',
    claimedAmount: policy.sumInsured,
    diagnosisCode: 'C73', diagnosisDescription: '甲状腺乳头状癌',
    hospitalName: '北京协和医院',
    admissionDate: addDays(now(), -5), dischargeDate: addDays(now(), -1),
    reportedBy: OPERATOR_SVC_ID, reportedByName: OPERATOR_SVC_NAME,
  });
  const claim: ClaimRegistration = claimRes.claim;
  kv('理赔案件号', claimRes.caseNumber);
  kv('报案号', claim.claimNumber, 1);
  kv('事故类型', '重大疾病·甲状腺恶性肿瘤', 1);
  kv('索赔金额', claim.claimedAmount.toLocaleString() + ' 元', 1);
  kv('准备金计提', claim.reserveAmount.toLocaleString() + ' 元', 1);
  kv('承诺SLA', claim.slaDueDate.slice(0,10) + '前结案', 1);
  console.log('  📎 材料清单：');
  claim.requiredDocuments.slice(0, 6).forEach(rd => {
    console.log('    · [' + (rd.required ? '必' : '选') + '] ' + rd.documentName);
  });

  // ========== 13. 合规报送 ==========
  sep('13/13 · 合规检查与监管报送', '🔒');
  const checks = runComplianceChecks({ id: policy.id, policy, claim });
  console.log('  ✅ 自动合规检查：');
  checks.forEach(c => {
    const icon = c.passed ? '✅' : c.severity === 'WARNING' ? '⚠️' : c.severity === 'BLOCKING' ? '🚫' : 'ℹ️';
    console.log('    ' + icon + ' ' + c.checkName + '：' + (c.passed ? '通过' : c.findings.length + '项问题'));
    c.findings.forEach(f => console.log('        - ' + f.message));
  });
  const q = new Date().getMonth();
  const report = generateRegulatoryReport({
    reportType: 'CLAIM_SETTLEMENT',
    reportingPeriod: new Date().getFullYear() + '-Q' + (Math.floor(q/3)+1),
    policies: [policy], claims: [claim],
    operatorId: SYS_ADMIN_ID, operatorName: SYS_ADMIN_NAME,
  });
  console.log();
  kv('监管报告', '理赔服务质量季报');
  kv('报送期间', report.reportingPeriod, 1);
  kv('记录数', report.recordCount, 1);
  kv('校验', report.validationErrors.length ? '⚠️ ' + report.validationErrors.length + '项' : '✅ 无错误', 1);
  kv('签名哈希', report.hashDigest.slice(0, 20) + '...', 1);
  kv('Schema版本', report.schemaVersion, 1);
  const audits = searchAuditTrails({ entityId: policy.id });
  console.log('\n  📝 审计留痕（保单全链路，前8条）：');
  audits.slice(0, 8).forEach(a => {
    const t = a.operatedAt.slice(0,16).replace('T', ' ');
    const op = a.operationType.padEnd(24).slice(0, 24);
    const who = (a.operatorName || '').padEnd(10).slice(0, 10);
    const why = (a.changeReason || '').slice(0, 26);
    console.log('    [' + t + '] ' + op + ' ' + who + ' ' + why);
  });
  audits.length > 8 && console.log('    ... 共' + audits.length + '条');

  // 总结
  console.log('\n' + '═'.repeat(68));
  console.log('🏁 全流程演示完成！系统架构总结：');
  console.log('═'.repeat(68));
  const m = [
    ['1 产品工厂', '主附险/责任/免赔/等待期/年龄规则，产品×规则版本绑定'],
    ['2 核保决策', '智能问卷→可解释规则引擎→人工工单→影像件占位'],
    ['3 保单账本', '状态机/受益人/保费计划/现金价值，规则版本锁定'],
    ['4 续期批处理', '批次+单项双层幂等，宽限期/自动垫缴/通知'],
    ['5 保全批单', '批增/批减/退保/复效/受益人变更，审批链'],
    ['6 合规模块', '监管20+字段报送/合规检查/理赔报案/审计留痕'],
  ];
  m.forEach(([n, d]) => console.log('  ' + n.padEnd(14) + ' → ' + d));
  console.log('\n  🔑 三大关键特性：');
  console.log('    ① 规则版本绑定：每份保单锁定创建时产品+核保规则版本，可回溯');
  console.log('    ② 续期幂等：批次ID+单项ID双层幂等键，重复执行安全重放');
  console.log('    ③ 核保可回溯：规则命中路径→实际值→耗时→健康因子→加费比例全链路');
  console.log('    ④ 无单文件堆叠：6模块 × 28源文件，职责单一易扩展');
  console.log();
}

main().catch(err => {
  console.error('\n❌ 执行失败：', err.message);
  console.error(err.stack);
  process.exit(1);
});
