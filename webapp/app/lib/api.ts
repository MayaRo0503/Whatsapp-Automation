// lib/api.ts
import {
  GetCampaignValidateResponse,
  PostBroadcastRequest,
  PostBroadcastResponse,
  PostOptInScanRequest,
  PostOptInScanResponse,
} from "./types";

/** Build Basic Auth header from public env (injected at build-time) */
function buildBasicAuth(): string | null {
  const u = process.env.NEXT_PUBLIC_API_BASIC_USER || "";
  const p = process.env.NEXT_PUBLIC_API_BASIC_PASS || "";
  if (!u || !p) return null;

  // Browser
  try {
    // @ts-ignore
    if (typeof window !== "undefined" && typeof btoa === "function") {
      // @ts-ignore
      return "Basic " + btoa(`${u}:${p}`);
    }
  } catch {}

  // Node/SSR
  // @ts-ignore
  const buf = Buffer.from(`${u}:${p}`, "utf8");
  return "Basic " + buf.toString("base64");
}

const BASIC = buildBasicAuth();

/**
 * Robust response handler:
 * - קורא תחילה טקסט כדי שנוכל להציג הודעת שגיאה קריאה גם אם זה לא JSON
 * - אם הצלחה ומדיה JSON -> מחזיר אובייקט
 * - אם הצלחה אבל לא JSON -> זורק שגיאה ברורה
 */
async function handleJson<T>(res: Response): Promise<T> {
  const text = await res.text(); // קוראות פעם אחת
  const contentType = res.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");

  if (!res.ok) {
    // נסה לחלץ הודעה מובנית מתוך JSON; אחרת החזר טקסט גולמי (401/500 וכו')
    let msg: string = `${res.status} ${res.statusText}`;
    if (isJson && text) {
      try {
        const obj = JSON.parse(text);
        msg = obj?.error || obj?.message || msg;
      } catch {
        msg = text || msg;
      }
    } else if (text) {
      msg = text;
    }
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }

  if (!isJson) {
    // השרת החזיר הצלחה אבל לא JSON—זה לא צפוי במסלולי /api שלנו
    throw new Error("Server returned non-JSON response");
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("Failed to parse JSON response");
  }
}

/** Helpers to attach headers with/without body */
function withJsonAuthHeaders(extra?: Record<string, string>) {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (BASIC) h["Authorization"] = BASIC;
  if (extra) Object.assign(h, extra);
  return h;
}
function withAuthHeaders(extra?: Record<string, string>) {
  const h: Record<string, string> = {};
  if (BASIC) h["Authorization"] = BASIC;
  if (extra) Object.assign(h, extra);
  return h;
}

export async function postOptInScan(
  body: PostOptInScanRequest
): Promise<PostOptInScanResponse> {
  const res = await fetch("/api/optin/scan", {
    method: "POST",
    headers: withJsonAuthHeaders(),
    body: JSON.stringify(body ?? { dryRun: true }),
  });
  return handleJson<PostOptInScanResponse>(res);
}

export async function getCampaignValidate(
  campaignId: string
): Promise<GetCampaignValidateResponse> {
  const params = new URLSearchParams({ campaignId });
  const res = await fetch(`/api/campaign/validate?${params.toString()}`, {
    method: "GET",
    headers: withAuthHeaders(),
  });
  return handleJson<GetCampaignValidateResponse>(res);
}

export async function postBroadcast(
  body: PostBroadcastRequest
): Promise<PostBroadcastResponse> {
  const res = await fetch("/api/broadcast", {
    method: "POST",
    headers: withJsonAuthHeaders(),
    body: JSON.stringify(body),
  });
  return handleJson<PostBroadcastResponse>(res);
}
