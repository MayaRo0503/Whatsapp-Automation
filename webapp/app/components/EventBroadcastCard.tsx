"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getCampaignValidate, postBroadcast } from "../lib/api";
import { PostBroadcastResponse } from "../lib/types";
import { validateCampaignIdLocal, required } from "../lib/validators";

type FormState = {
  title: string;
  date: string;
  time: string;
  link: string;
  point1: string;
  point2: string;
  point3: string;
  campaignId: string;
  dryRun: boolean;
  within24h: boolean;
};

const INITIAL: FormState = {
  title: "",
  date: "",
  time: "",
  link: "",
  point1: "",
  point2: "",
  point3: "",
  campaignId: "", // ← התחלה ריקה (תואם SSR)
  dryRun: true,
  within24h: false,
};

export default function EventBroadcastCard() {
  // 1) אל תשתמשי ב-localStorage בתוך ה-initializer
  const [f, setF] = useState<FormState>(INITIAL);

  // 2) optional: למנוע הבדלים בזמן הידרציה
  const [hydrated, setHydrated] = useState(false);

  const [validating, setValidating] = useState(false);
  const [campaignExists, setCampaignExists] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(false);
  const [res, setRes] = useState<PostBroadcastResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 3) טוענים campaignId מה-localStorage רק אחרי mount
  useEffect(() => {
    setHydrated(true);
    try {
      const last = window.localStorage.getItem("last_campaign_id") || "";
      if (last) {
        // נקבע אחרי שהקליינט עלה – לא ישבור hydration
        setF((s) => ({ ...s, campaignId: last }));
      }
    } catch {}
  }, []);

  // 4) נשמור כל שינוי (כרגיל)
  useEffect(() => {
    if (f.campaignId.trim()) {
      try {
        window.localStorage.setItem("last_campaign_id", f.campaignId.trim());
      } catch {}
    }
  }, [f.campaignId]);

  const onChange = useCallback((k: keyof FormState, v: string | boolean) => {
    setF((s) => ({ ...s, [k]: v }));
    if (k === "campaignId") setCampaignExists(null);
  }, []);

  const missingFields = useMemo(() => {
    const m: string[] = [];
    if (!required(f.title)) m.push("title");
    if (!required(f.date)) m.push("date");
    if (!required(f.time)) m.push("time");
    if (!required(f.link)) m.push("link");
    if (!required(f.point1)) m.push("point1");
    if (!required(f.point2)) m.push("point2");
    if (!required(f.point3)) m.push("point3");
    return m;
  }, [f]);

  async function validateCampaignId() {
    setError(null);
    setRes(null);
    const msg = validateCampaignIdLocal(f.campaignId);
    if (msg) {
      setCampaignExists(null);
      setError(msg);
      return;
    }
    try {
      setValidating(true);
      const r = await getCampaignValidate(f.campaignId.trim());
      if ("ok" in r && r.ok) {
        setCampaignExists(r.exists);
      } else {
        setCampaignExists(null);
        setError((r as any)?.error || "Validation failed");
      }
    } catch (e: any) {
      setCampaignExists(null);
      setError(e?.message || "Validation failed");
    } finally {
      setValidating(false);
    }
  }

  async function onSubmit() {
    setLoading(true);
    setError(null);
    setRes(null);
    setCampaignExists(null);

    // required params check (front guard to reduce Meta #131008)
    if (missingFields.length) {
      setLoading(false);
      setError(
        `Missing required fields: ${missingFields
          .map((x) => `"${x}"`)
          .join(", ")}`
      );
      return;
    }

    // optional: campaignId syntax check (if provided)
    if (f.campaignId?.trim()) {
      const msg = validateCampaignIdLocal(f.campaignId);
      if (msg) {
        setLoading(false);
        setError(msg);
        return;
      }
    }

    try {
      const payload = {
        mode: "template" as const,
        dryRun: f.dryRun,
        templateName: "dynamic_event_template",
        templateLang: "he",
        templateParams: {
          title: f.title,
          date: f.date,
          time: f.time,
          link: f.link,
          point1: f.point1,
          point2: f.point2,
          point3: f.point3,
        },
        segment: { within24h: f.within24h },
        campaignId: f.campaignId?.trim() || undefined,
        rejectIfExists: true, // keep backend guard as per your flow
      };

      const data = await postBroadcast(payload);
      setRes(data);
    } catch (e: any) {
      setError(e?.message || "Request failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={cardStyle}>
      <h2 style={titleStyle}>שליחת dynamic_event_template</h2>
      <p style={mutedStyle}>
        הטופס שולח תבנית <b>dynamic_event_template</b> ל-YES, כולל ולידציות
        פרונט ומניעת כפילויות לפי <code>campaignId</code>.
      </p>

      <div style={gridStyle}>
        <TextField
          label="כותרת (title)"
          value={f.title}
          onChange={(v) => onChange("title", v)}
          disabled={loading}
          required
        />
        <TextField
          label="תאריך (date)"
          placeholder="לדוגמה: 25.08.25"
          value={f.date}
          onChange={(v) => onChange("date", v)}
          disabled={loading}
          required
        />
        <TextField
          label="שעה (time)"
          placeholder="לדוגמה: 20:30"
          value={f.time}
          onChange={(v) => onChange("time", v)}
          disabled={loading}
          required
        />
        <TextField
          label="קישור (link)"
          placeholder="https://example.com"
          value={f.link}
          onChange={(v) => onChange("link", v)}
          disabled={loading}
          required
        />
        <TextField
          label="נקודה 1 (point1)"
          value={f.point1}
          onChange={(v) => onChange("point1", v)}
          disabled={loading}
          required
        />
        <TextField
          label="נקודה 2 (point2)"
          value={f.point2}
          onChange={(v) => onChange("point2", v)}
          disabled={loading}
          required
        />
        <TextField
          label="נקודה 3 (point3)"
          value={f.point3}
          onChange={(v) => onChange("point3", v)}
          disabled={loading}
          required
        />
      </div>

      <div style={{ marginTop: 12 }}>
        <div style={rowStyle}>
          <label style={labelStyle}>
            <input
              type="checkbox"
              checked={f.dryRun}
              onChange={(e) => onChange("dryRun", e.target.checked)}
              disabled={loading}
            />{" "}
            Dry-run (תיעוד בלבד, ללא שליחה)
          </label>
        </div>
        <div style={rowStyle}>
          <label style={labelStyle}>
            <input
              type="checkbox"
              checked={f.within24h}
              onChange={(e) => onChange("within24h", e.target.checked)}
              disabled={loading}
            />{" "}
            within 24h (חלון 24 שעות מ־last_user_msg_at)
          </label>
        </div>
      </div>

      <div style={campaignRowStyle}>
        <TextField
          label="Campaign ID (אופציונלי)"
          placeholder="לדוגמה: cmp_my_event_2025_08_26"
          value={f.campaignId}
          onChange={(v) => onChange("campaignId", v)}
          disabled={loading}
        />
        <button
          onClick={validateCampaignId}
          disabled={loading || !f.campaignId.trim()}
          style={secondaryBtnStyle}
          title="בדיקת זמינות /api/campaign/validate"
        >
          {validating ? "בודק…" : "בדוק זמינות"}
        </button>
        {campaignExists !== null && (
          <span
            style={{
              marginInlineStart: 8,
              color: campaignExists ? "#b91c1c" : "#065f46",
            }}
          >
            {campaignExists ? "תפוס" : "זמין"}
          </span>
        )}
      </div>

      <button onClick={onSubmit} disabled={loading} style={buttonStyle}>
        {loading ? "שולח…" : "שלח תבנית אירוע"}
      </button>

      {error && <p style={errorStyle}>שגיאה: {error}</p>}

      {res && (
        <div style={resultBoxStyle}>
          <h4>תוצאות:</h4>
          {"campaign_id" in res && <div>campaign_id: {res.campaign_id}</div>}
          {"total_targeted" in res && (
            <div>total_targeted: {res.total_targeted}</div>
          )}
          {"skipped_duplicates" in res && (
            <div>skipped_duplicates: {res.skipped_duplicates}</div>
          )}
          {"total_queued" in res && <div>total_queued: {res.total_queued}</div>}
          {"dryRun" in res && <div>dryRun: {String(res.dryRun)}</div>}
          <details>
            <summary>Raw JSON</summary>
            <pre style={preStyle}>{JSON.stringify(res, null, 2)}</pre>
          </details>
        </div>
      )}
    </div>
  );
}

// ---- Small input component ----
function TextField(props: {
  label: string;
  placeholder?: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  required?: boolean;
}) {
  return (
    <label style={{ display: "block", marginBottom: 10 }}>
      <div style={{ marginBottom: 4, fontSize: 13 }}>
        {props.label}
        {props.required ? " *" : ""}
      </div>
      <input
        type="text"
        placeholder={props.placeholder}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        disabled={props.disabled}
        style={{
          width: "100%",
          padding: "8px 10px",
          borderRadius: 8,
          border: "1px solid #d1d5db",
          outline: "none",
        }}
      />
    </label>
  );
}

// --- inline styles (minimal) ---
const cardStyle: React.CSSProperties = {
  border: "1px solid #e5e7eb",
  borderRadius: 12,
  padding: 16,
  background: "#fff",
  boxShadow: "0 1px 2px rgba(0,0,0,0.04)",
};

const titleStyle: React.CSSProperties = {
  margin: "0 0 8px",
  fontSize: 18,
};

const mutedStyle: React.CSSProperties = {
  margin: "0 0 12px",
  color: "#6b7280",
};

const gridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
  gap: 12,
};

const rowStyle: React.CSSProperties = {
  marginBottom: 8,
};

const labelStyle: React.CSSProperties = {
  cursor: "pointer",
};

const campaignRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-end",
  gap: 8,
  margin: "12px 0",
};

const buttonStyle: React.CSSProperties = {
  padding: "8px 14px",
  borderRadius: 10,
  border: "1px solid #111827",
  background: "#111827",
  color: "#fff",
  cursor: "pointer",
};

const secondaryBtnStyle: React.CSSProperties = {
  padding: "8px 12px",
  borderRadius: 10,
  border: "1px solid #6b7280",
  background: "#fff",
  color: "#111827",
  cursor: "pointer",
};

const errorStyle: React.CSSProperties = {
  color: "#b91c1c",
  marginTop: 8,
  whiteSpace: "pre-wrap",
};

const resultBoxStyle: React.CSSProperties = {
  marginTop: 12,
  background: "#f9fafb",
  padding: 12,
  borderRadius: 8,
  border: "1px solid #e5e7eb",
};

const preStyle: React.CSSProperties = {
  marginTop: 8,
  background: "#111827",
  color: "#e5e7eb",
  padding: 12,
  borderRadius: 8,
  overflowX: "auto",
  fontSize: 12,
};
