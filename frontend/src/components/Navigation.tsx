"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import { Radio, ShieldCheck, Activity, Terminal, Sliders, Menu, X, Cpu } from "lucide-react";

export default function Navigation() {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [utcTime, setUtcTime] = useState<string>("");
  const [isLocalHost, setIsLocalHost] = useState<boolean>(false);

  useEffect(() => {
    setIsLocalHost(
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1"
    );
    const updateClock = () => {
      const now = new Date();
      setUtcTime(now.toISOString().replace("T", " ").substring(0, 19) + " UTC");
    };
    updateClock();
    const interval = setInterval(updateClock, 1000);
    return () => clearInterval(interval);
  }, []);

  const allNavItems = [
    { name: "Bot Telemetry", href: "/bot", icon: Radio, cloud: true },
    { name: "Command Center", href: "/", icon: ShieldCheck, cloud: false },
    { name: "Autopsy Log", href: "/autopsy", icon: Activity, cloud: false },
    { name: "Backtest Lab", href: "/backtest", icon: Terminal, cloud: false },
    { name: "Risk & Gate Controls", href: "/settings", icon: Sliders, cloud: false },
  ];

  const navItems = isLocalHost ? allNavItems : allNavItems.filter((item) => item.cloud);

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
              <span className="text-xs ml-2 px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 font-mono border border-emerald-500/30">
                PROD v2.4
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

          <div className="hidden lg:flex items-center space-x-4">
            <div className="text-xs font-mono text-slate-300 bg-slate-900/60 px-3 py-1.5 rounded-md border border-slate-700/50">
              {utcTime || "2026-12-21 15:00:00 UTC"}
            </div>
            <div className="flex items-center space-x-1.5 px-2.5 py-1 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <span>DEMO / PROP FIRM</span>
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
            <span className="text-emerald-400 font-semibold">DEMO MODE</span>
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
