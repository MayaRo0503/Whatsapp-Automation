// Basic fetch helpers against /api (protected by basic auth on the server)
const API_BASE = "/api";

export async function createBroadcast({ auth, payload }) {
  const res = await fetch(`${API_BASE}/broadcast`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Basic " + btoa(`${auth.user}:${auth.pass}`),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}
