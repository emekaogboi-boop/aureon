import type { Metadata, Viewport } from "next";
import "./globals.css";
import AuthGate from "@/src/components/AuthGate";

export const metadata: Metadata = {
  title: "Aureon — Multi-Asset Execution & Telemetry",
  description: "Account-scoped trading workspace for execution, setup monitoring and trade analysis.",
};

export const viewport: Viewport = { themeColor: "#091b2c", viewportFit: "cover" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning >
      <head><script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('aureon-theme');if(t==='dark'||t==='light'){document.documentElement.dataset.theme=t}}catch(e){}" }} /></head>
      <body><AuthGate>{children}</AuthGate></body>
    </html>
  );
}


