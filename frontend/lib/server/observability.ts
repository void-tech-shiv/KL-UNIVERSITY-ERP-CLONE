import { beginObservedRequest } from './observability_core.mjs';

export * from './observability_core.mjs';
export type {
  CircuitStateSnapshot,
  ErrorBucket,
  LatencyPercentileSummary,
} from './observability_core.mjs';

export async function withObservedRequest<T>(fn: () => Promise<T>): Promise<T> {
  const done = beginObservedRequest();
  try {
    return await fn();
  } finally {
    done();
  }
}
