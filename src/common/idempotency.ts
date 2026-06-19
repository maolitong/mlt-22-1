import type { IdempotentRequest, ID, DateTime } from './types';
import { generateId, now } from './utils';

const idempotencyStore: Map<ID, IdempotentRequest & { result?: any }> = new Map();

export function computeRequestHash(
  resourceType: string,
  operation: string,
  payload: Record<string, any>
): string {
  const canonical = JSON.stringify({
    resourceType,
    operation,
    payload: sortObjectKeys(payload),
  });
  let hash = 0;
  for (let i = 0; i < canonical.length; i++) {
    const char = canonical.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(36).toUpperCase();
}

function sortObjectKeys(obj: any): any {
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sortObjectKeys);
  const sorted: Record<string, any> = {};
  Object.keys(obj).sort().forEach(k => {
    sorted[k] = sortObjectKeys(obj[k]);
  });
  return sorted;
}

export function acquireIdempotencyLock(
  requestId: ID,
  resourceType: string,
  operation: string,
  payload: Record<string, any>
): { acquired: boolean; existing?: IdempotentRequest & { result?: any } } {
  const hash = computeRequestHash(resourceType, operation, payload);
  const existing = idempotencyStore.get(requestId);
  if (existing) {
    if (existing.resultHash !== hash) {
      throw new Error(
        `Idempotency conflict: requestId=${requestId} payload changed. ` +
        `Original hash=${existing.resultHash}, New hash=${hash}`
      );
    }
    return { acquired: false, existing };
  }
  const record: IdempotentRequest & { result?: any } = {
    requestId,
    resourceType,
    operation,
    resultHash: hash,
  };
  idempotencyStore.set(requestId, record);
  return { acquired: true };
}

export function completeIdempotentRequest(
  requestId: ID,
  result: any,
  processedAt: DateTime = now()
): void {
  const record = idempotencyStore.get(requestId);
  if (!record) {
    throw new Error(`No idempotency record found for requestId=${requestId}`);
  }
  record.processedAt = processedAt;
  record.result = result;
}

export function getIdempotentResult<T = any>(requestId: ID): T | undefined {
  return idempotencyStore.get(requestId)?.result as T | undefined;
}

export abstract class IdempotentBatchProcessor<TInput, TResult> {
  protected readonly resourceType: string;
  protected readonly operation: string;

  constructor(resourceType: string, operation: string) {
    this.resourceType = resourceType;
    this.operation = operation;
  }

  protected generateBatchRequestId(batchDate: DateTime, batchKey: string): ID {
    const datePart = batchDate.slice(0, 10).replace(/-/g, '');
    return `BATCH-${this.resourceType}-${this.operation}-${datePart}-${batchKey}`;
  }

  public processBatch(
    batchDate: DateTime,
    batchKey: string,
    items: TInput[]
  ): {
    batchRequestId: ID;
    replayed: boolean;
    processedCount: number;
    skippedCount: number;
    results: TResult[];
  } {
    const batchRequestId = this.generateBatchRequestId(batchDate, batchKey);
    const lock = acquireIdempotencyLock(
      batchRequestId,
      this.resourceType,
      this.operation,
      { batchDate, batchKey, itemCount: items.length, items }
    );

    if (!lock.acquired && lock.existing?.result) {
      const cachedResult = lock.existing.result as ReturnType<typeof this.processBatch>;
      return {
        ...cachedResult,
        replayed: true,
      };
    }

    const results: TResult[] = [];
    let processedCount = 0;
    let skippedCount = 0;

    for (const item of items) {
      const itemRequestId = `${batchRequestId}-${this.getItemKey(item)}`;
      const itemLock = acquireIdempotencyLock(
        itemRequestId,
        this.resourceType,
        `${this.operation}:ITEM`,
        { item }
      );

      if (!itemLock.acquired && itemLock.existing?.result) {
        results.push(itemLock.existing.result as TResult);
        skippedCount++;
        continue;
      }

      const result = this.processItem(item, batchDate);
      completeIdempotentRequest(itemRequestId, result);
      results.push(result);
      processedCount++;
    }

    const batchResult = {
      batchRequestId,
      replayed: false,
      processedCount,
      skippedCount,
      results,
    };
    completeIdempotentRequest(batchRequestId, batchResult);
    return batchResult;
  }

  protected abstract getItemKey(item: TInput): string;
  protected abstract processItem(item: TInput, batchDate: DateTime): TResult;
}
