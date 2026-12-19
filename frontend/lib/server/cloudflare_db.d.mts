export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch<T = unknown>(statements: D1PreparedStatementLike[]): Promise<T[]>;
}

export interface R2ObjectBodyLike {
  body: ReadableStream<Uint8Array> | Uint8Array;
  httpMetadata?: { contentType?: string };
  size?: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2BucketLike {
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  delete(key: string): Promise<void>;
}

export interface CloudEnvBindings {
  DB?: D1DatabaseLike;
  ADS_R2?: R2BucketLike;
  APP_ENV?: string;
  ADMIN_ACCOUNTS_JSON?: string;
  ADMIN_SESSION_SECRET?: string;
  ERP_SESSION_SECRET?: string;
  FCM_SERVICE_ACCOUNT_JSON?: string;
}

export declare class InMemoryD1Database implements D1DatabaseLike {
  readonly tables: Map<string, Record<string, unknown>[]>;
  constructor(seedDefaultFlags?: boolean);
  prepare(query: string): D1PreparedStatementLike;
  batch<T = unknown>(statements: D1PreparedStatementLike[]): Promise<T[]>;
}

export declare class InMemoryR2Bucket implements R2BucketLike {
  readonly objects: Map<string, { bytes: Uint8Array; contentType: string }>;
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  delete(key: string): Promise<void>;
}

export declare function setCloudBindingsForTest(bindings: CloudEnvBindings | null): void;
export declare function getCloudBindings(): Promise<CloudEnvBindings>;
export declare function getCloudDb(): Promise<D1DatabaseLike | null>;
export declare function getAdsBucket(): Promise<R2BucketLike | null>;
