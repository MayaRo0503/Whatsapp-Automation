import Link from "next/link";

export default function Home() {
  return (
    <main style={{ maxWidth: 800, margin: "40px auto", padding: 16 }}>
      <h1>Welcome</h1>
      <p>עברי למסך העבודה:</p>
      <Link href="/dashboard">/dashboard</Link>
    </main>
  );
}
