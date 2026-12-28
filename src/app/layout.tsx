import type { ReactNode } from "react";

export const metadata = {
  title: "Within Senses - Recovery Massage",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-Hant">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#f5efea", color: "#232323" }}>
        {children}
      </body>
    </html>
  );
}
