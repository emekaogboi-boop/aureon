"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import { Radio, ShieldCheck, Activity, Terminal, Sliders, Menu, X, Cpu } from "lucide-react";
import { fetchBotTelemetry } from "@/src/lib/supabase";

export default function Navigation() {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [utcTime, setUtcTime] = useState<string>("");
  const [execMode, setExecMode] = useState<"BACKTEST" | "DEMO" | "LIVE">("DEMO");

  useEffect(() => {
    const updateClock = () => {
      setUtcTime(new Date().toISOString().replace("T", " ").substring(0, 19) + " UTC");
    };
    updateClock();
    const clockTimer = setInterval(updateClock, 1000);

    const syncMode = () => {
      fetchBotTelemetry()
        .then((res) => setExecMode(res.status.execution_mode))
        .catch(() => {});
    };
    syncMode();
    const modeTimer = setInterval(syncMode, 15000);

    return () => {
      clearInterval(clockTimer);
      clearInterval(modeTimer);
    };
  }, []);

  const navItems = [
    { name: "Bot Telemetry", href: "/bot", icon: Radio },
    { name: "Command Center", href: "/dashboard", icon: ShieldCheck },
    { name: "Autopsy Log", href: "/autopsy", icon: Activity },
    { name: "Backtest Lab", href: "/backtest", icon: Terminal },
    { name: "Risk & Gate Controls", href: "/settings", icon: Sliders },
  ];

  const isLive = execMode === "LIVE";
  const badgeLabel = isLive ? "LIVE ACCOUNT" : execMode === "DEMO" ? "DEMO ACCOUNT" : "BACKTEST";
  const badgeStyle = isLive
    ? "bg-[#DC2626]/20 border-[#DC2626]/50 text-red-300"
    : "bg-[#1D4ED8]/20 border-blue-400/40 text-blue-200";
  const dotStyle = isLive ? "bg-[#DC2626]" : "bg-[#1D4ED8]";

  return (
    <header className="bg-[#0B1F3A] border-b border-blue-900/40 text-slate-100 sticky top-0 z-50 shadow-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          <Link href="/bot" className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-lg bg-[#1D4ED8] flex items-center justify-center shadow-inner border border-blue-400/30">
              <Cpu className="w-6 h-6 text-white" />
            </div>
            <div>
              <span className="font-bold text-lg tracking-wider text-white">AUREON</span>
              <span className="text-xs ml-2 px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-mono border border-slate-600/60">
                AUREON v2.4
              </span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center space-x-1 lg:space-x-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  className={`flex items-center space-x-2 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-[#1D4ED8] text-white shadow-sm"
                      : "text-slate-300 hover:bg-slate-800/60 hover:text-white"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.name}</span>
                </Link>
              );
            })}
          </nav>

          <div className="hidden lg:flex items-center space-x-3">
            <div className="text-xs font-mono text-slate-300 bg-slate-900/60 px-3 py-1.5 rounded-md border border-slate-700/50">
              {utcTime || "UTC SYNC"}
            </div>
            <div className={`flex items-center space-x-1.5 px-2.5 py-1 rounded border text-xs font-mono font-semibold ${badgeStyle}`}>
              <span className={`w-2 h-2 rounded-full animate-pulse ${dotStyle}`}></span>
              <span>{badgeLabel}</span>
            </div>
          </div>

          <div className="md:hidden flex items-center">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 rounded-md text-slate-300 hover:text-white hover:bg-slate-800 focus:outline-none"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="md:hidden bg-[#0B1F3A] border-b border-blue-900/60 px-4 pt-2 pb-4 space-y-2">
          <div className="flex justify-between items-center py-2 px-3 bg-slate-900/60 rounded-md text-xs font-mono text-slate-300 mb-2">
            <span>{utcTime}</span>
            <span className={isLive ? "text-red-400 font-bold" : "text-blue-300 font-semibold"}>{badgeLabel}</span>
          </div>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.name}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center space-x-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                  isActive ? "bg-[#1D4ED8] text-white" : "text-slate-300 hover:bg-slate-800 hover:text-white"
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{item.name}</span>
              </Link>
            );
          })}
        </div>
      )}
    </header>
  );
}
