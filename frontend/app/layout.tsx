import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import Navigation from "@/src/components/Navigation";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Aureon — Automated XAUUSD Quantitative Platform",
  description: "Deterministic quantitative trading engine for XAUUSD with institutional-grade risk management, zero look-ahead bias, and comprehensive performance analytics.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-[#F8FAFC] text-slate-900 font-sans">
        <Navigation />
        <main className="flex-1 flex flex-col">{children}</main>
        <footer className="bg-[#0B1F3A] text-slate-400 py-4 px-4 sm:px-6 text-[11px] border-t border-slate-800 mt-auto">
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-1.5 text-center sm:text-left">
            <span className="font-medium text-slate-300">Aureon Quantitative Systems</span>
            <span className="text-slate-400">Demo Sandbox &bull; Multi-Asset Execution &bull; Automated Risk &amp; News Guard</span>
          </div>
        </footer>
      </body>
    </html>
  );
}

