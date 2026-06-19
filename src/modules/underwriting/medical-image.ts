import type { MedicalImageDocument } from './types';
import { generateId, now, recordAuditTrail } from '../../common';

const documentStore: Map<string, MedicalImageDocument> = new Map();
const linkedEntityIndex: Map<string, string[]> = new Map();

const PLACEHOLDER_METADATA: Record<string, { sizeKb: number; pages: number }> = {
  ID_FRONT: { sizeKb: 320, pages: 1 },
  ID_BACK: { sizeKb: 310, pages: 1 },
  HEALTH_REPORT: { sizeKb: 1800, pages: 8 },
  PHYSICAL_EXAM: { sizeKb: 3200, pages: 15 },
  MEDICAL_RECORD: { sizeKb: 2400, pages: 12 },
  DISCHARGE_SUMMARY: { sizeKb: 650, pages: 3 },
  LAB_REPORT: { sizeKb: 900, pages: 5 },
  IMAGING_REPORT: { sizeKb: 2100, pages: 4 },
  FINANCIAL_PROOF: { sizeKb: 500, pages: 3 },
  INCOME_PROOF: { sizeKb: 280, pages: 2 },
  SIGNATURE_FORM: { sizeKb: 220, pages: 1 },
  OTHER: { sizeKb: 1000, pages: 1 },
};

export interface UploadDocumentParams {
  documentType: MedicalImageDocument['documentType'];
  title: string;
  description?: string;
  linkedEntityType: MedicalImageDocument['linkedEntityType'];
  linkedEntityId: string;
  tags?: string[];
  uploadedBy: string;
  uploadedByName: string;
  expirationDate?: string;
}

export function uploadImageDocument(
  params: UploadDocumentParams
): MedicalImageDocument {
  const meta = PLACEHOLDER_METADATA[params.documentType] ?? PLACEHOLDER_METADATA.OTHER;
  const documentNumber = generateId('DOC-');
  const doc: MedicalImageDocument = {
    id: generateId('MID-'),
    documentNumber,
    documentType: params.documentType,
    title: params.title,
    description: params.description,
    placeholderFileName: `${documentNumber}_${params.documentType}.pdf`,
    placeholderFileSize: meta.sizeKb * 1024,
    verificationStatus: params.documentType === 'ID_FRONT' || params.documentType === 'ID_BACK'
      ? 'PENDING'
      : params.documentType === 'OTHER'
        ? 'NOT_REQUIRED'
        : 'PENDING',
    tags: params.tags ?? [],
    linkedEntityType: params.linkedEntityType,
    linkedEntityId: params.linkedEntityId,
    expirationDate: params.expirationDate,
    createdAt: now(),
    updatedAt: now(),
    createdBy: params.uploadedBy,
  };

  if (params.documentType === 'ID_FRONT') {
    doc.ocrExtractedData = {
      name: '[OCR占位-姓名]',
      idNumber: '[OCR占位-身份证号]',
      gender: '[OCR占位-性别]',
      birthDate: '[OCR占位-出生日期]',
      address: '[OCR占位-住址]',
      nationality: '中国',
      ocrConfidence: 0.98,
      ocrEngineVersion: 'OCR-V3.2.1-DEMO',
    };
  } else if (params.documentType === 'LAB_REPORT') {
    doc.ocrExtractedData = {
      reportDate: now(),
      items: [
        { name: '谷丙转氨酶(ALT)', value: '35', unit: 'U/L', refRange: '0-40', normal: true },
        { name: '谷草转氨酶(AST)', value: '28', unit: 'U/L', refRange: '0-40', normal: true },
        { name: '总胆红素(TBIL)', value: '15.2', unit: 'μmol/L', refRange: '3.4-17.1', normal: true },
        { name: '空腹血糖(GLU)', value: '5.4', unit: 'mmol/L', refRange: '3.9-6.1', normal: true },
        { name: '肌酐(Cr)', value: '78', unit: 'μmol/L', refRange: '44-133', normal: true },
      ],
      abnormalCount: 0,
      ocrConfidence: 0.95,
    };
  } else if (params.documentType === 'PHYSICAL_EXAM') {
    doc.ocrExtractedData = {
      examDate: now(),
      institution: '[OCR占位-体检机构]',
      summary: '[OCR占位-体检结论] 各项检查基本正常，建议定期复查',
      abnormalItems: [],
      overallAssessment: 'NORMAL',
      ocrConfidence: 0.92,
    };
  }

  documentStore.set(doc.id, doc);
  const idxKey = `${params.linkedEntityType}:${params.linkedEntityId}`;
  if (!linkedEntityIndex.has(idxKey)) {
    linkedEntityIndex.set(idxKey, []);
  }
  linkedEntityIndex.get(idxKey)!.push(doc.id);

  recordAuditTrail(doc.id, {
    operationType: 'DOCUMENT_UPLOAD',
    operatorId: params.uploadedBy,
    operatorName: params.uploadedByName,
    afterSnapshot: JSON.parse(JSON.stringify(doc)),
    changeReason: `上传${params.title}，关联${params.linkedEntityType}`,
  });

  return doc;
}

export function verifyDocument(
  docId: string,
  status: Exclude<MedicalImageDocument['verificationStatus'], 'NOT_REQUIRED'>,
  verifierId: string,
  verifierName: string,
  notes?: string
): MedicalImageDocument {
  const doc = requireDocument(docId);
  const before = JSON.parse(JSON.stringify(doc));
  doc.verificationStatus = status;
  doc.verifiedBy = verifierId;
  doc.verifiedByName = verifierName;
  doc.verifiedAt = now();
  doc.verificationNotes = notes;
  doc.updatedAt = now();

  recordAuditTrail(doc.id, {
    operationType: `DOCUMENT_VERIFY_${status}`,
    operatorId: verifierId,
    operatorName: verifierName,
    beforeSnapshot: before,
    afterSnapshot: JSON.parse(JSON.stringify(doc)),
    changeReason: notes ?? `文档审核结果：${status}`,
  });

  return doc;
}

export function getDocumentsByEntity(
  entityType: MedicalImageDocument['linkedEntityType'],
  entityId: string
): MedicalImageDocument[] {
  const idxKey = `${entityType}:${entityId}`;
  const ids = linkedEntityIndex.get(idxKey) ?? [];
  return ids.map(id => documentStore.get(id)!).filter(Boolean);
}

export function getDocument(id: string): MedicalImageDocument | undefined {
  return documentStore.get(id);
}

function requireDocument(id: string): MedicalImageDocument {
  const doc = documentStore.get(id);
  if (!doc) throw new Error(`文档不存在: ${id}`);
  return doc;
}

export const DOCUMENT_TYPE_NAMES: Record<MedicalImageDocument['documentType'], string> = {
  ID_FRONT: '身份证正面',
  ID_BACK: '身份证反面',
  HEALTH_REPORT: '健康告知声明',
  PHYSICAL_EXAM: '体检报告',
  MEDICAL_RECORD: '门诊/住院病历',
  DISCHARGE_SUMMARY: '出院小结',
  LAB_REPORT: '检验检查报告',
  IMAGING_REPORT: '影像检查报告（CT/MRI/B超）',
  FINANCIAL_PROOF: '财务证明材料',
  INCOME_PROOF: '收入证明/工资流水',
  SIGNATURE_FORM: '客户签字确认件',
  OTHER: '其他补充材料',
};
