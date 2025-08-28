import { useState } from "react";
import { createBroadcast } from "./api";

export default function App() {
  const [auth, setAuth] = useState({ user: "", pass: "" });
  const [mode, setMode] = useState("template"); // 'template' | 'free_text'
  const [templateName, setTemplateName] = useState("promo_broadcast_he");
  const [templateLang, setTemplateLang] = useState("he");
  const [messageText, setMessageText] = useState("");
  const [within24h, setWithin24h] = useState(false);
  const [dryRun, setDryRun] = useState(true);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  async function onSend() {
    setBusy(true);
    try {
      const payload =
        mode === "template"
          ? {
              mode,
              dryRun,
              templateName,
              templateLang,
              templateParams: {},
              segment: { within24h },
            }
          : { mode, dryRun, messageText, segment: { within24h } };

      const res = await createBroadcast({ auth, payload });
      setResult(res);
    } catch (e) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      style={{ maxWidth: 720, margin: "2rem auto", fontFamily: "sans-serif" }}
    >
      <h2>Broadcast Panel</h2>

      <fieldset>
        <legend>Auth</legend>
        <input
          placeholder="user"
          value={auth.user}
          onChange={(e) => setAuth({ ...auth, user: e.target.value })}
        />
        <input
          placeholder="pass"
          type="password"
          value={auth.pass}
          onChange={(e) => setAuth({ ...auth, pass: e.target.value })}
        />
      </fieldset>

      <fieldset>
        <legend>Message</legend>
        <label>
          <select value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="template">Template</option>
            <option value="free_text">Free Text (24h)</option>
          </select>
        </label>

        {mode === "template" ? (
          <>
            <div>
              <label>
                Template name:{" "}
                <input
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                />
              </label>
            </div>
            <div>
              <label>
                Language:{" "}
                <input
                  value={templateLang}
                  onChange={(e) => setTemplateLang(e.target.value)}
                />
              </label>
            </div>
          </>
        ) : (
          <div>
            <label>
              Text:
              <br />
              <textarea
                rows={4}
                style={{ width: "100%" }}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
              />
            </label>
          </div>
        )}

        <div>
          <label>
            <input
              type="checkbox"
              checked={within24h}
              onChange={(e) => setWithin24h(e.target.checked)}
            />
            Only contacts within last 24h
          </label>
        </div>

        <div>
          <label>
            <input
              type="checkbox"
              checked={dryRun}
              onChange={(e) => setDryRun(e.target.checked)}
            />
            Dry Run (preview only)
          </label>
        </div>

        <button onClick={onSend} disabled={busy}>
          {busy ? "Working…" : "Send"}
        </button>
      </fieldset>

      {result && (
        <pre
          style={{
            background: "#111",
            color: "#0f0",
            padding: "1rem",
            marginTop: "1rem",
          }}
        >
          {JSON.stringify(result, null, 2)}
        </pre>
      )}
    </div>
  );
}
