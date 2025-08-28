// lib/types.ts

// === Shared ===
export type ApiError = { error: string; code?: string };

// === /api/optin/scan ===
export type PostOptInScanRequest = {
  dryRun?: boolean; // default true (backend)
};

export type PostOptInScanResponse = {
  campaign_id: string;
  total_discovered: number;
  total_already_yes?: number;
  total_targeted: number;
  total_queued?: number;
  preview_examples?: Array<any>;
  dryRun: boolean;
};

// === /api/campaign/validate ===
export type GetCampaignValidateResponse =
  | { ok: true; campaignId: string; exists: boolean }
  | ApiError;

// === /api/broadcast ===
export type BroadcastMode = "template" | "free_text";

export type BroadcastSegment = {
  within24h?: boolean;
};

export type PostBroadcastRequest = {
  mode: BroadcastMode;
  dryRun?: boolean;
  templateName?: string;
  templateLang?: string;
  templateParams?: Record<string, string>;
  messageText?: string;
  segment?: BroadcastSegment;
  campaignId?: string;
  rejectIfExists?: boolean;
};

export type PostBroadcastResponse =
  | {
      campaign_id: string;
      total_targeted: number;
      skipped_duplicates?: number;
      total_queued?: number;
      preview_examples?: Array<any>;
      dryRun: boolean;
    }
  | ApiError;
