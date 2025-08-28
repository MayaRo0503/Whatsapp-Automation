// lib/validators.ts

// Align with backend regex: /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/
export const CAMPAIGN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/;

export function validateCampaignIdLocal(id: string): string | null {
  if (!id || !id.trim()) return "campaignId is required";
  if (!CAMPAIGN_ID_RE.test(id)) {
    return "Campaign ID must be 3–64 chars, start with letter/digit, and contain letters, digits, dot, hyphen, underscore only.";
  }
  return null;
}

export function required(v?: string) {
  return (v ?? "").trim().length > 0;
}
