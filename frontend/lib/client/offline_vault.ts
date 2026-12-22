'use client';

export type VaultCredentials = {
  studentId: string;
  password: string;
  rememberDevice: boolean;
  updatedAt: number;
};

export type PersistedModuleEnvelope<T = unknown> = {
  payload: T;
  syncedAt: number;
  moduleKey: string;
  studentId: string;
};

export {
  __resetVaultHandlesForTest,
  clearEncryptedAccountData,
  countEncryptedModules,
  deleteVaultCredentials,
  getLatestModuleSyncAt,
  hasWebVaultSupport,
  listEncryptedModuleKeys,
  readEncryptedModule,
  readLastOfflineStudentId,
  readVaultCredentials,
  sanitizeCachePayloadForPersistence,
  writeEncryptedModule,
  writeLastOfflineStudentId,
  writeVaultCredentials,
} from './offline_vault_core.mjs';
