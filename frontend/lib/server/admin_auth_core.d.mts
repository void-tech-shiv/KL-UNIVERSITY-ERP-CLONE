export declare function resetAdminAuthGuardsForTest(): void;
export declare function decodeBase32(secret: string): Buffer;
export declare function computeTotpCode(secretBase32: string, timestampMs?: number, stepSec?: number): string;
export declare function verifyTotpCode(adminId: string, secretBase32: string, suppliedCode: string, nowMs?: number): boolean;
export declare function hashAdminPassword(password: string, saltHex?: string): string;
export declare function verifyAdminPassword(password: string, storedHash: string): boolean;
export declare function checkAdminRateLimit(actorKey: string): Promise<boolean>;
