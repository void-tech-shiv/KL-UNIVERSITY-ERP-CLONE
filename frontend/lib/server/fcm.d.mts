export type FcmDispatchResult = {
  configured: boolean;
  deliveryStatus: 'sent' | 'partial' | 'pending_configuration' | 'skipped_no_tokens';
  targetCount: number;
  sentCount: number;
  failedCount: number;
};

export declare function isFcmConfigured(): Promise<boolean>;
export declare function dispatchAnnouncementPushIfConfigured(input: {
  notificationId: string;
  title: string;
  message: string;
  category: string;
  targetPlatform: 'web' | 'android' | 'all';
  dryRun?: boolean;
}): Promise<FcmDispatchResult>;
