"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import { Radio, ShieldCheck, BookOpen, Terminal, Sliders, Menu, X } from "lucide-react";
import { fetchBotTelemetry } from "@/src/lib/supabase";
import AureonLogo from "@/src/components/AureonLogo";

export default function Navigation() {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [utcTime, setUtcTime] = useState<string>("");
  const [execMode, setExecMode] = useState<"BACKTEST" | "DEMO" | "LIVE">("DEMO");

  useEffect(() => {
    const updateClock = () => {
      setUtcTime(new Date().toISOString().substring(11, 19) + " UTC");
    };
    updateClock();
    const clockTimer = setInterval(updateClock, 1000);

    const syncMode = () => {
      fetchBotTelemetry()
        .then((res) => setExecMode(res.status?.execution_mode ?? "DEMO"))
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
    { name: "Radar", href: "/bot", icon: Radio },
    { name: "Command", href: "/dashboard", icon: ShieldCheck },
    { name: "Journal", href: "/journal", icon: BookOpen },
    { name: "Backtest", href: "/backtest", icon: Terminal },
    { name: "Controls", href: "/settings", icon: Sliders },
  ];

  const isLive = execMode === "LIVE";
  const badgeLabel = isLive ? "LIVE" : execMode === "DEMO" ? "DEMO" : "SIM";
  const badgeStyle = isLive
    ? "bg-[#DC2626]/15 border-[#DC2626]/40 text-red-300"
    : "bg-white/5 border-white/15 text-slate-200";
  const dotStyle = isLive ? "bg-[#DC2626]" : "bg-[#16A34A]";

  return (
    <header className="bg-[#0B1F3A] border-b border-slate-800 text-slate-100 sticky top-0 z-50">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="flex items-center justify-between h-14">
          <Link href="/bot" className="flex items-center gap-2.5 shrink-0">
            <AureonLogo className="w-8 h-8 shrink-0" />
            <span className="font-bold text-base tracking-[0.18em] text-white">AUREON</span>
          </Link>

          <nav className="hidden md:flex items-center gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href || (item.href === "/journal" && pathname === "/autopsy");
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  className={`whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    isActive
                      ? "bg-[#1D4ED8] text-white"
                      : "text-slate-300 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.name}</span>
                </Link>
              );
            })}
          </nav>

          <div className="hidden sm:flex items-center gap-2.5 shrink-0">
            <span className="whitespace-nowrap text-[11px] font-mono text-slate-400">
              {utcTime || "UTC"}
            </span>
            <div className={`whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-mono font-semibold ${badgeStyle}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${dotStyle}`} />
              <span>{badgeLabel}</span>
            </div>
          </div>

          <div className="md:hidden flex items-center gap-2">
            <span className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${badgeStyle}`}>
              {badgeLabel}
            </span>
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Toggle navigation menu"
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="md:hidden bg-[#0B1F3A] border-t border-slate-800 px-4 pt-2 pb-4 space-y-1">
          <div className="flex justify-between items-center py-1.5 px-3 text-[11px] font-mono text-slate-400">
            <span>{utcTime}</span>
            <span>{isLive ? "LIVE EXECUTION" : "DEMO SANDBOX"}</span>
          </div>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href || (item.href === "/journal" && pathname === "/autopsy");
            return (
              <Link
                key={item.name}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium ${
                  isActive ? "bg-[#1D4ED8] text-white" : "text-slate-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.name}</span>
              </Link>
            );
          })}
        </div>
      )}
    </header>
  );
}
