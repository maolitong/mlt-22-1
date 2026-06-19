import type {
  QuestionnaireTemplate,
  Question,
  QuestionAnswer,
  QuestionnaireSubmission,
  QuestionCondition,
} from './types';
import type { Person } from '../../common';
import { generateId, now } from '../../common';

const submissionStore: Map<string, QuestionnaireSubmission> = new Map();

export function getNextQuestions(
  template: QuestionnaireTemplate,
  answeredQuestions: Map<string, QuestionAnswer>,
  productCategory?: string
): { question: Question; shouldShow: boolean; reason?: string }[] {
  const result: { question: Question; shouldShow: boolean; reason?: string }[] = [];
  const sortedQuestions = [...template.questions].sort((a, b) => {
    if (a.sectionOrder !== b.sectionOrder) return a.sectionOrder - b.sectionOrder;
    return a.questionOrder - b.questionOrder;
  });

  for (const q of sortedQuestions) {
    if (productCategory && q.applicableProductCategories && q.applicableProductCategories.length > 0) {
      if (!q.applicableProductCategories.includes(productCategory)) {
        result.push({ question: q, shouldShow: false, reason: `不适用于产品类别: ${productCategory}` });
        continue;
      }
    }

    if (!q.conditions || q.conditions.length === 0) {
      result.push({ question: q, shouldShow: true });
      continue;
    }

    let allConditionsMet = true;
    const failedReasons: string[] = [];
    for (const cond of q.conditions) {
      const depAnswer = answeredQuestions.get(cond.dependsOnQuestionId);
      if (!depAnswer) {
        allConditionsMet = false;
        failedReasons.push(`依赖问题未回答: ${cond.dependsOnQuestionId}`);
        continue;
      }
      const conditionMet = evaluateCondition(cond, depAnswer);
      if (!conditionMet) {
        allConditionsMet = false;
        failedReasons.push(`条件不满足: ${cond.operator} ${JSON.stringify(cond.expectedOptionCodes ?? cond.expectedValue)}`);
      }
    }

    result.push({
      question: q,
      shouldShow: allConditionsMet,
      reason: allConditionsMet ? undefined : failedReasons.join('; '),
    });
  }

  return result;
}

function evaluateCondition(cond: QuestionCondition, answer: QuestionAnswer): boolean {
  switch (cond.operator) {
    case 'EQ':
      if (cond.expectedOptionCodes) {
        return answer.selectedOptionCodes?.[0] === cond.expectedOptionCodes[0];
      }
      if (cond.expectedValue !== undefined) {
        return (
          answer.textValue === cond.expectedValue ||
          answer.numberValue === cond.expectedValue ||
          answer.booleanValue === cond.expectedValue
        );
      }
      return false;
    case 'NE':
      if (cond.expectedOptionCodes) {
        return answer.selectedOptionCodes?.[0] !== cond.expectedOptionCodes[0];
      }
      if (cond.expectedValue !== undefined) {
        return (
          answer.textValue !== cond.expectedValue &&
          answer.numberValue !== cond.expectedValue &&
          answer.booleanValue !== cond.expectedValue
        );
      }
      return false;
    case 'IN':
      if (cond.expectedOptionCodes && answer.selectedOptionCodes) {
        return answer.selectedOptionCodes.some(c => cond.expectedOptionCodes!.includes(c));
      }
      return false;
    case 'NOT_IN':
      if (cond.expectedOptionCodes && answer.selectedOptionCodes) {
        return !answer.selectedOptionCodes.some(c => cond.expectedOptionCodes!.includes(c));
      }
      return false;
    case 'GTE':
      if (answer.numberValue !== undefined && cond.expectedValue !== undefined) {
        return answer.numberValue >= cond.expectedValue;
      }
      return false;
    case 'LTE':
      if (answer.numberValue !== undefined && cond.expectedValue !== undefined) {
        return answer.numberValue <= cond.expectedValue;
      }
      return false;
    default:
      return false;
  }
}

export interface SubmitQuestionnaireParams {
  template: QuestionnaireTemplate;
  applicant: Person;
  insured: Person;
  answers: QuestionAnswer[];
  signedBy: string;
}

export function submitQuestionnaire(params: SubmitQuestionnaireParams): {
  submission: QuestionnaireSubmission;
  validationErrors: string[];
} {
  const validationErrors: string[] = [];
  const answeredMap = new Map<string, QuestionAnswer>();
  const completedOrder: string[] = [];

  for (const answer of params.answers) {
    answeredMap.set(answer.questionId, answer);
    completedOrder.push(answer.questionId);
  }

  const nextQuestions = getNextQuestions(params.template, answeredMap);
  const skippedQuestionIds: string[] = [];

  for (const { question, shouldShow } of nextQuestions) {
    if (!shouldShow) {
      skippedQuestionIds.push(question.id);
      continue;
    }
    const answered = answeredMap.has(question.id);
    if (!answered && question.isRequired) {
      validationErrors.push(`必填问题未回答: [${question.sectionTitle}] ${question.questionText} (${question.questionCode})`);
      continue;
    }
    if (answered) {
      const answer = answeredMap.get(question.id)!;
      const answerErrors = validateAnswer(question, answer);
      validationErrors.push(...answerErrors.map(e => `[${question.questionCode}] ${e}`));
    }
  }

  const submission: QuestionnaireSubmission = {
    submissionId: generateId('QS-'),
    templateId: params.template.id,
    templateVersion: params.template.templateVersion,
    applicant: params.applicant,
    insured: params.insured,
    answers: params.answers,
    completedQuestionsOrder: completedOrder,
    skippedQuestionIds,
    submittedAt: now(),
    healthDeclaration: {
      declaredTrue: true,
      signedBy: params.signedBy,
      signedAt: now(),
      electronicSignature: generateId('ESIG-'),
    },
  };

  submissionStore.set(submission.submissionId, submission);
  return { submission, validationErrors };
}

function validateAnswer(question: Question, answer: QuestionAnswer): string[] {
  const errors: string[] = [];

  if (question.questionType !== answer.answerType) {
    errors.push(`答案类型不匹配，期望${question.questionType}，实际${answer.answerType}`);
  }

  if (question.questionType === 'SINGLE_CHOICE' || question.questionType === 'MULTIPLE_CHOICE') {
    const selected = answer.selectedOptionCodes ?? [];
    if (question.questionType === 'SINGLE_CHOICE' && selected.length > 1) {
      errors.push('单选问题只能选择一个选项');
    }
    const validCodes = question.options?.map(o => o.optionCode) ?? [];
    for (const code of selected) {
      if (!validCodes.includes(code)) {
        errors.push(`无效的选项代码: ${code}`);
      }
    }
  }

  if (question.questionType === 'NUMBER') {
    if (answer.numberValue === undefined || answer.numberValue === null) {
      errors.push('数值类问题必须提供数值答案');
    } else {
      if (question.minValue !== undefined && answer.numberValue < question.minValue) {
        errors.push(`数值低于最小值${question.minValue}`);
      }
      if (question.maxValue !== undefined && answer.numberValue > question.maxValue) {
        errors.push(`数值高于最大值${question.maxValue}`);
      }
    }
  }

  return errors;
}

export function getQuestionnaireSubmission(id: string): QuestionnaireSubmission | undefined {
  return submissionStore.get(id);
}
