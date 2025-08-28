// components/DriveOptInCard.tsx
"use client";

import { useState } from "react";
import { postOptInScan } from "../lib/api";
import { PostOptInScanResponse } from "../lib/types";

/**
 * Card: Scan JONI_*.xlsx from Drive and send 'opt_in_question'
 * Uses backend: POST /api/optin/scan
 * Notes:
 *  - opt_in_question requires NO params (per your confirmation).
 *  - DRIVE_FOLDER_ID is read from backend ENV (no UI field).
 */
export default function DriveOptInCard() {
  const [dryRun, setDryRun] = useState(true);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PostOptInScanResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onRun() {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const data = await postOptInScan({ dryRun });
      setResult(data);
    } catch (e: any) {
      setError(e?.message || "Request failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={cardStyle}>
      <h2 style={titleStyle}>אופט-אין מה-Drive (JONI_*.xlsx)</h2>
      <p style={mutedStyle}>
        לחיצה תסרוק את קבצי <code>JONI_*.xlsx</code> מתוך התיקייה המוגדרת ב-ENV
        ותשלח תבנית <b>opt_in_question</b> למספרים שלא קיימים בגיליון YES.
      </p>

      <div style={rowStyle}>
        <label style={labelStyle}>
          <input
            type="checkbox"
            checked={dryRun}
            onChange={(e) => setDryRun(e.target.checked)}
            disabled={loading}
          />{" "}
          Dry-run (תיעוד בלבד, ללא שליחה)
        </label>
      </div>

      <button onClick={onRun} disabled={loading} style={buttonStyle}>
        {loading ? "מריץ…" : "סריקה + שליחה (opt_in_question)"}
      </button>

      {error && <p style={errorStyle}>שגיאה: {error}</p>}

      {result && (
        <div style={resultBoxStyle}>
          <h4>תוצאות:</h4>
          <ul>
            <li>campaign_id: {result.campaign_id}</li>
            {"total_discovered" in result && (
              <li>total_discovered: {result.total_discovered}</li>
            )}
            <li>total_targeted: {result.total_targeted}</li>
            {typeof result.total_queued === "number" && (
              <li>total_queued: {result.total_queued}</li>
            )}
            <li>dryRun: {String(result.dryRun)}</li>
          </ul>
          {/* Developer-friendly raw JSON toggle */}
          <details>
            <summary>Raw JSON</summary>
            <pre style={preStyle}>{JSON.stringify(result, null, 2)}</pre>
          </details>
        </div>
      )}
    </div>
  );
}

// --- inline styles for simplicity (you can move to CSS/Tailwind) ---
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

const rowStyle: React.CSSProperties = {
  marginBottom: 8,
};

const labelStyle: React.CSSProperties = {
  cursor: "pointer",
};

const buttonStyle: React.CSSProperties = {
  padding: "8px 14px",
  borderRadius: 10,
  border: "1px solid #111827",
  background: "#111827",
  color: "#fff",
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
