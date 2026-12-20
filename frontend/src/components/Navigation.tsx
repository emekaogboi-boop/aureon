"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import { Radio, ShieldCheck, BookOpen, Terminal, Sliders, Menu, X, Cpu, Bell } from "lucide-react";
import { fetchBotTelemetry } from "@/src/lib/supabase";

interface AlertItem {
  id: string;
  severity: "CRITICAL" | "INFO";
  title: string;
  detail: string;
}

export default function Navigation() {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [utcTime, setUtcTime] = useState<string>("");
  const [execMode, setExecMode] = useState<"BACKTEST" | "DEMO" | "LIVE">("DEMO");
  const [alerts, setAlerts] = useState<AlertItem[]>([]);

  useEffect(() => {
    const updateClock = () => {
      setUtcTime(new Date().toISOString().replace("T", " ").substring(0, 19) + " UTC");
    };
    updateClock();
    const clockTimer = setInterval(updateClock, 1000);

    const syncStatus = async () => {
      const nextAlerts: AlertItem[] = [];
      try {
        const res = await fetchBotTelemetry();
        setExecMode(res.status.execution_mode);
        const ageSec = res.status.last_heartbeat_utc
          ? Math.max(0, Math.floor((Date.now() - new Date(res.status.last_heartbeat_utc).getTime()) / 1000))
          : 0;
        if (res.status.gate_state === "EMERGENCY_STOP") {
          nextAlerts.push({ id: "estop", severity: "CRITICAL", title: "Emergency Stop Active", detail: "All strategies locked off" });
        } else if (!res.status.algo_enabled) {
          nextAlerts.push({ id: "disarmed", severity: "INFO", title: "Execution Gate Disarmed", detail: "New entries paused" });
        }
        if (res.source === "supabase" && ageSec > 120) {
          nextAlerts.push({ id: "stale", severity: "CRITICAL", title: "MT5 Heartbeat Stale", detail: `Last sync ${ageSec}s ago` });
        }
      } catch {
        // retain existing state
      }
      try {
        const nRes = await fetch("/api/news-state", { cache: "no-store" });
        if (nRes.ok) {
          const nData = await nRes.json();
          if (nData.entry_blocked) {
            nextAlerts.push({ id: "news", severity: "CRITICAL", title: "News Guard Lock", detail: String(nData.reason ?? "USD Red-Folder Window") });
          }
        }
      } catch {
        // ignore
      }
      setAlerts(nextAlerts);
    };

    syncStatus();
    const syncTimer = setInterval(syncStatus, 15000);

    return () => {
      clearInterval(clockTimer);
      clearInterval(syncTimer);
    };
  }, []);

  const navItems = [
    { name: "Live Radar", short: "Radar", href: "/bot", icon: Radio },
    { name: "Command Center", short: "Command", href: "/dashboard", icon: ShieldCheck },
    { name: "Journal", short: "Journal", href: "/journal", icon: BookOpen },
    { name: "Backtest Lab", short: "Backtest", href: "/backtest", icon: Terminal },
    { name: "Risk & Gate Controls", short: "Controls", href: "/settings", icon: Sliders },
  ];
  const mobileBottomItems = navItems.filter((i) => i.href !== "/backtest");

  const isLive = execMode === "LIVE";
  const badgeLabel = isLive ? "LIVE ACCOUNT" : execMode === "DEMO" ? "DEMO ACCOUNT" : "BACKTEST";
  const badgeStyle = isLive
    ? "bg-[#DC2626]/20 border-[#DC2626]/50 text-red-300"
    : "bg-[#1D4ED8]/20 border-blue-400/40 text-blue-200";
  const dotStyle = isLive ? "bg-[#DC2626]" : "bg-[#1D4ED8]";
  const critCount = alerts.filter((a) => a.severity === "CRITICAL").length;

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

          <div className="flex items-center space-x-2.5">
            <div className="hidden lg:block text-xs font-mono text-slate-300 bg-slate-900/60 px-3 py-1.5 rounded-md border border-slate-700/50">
              {utcTime || "UTC SYNC"}
            </div>
            <div className={`hidden sm:flex items-center space-x-1.5 px-2.5 py-1 rounded border text-xs font-mono font-semibold ${badgeStyle}`}>
              <span className={`w-2 h-2 rounded-full animate-pulse ${dotStyle}`}></span>
              <span>{badgeLabel}</span>
            </div>
            <div className="relative">
              <button
                type="button"
                onClick={() => setAlertsOpen((v) => !v)}
                aria-label="System notifications"
                className="relative p-2 rounded-lg bg-slate-900/60 border border-slate-700/60 text-slate-200 hover:text-white"
              >
                <Bell className="w-4 h-4" />
                {alerts.length > 0 && (
                  <span className={`absolute -top-1 -right-1 px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold text-white ${critCount > 0 ? "bg-[#DC2626]" : "bg-[#1D4ED8]"}`}>
                    {alerts.length}
                  </span>
                )}
              </button>
              {alertsOpen && (
                <div className="absolute right-0 mt-2 w-72 rounded-xl border border-slate-200 bg-white text-[#0B1F3A] shadow-lg p-3 z-50">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
                    <span className="text-xs font-bold uppercase tracking-wide">System Notifications</span>
                    <span className="text-[10px] font-mono text-[#64748B]">{alerts.length} active</span>
                  </div>
                  {alerts.length === 0 ? (
                    <p className="text-xs text-[#64748B] py-2">All systems nominal. No active warnings.</p>
                  ) : (
                    <div className="space-y-2">
                      {alerts.map((a) => (
                        <div key={a.id} className="rounded-lg bg-[#F8FAFC] border border-slate-200 p-2 text-xs">
                          <div className={`font-bold ${a.severity === "CRITICAL" ? "text-[#DC2626]" : "text-[#1D4ED8]"}`}>{a.title}</div>
                          <div className="text-[11px] text-[#64748B] font-mono mt-0.5">{a.detail}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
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
      <nav aria-label="Mobile primary navigation" className="md:hidden fixed bottom-0 inset-x-0 z-50 bg-[#0B1F3A] border-t border-blue-900/60 px-2 py-1.5 shadow-lg">
        <div className="grid grid-cols-4 gap-1">
          {mobileBottomItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href || (item.href === "/journal" && pathname === "/autopsy");
            return (
              <Link key={item.href} href={item.href} className={`flex flex-col items-center justify-center py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${isActive ? "bg-[#1D4ED8] text-white" : "text-slate-300 hover:text-white"}`}>
                <Icon className="w-4 h-4 mb-0.5" />
                <span>{item.short}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </header>
  );
}
