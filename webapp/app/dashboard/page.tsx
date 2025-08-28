// app/dashboard/page.tsx

import DriveOptInCard from "../components/DriveOptInCard";
import EventBroadcastCard from "../components/EventBroadcastCard";

/**
 * Dashboard page
 * - Card 1: Drive JONI_*.xlsx -> opt_in_question
 * - Card 2: dynamic_event_template form
 */
export default function DashboardPage() {
  return (
    <main style={wrapStyle} dir="rtl">
      <h1 style={h1Style}>WhatsApp Marketing Console</h1>

      <section style={gridStyle}>
        <DriveOptInCard />
        <EventBroadcastCard />
      </section>
    </main>
  );
}

const wrapStyle: React.CSSProperties = {
  maxWidth: 1100,
  margin: "32px auto",
  padding: "0 16px",
};

const h1Style: React.CSSProperties = {
  margin: "0 0 16px",
  fontSize: 24,
};

const gridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "1fr",
  gap: 16,
};
