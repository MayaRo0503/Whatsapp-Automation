export const metadata = { title: "WA Marketing Console" };

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="he" dir="rtl">
      <body
        style={{ background: "#f3f4f6", margin: 0, fontFamily: "system-ui" }}
      >
        {children}
      </body>
    </html>
  );
}
