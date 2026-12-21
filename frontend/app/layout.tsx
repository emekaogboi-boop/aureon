import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import AuthGate from "@/src/components/AuthGate";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Aureon — Multi-Asset Execution & Telemetry",
  description: "Account-scoped trading workspace for demo execution, setup monitoring and trade analysis.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable}`}>
      <head><script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('aureon-theme');if(t==='dark'||t==='light'){document.documentElement.dataset.theme=t}}catch(e){}" }} /></head>
      <body><AuthGate>{children}</AuthGate></body>
    </html>
  );
}

