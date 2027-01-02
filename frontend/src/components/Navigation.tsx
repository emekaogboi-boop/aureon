"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LayoutDashboard, House, Radio, BookOpen, Activity, FlaskConical, Settings2, Lock, Wallet, LogOut, EllipsisVertical, ChevronDown } from "lucide-react";
import type { AccountProfile } from "@/src/lib/supabase";
import AureonLogo from "@/src/components/AureonLogo";
import ThemeToggle from "@/src/components/ThemeToggle";
import { ErrorBanner } from "@/src/components/ui";

const links = [
  { name: "Overview", mobileName: "Home", href: "/bot", icon: LayoutDashboard, mobileIcon: House },
  { name: "Strategies", mobileName: "Strategies", href: "/dashboard", icon: Radio },
  { name: "Journal", mobileName: "Journal", href: "/journal", icon: BookOpen },
  { name: "Decision log", mobileName: "Decisions", href: "/autopsy", icon: Activity },
  { name: "Backtest lab", mobileName: "Backtest", href: "/backtest", icon: FlaskConical },
  { name: "Accounts & risk", mobileName: "Accounts", href: "/settings", icon: Settings2 },
];
const categories: Record<AccountProfile["category"], string> = {
  PERSONAL_DEMO: "Personal practice", PERSONAL_LIVE: "Personal live",
  PROP_EVALUATION: "Prop evaluation", PROP_FUNDED: "Prop funded",
};

export default function Navigation({ profiles, selected, onSelect, onSignOut, error, children }: {
  profiles: AccountProfile[]; selected: string; onSelect: (id: string) => void; onSignOut: () => void; error?: string; children: ReactNode;
}) {
  const pathname = usePathname();
  const title = links.find(link => link.href === pathname)?.name ?? "Workspace";
  const account = profiles.find(p => p.id === selected);
  const [clock, setClock] = useState("");
  const [optionsOpen, setOptionsOpen] = useState(false);
  const optionsRef = useRef<HTMLDivElement>(null);
  const optionsTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const tick = () => setClock(new Date().toISOString().substring(11, 19) + " UTC");
    tick(); const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!optionsOpen) return;
    function outside(event: Event) {
      if (event.target instanceof Node && !optionsRef.current?.contains(event.target)) setOptionsOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOptionsOpen(false);
        optionsTrigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [optionsOpen]);
  function navItems(mobile = false) {
    return links.map(({ name, mobileName, href, icon, mobileIcon }) => {
      const Icon = mobile && mobileIcon ? mobileIcon : icon;
      return <Link key={href} href={href} title={name} aria-label={mobile ? mobileName : name} aria-current={pathname === href ? "page" : undefined} onClick={() => setOptionsOpen(false)}>
        <span className={mobile ? "au-mobile-nav-icon" : "au-desktop-nav-icon"}><Icon size={mobile ? 21 : 18} aria-hidden="true" /></span>
        <span className="au-nav-label">{mobile ? mobileName : name}</span>
      </Link>;
    });
  }
  return <div className="au-shell">
    <aside className="au-sidebar">
      <Link className="au-brand" href="/bot" aria-label="Aureon home"><AureonLogo className="au-brand-icon" /><span className="au-wordmark">AUREON</span></Link>
      <nav className="au-nav" aria-label="Main navigation">{navItems()}</nav>
      <div className="au-sidebar-foot"><div className="au-sandbox"><Lock size={16} /><span>Secure workspace</span></div></div>
    </aside>
    <div className="au-workspace">
      <header className="au-topbar">
        <div className="au-topbar-context">
          <Link href="/bot" className="au-mobile-brand" aria-label="AUREON home" onClick={() => setOptionsOpen(false)}><AureonLogo className="au-brand-icon" /></Link>
          <span className="au-page-context">Workspace / {title}</span>
        </div>
        <div className="au-toolbar">
          <span className="au-clock au-mono">{clock}</span>
          <div className="au-account-select">
            <Wallet size={17} className="au-accent" />
            <label><small>Viewing · {account ? categories[account.category] : "Account"}</small><select aria-label="Select trading account" value={selected} onChange={e => { setOptionsOpen(false); onSelect(e.target.value); }} disabled={!profiles.length}>
              {!profiles.length && <option value="">No assigned accounts</option>}
              {profiles.map(p => <option value={p.id} key={p.id}>{p.label} — {categories[p.category]} · #{p.mt5_login}</option>)}
            </select><span className="au-mobile-account-label" aria-hidden="true"><span>{account?.label ?? "Select account"}</span><ChevronDown size={15}/></span></label>
          </div>
          <div ref={optionsRef} className="au-toolbar-options" data-open={optionsOpen}>
            <button ref={optionsTrigger} type="button" className="au-btn au-icon-btn au-mobile-options-trigger" aria-label="Workspace options" title="Workspace options" aria-expanded={optionsOpen} aria-controls="au-workspace-actions" onClick={() => setOptionsOpen(open => !open)}>
              <EllipsisVertical size={21} aria-hidden="true" />
            </button>
            <div className="au-toolbar-actions" id="au-workspace-actions">
              <ThemeToggle />
              <button type="button" className="au-btn au-icon-btn" onClick={() => { setOptionsOpen(false); onSignOut(); }} title="Sign out" aria-label="Sign out"><LogOut size={17} aria-hidden="true" /><span className="au-action-label">Sign out</span></button>
            </div>
          </div>
        </div>
      </header>
      <div className="au-mobile-menu"><nav className="au-mobile-nav" aria-label="Mobile navigation">{navItems(true)}</nav></div>
      <main className="au-main" key={selected}>
        <ErrorBanner message={error} />
        {account ? children : <div className="au-card">No account is assigned. Contact the administrator.</div>}
      </main>
      <footer className="au-footer"><span>Aureon · {account ? categories[account.category] : "No account selected"}</span><span>Account-scoped workspace · UTC</span></footer>
    </div>
  </div>;
}

