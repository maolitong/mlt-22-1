import type { Policy, Beneficiary, BeneficiaryType, BeneficiaryRelationship, Person } from './types';
import { generateId, now, recordAuditTrail, type ID } from '../../common';

export interface AddBeneficiaryParams {
  person: Person;
  beneficiaryType: BeneficiaryType;
  sharePercent: number;
  orderNumber: number;
  relationship: BeneficiaryRelationship;
  isTrust?: boolean;
  trustName?: string;
  remarks?: string;
}

export function addBeneficiary(
  policy: Policy,
  params: AddBeneficiaryParams,
  operatorId: ID,
  operatorName: string,
  reason?: string
): { policy: Policy; beneficiary: Beneficiary } {
  validateSharePercentages([...policy.beneficiaries, params], params.beneficiaryType);

  const beneficiary: Beneficiary = {
    id: generateId('BEN-'),
    policyId: policy.id,
    beneficiaryType: params.beneficiaryType,
    sharePercent: params.sharePercent,
    orderNumber: params.orderNumber,
    relationship: params.relationship,
    person: params.person,
    isTrust: params.isTrust ?? false,
    trustName: params.trustName,
    remarks: params.remarks,
    createdAt: now(),
    updatedAt: now(),
    createdBy: operatorId,
  };

  const before = JSON.parse(JSON.stringify(policy.beneficiaries));
  policy.beneficiaries.push(beneficiary);
  policy.updatedAt = now();

  recordAuditTrail(policy.id, {
    operationType: 'BENEFICIARY_ADD',
    operatorId,
    operatorName,
    beforeSnapshot: { beneficiaries: before },
    afterSnapshot: { beneficiaries: JSON.parse(JSON.stringify(policy.beneficiaries)) },
    changeReason: reason ?? `添加受益人：${params.person.name}（${params.relationship}）${params.sharePercent}%`,
  });

  return { policy, beneficiary };
}

export function removeBeneficiary(
  policy: Policy,
  beneficiaryId: ID,
  operatorId: ID,
  operatorName: string,
  reason?: string
): Policy {
  const idx = policy.beneficiaries.findIndex(b => b.id === beneficiaryId);
  if (idx < 0) throw new Error(`受益人不存在: ${beneficiaryId}`);
  const toRemove = policy.beneficiaries[idx];
  if (toRemove.beneficiaryType === 'IRREVOCABLE') {
    throw new Error('不可撤销受益人不能移除，需经受益人本人同意');
  }

  const before = JSON.parse(JSON.stringify(policy.beneficiaries));
  policy.beneficiaries.splice(idx, 1);
  policy.updatedAt = now();

  recordAuditTrail(policy.id, {
    operationType: 'BENEFICIARY_REMOVE',
    operatorId,
    operatorName,
    beforeSnapshot: { beneficiaries: before },
    afterSnapshot: { beneficiaries: JSON.parse(JSON.stringify(policy.beneficiaries)) },
    changeReason: reason ?? `移除受益人：${toRemove.person.name}`,
  });

  return policy;
}

export function updateBeneficiary(
  policy: Policy,
  beneficiaryId: ID,
  updates: Partial<Pick<AddBeneficiaryParams, 'sharePercent' | 'orderNumber' | 'beneficiaryType' | 'remarks'>>,
  operatorId: ID,
  operatorName: string,
  reason?: string
): Policy {
  const idx = policy.beneficiaries.findIndex(b => b.id === beneficiaryId);
  if (idx < 0) throw new Error(`受益人不存在: ${beneficiaryId}`);
  const ben = policy.beneficiaries[idx];
  if (ben.beneficiaryType === 'IRREVOCABLE' && updates.beneficiaryType) {
    throw new Error('不可撤销受益人类型不可变更');
  }

  const before = JSON.parse(JSON.stringify(policy.beneficiaries));

  const tempList = policy.beneficiaries.filter((_, i) => i !== idx);
  const tempParams = { ...ben, ...updates };
  if (updates.sharePercent !== undefined || updates.beneficiaryType) {
    validateSharePercentages([...tempList, tempParams], tempParams.beneficiaryType);
  }

  Object.assign(ben, updates);
  ben.updatedAt = now();
  policy.updatedAt = now();

  recordAuditTrail(policy.id, {
    operationType: 'BENEFICIARY_UPDATE',
    operatorId,
    operatorName,
    beforeSnapshot: { beneficiaries: before },
    afterSnapshot: { beneficiaries: JSON.parse(JSON.stringify(policy.beneficiaries)) },
    changeReason: reason ?? `变更受益人：${ben.person.name}`,
  });

  return policy;
}

function validateSharePercentages(
  list: { beneficiaryType: BeneficiaryType; sharePercent: number }[],
  targetType: BeneficiaryType
): void {
  const sameType = list.filter(b => b.beneficiaryType === targetType);
  const total = sameType.reduce((s, b) => s + b.sharePercent, 0);
  if (Math.abs(total - 100) > 0.01) {
    throw new Error(
      `${targetType === 'PRIMARY' ? '第一顺位' : targetType === 'CONTINGENT' ? '第二顺位' : '不可撤销'}受益人` +
      `受益比例之和必须等于100%，当前=${total}%`
    );
  }
  if (sameType.length > 0) {
    const orders = sameType.map(b => (b as any).orderNumber).filter(n => n !== undefined);
    if (orders.length > 0 && new Set(orders).size !== orders.length) {
      throw new Error('同一顺位受益人顺序号不能重复');
    }
  }
}

export function listBeneficiaries(policy: Policy): {
  primary: Beneficiary[];
  contingent: Beneficiary[];
  irrevocable: Beneficiary[];
  summary: string;
} {
  const primary = policy.beneficiaries.filter(b => b.beneficiaryType === 'PRIMARY');
  const contingent = policy.beneficiaries.filter(b => b.beneficiaryType === 'CONTINGENT');
  const irrevocable = policy.beneficiaries.filter(b => b.beneficiaryType === 'IRREVOCABLE');
  const fmt = (list: Beneficiary[]) => list
    .sort((a, b) => a.orderNumber - b.orderNumber)
    .map(b => `${b.orderNumber}.${b.person.name}(${RELATIONSHIP_NAMES[b.relationship]})${b.sharePercent}%`)
    .join('，');
  const summary = [
    primary.length > 0 ? `第一顺位: ${fmt(primary)}` : null,
    contingent.length > 0 ? `第二顺位: ${fmt(contingent)}` : null,
    irrevocable.length > 0 ? `不可撤销: ${fmt(irrevocable)}` : null,
  ].filter(Boolean).join('；') || '未指定受益人（默认法定继承）';
  return { primary, contingent, irrevocable, summary };
}

export const RELATIONSHIP_NAMES: Record<BeneficiaryRelationship, string> = {
  SPOUSE: '配偶',
  CHILD: '子女',
  PARENT: '父母',
  SIBLING: '兄弟姐妹',
  GRANDCHILD: '孙子女/外孙子女',
  GRANDPARENT: '祖父母/外祖父母',
  OTHER_RELATIVE: '其他近亲属',
  NON_RELATIVE: '非近亲属',
  ESTATE: '被保险人遗产（法定继承）',
  TRUST: '信托受益人',
};
