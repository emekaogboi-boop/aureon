"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { LayoutDashboard, Radio, BookOpen, Activity, FlaskConical, Settings2, Lock, Wallet, LogOut } from "lucide-react";
import type { AccountProfile } from "@/src/lib/supabase";
import AureonLogo from "@/src/components/AureonLogo";
import ThemeToggle from "@/src/components/ThemeToggle";
import { ErrorBanner } from "@/src/components/ui";

const links = [
  { name: "Overview", href: "/bot", icon: LayoutDashboard },
  { name: "Strategies", href: "/dashboard", icon: Radio },
  { name: "Journal", href: "/journal", icon: BookOpen },
  { name: "Decision log", href: "/autopsy", icon: Activity },
  { name: "Backtest lab", href: "/backtest", icon: FlaskConical },
  { name: "Accounts & risk", href: "/settings", icon: Settings2 },
];
const categories: Record<AccountProfile["category"], string> = {
  PERSONAL_DEMO: "Personal demo", PERSONAL_LIVE: "Personal live · locked",
  PROP_EVALUATION: "Prop evaluation · locked", PROP_FUNDED: "Prop funded · locked",
};

export default function Navigation({ profiles, selected, onSelect, onSignOut, error, children }: {
  profiles: AccountProfile[]; selected: string; onSelect: (id: string) => void; onSignOut: () => void; error?: string; children: ReactNode;
}) {
  const pathname = usePathname();
  const title = links.find(link => link.href === pathname)?.name ?? "Workspace";
  const account = profiles.find(p => p.id === selected);
  const [clock, setClock] = useState("");
  useEffect(() => {
    const tick = () => setClock(new Date().toISOString().substring(11, 19) + " UTC");
    tick(); const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);
  function navItems() {
    return links.map(({ name, href, icon: Icon }) => <Link key={href} href={href} title={name} aria-label={name} aria-current={pathname === href ? "page" : undefined}>
      <Icon size={18} /><span className="au-nav-label">{name}</span>
    </Link>);
  }
  return <div className="au-shell">
    <aside className="au-sidebar">
      <Link className="au-brand" href="/bot" aria-label="Aureon home"><AureonLogo className="au-brand-icon" /><span className="au-wordmark">AUREON</span></Link>
      <nav className="au-nav" aria-label="Main navigation">{navItems()}</nav>
      <div className="au-sidebar-foot"><div className="au-sandbox"><Lock size={16} /><span>Demo-only development</span></div></div>
    </aside>
    <div className="au-workspace">
      <header className="au-topbar">
        <div className="au-topbar-context">
          <Link href="/bot" className="au-mobile-brand"><AureonLogo className="au-brand-icon" /><span className="au-wordmark">AUREON</span></Link>
          <span className="au-page-context">Workspace / {title}</span>
        </div>
        <div className="au-toolbar">
          <span className="au-clock au-mono">{clock}</span>
          <div className="au-account-select">
            <Wallet size={17} className="au-accent" />
            <label><small>Viewing · {account ? categories[account.category] : "Account"}</small><select aria-label="Select trading account" value={selected} onChange={e => onSelect(e.target.value)} disabled={!profiles.length}>
              {!profiles.length && <option value="">No assigned accounts</option>}
              {profiles.map(p => <option value={p.id} key={p.id}>{p.label} — {categories[p.category]} · #{p.mt5_login}</option>)}
            </select></label>
          </div>
          <ThemeToggle />
          <button className="au-btn au-icon-btn" onClick={onSignOut} title="Sign out" aria-label="Sign out"><LogOut size={17} /></button>
        </div>
      </header>
      <div className="au-mobile-menu"><nav className="au-mobile-nav" aria-label="Mobile navigation">{navItems()}</nav></div>
      <main className="au-main" key={selected}>
        <ErrorBanner message={error} />
        {account ? children : <div className="au-card">No account is assigned. Contact the administrator.</div>}
      </main>
      <footer className="au-footer"><span>Aureon · {account ? categories[account.category] : "No account selected"}</span><span>Account-scoped workspace · UTC</span></footer>
    </div>
  </div>;
}
