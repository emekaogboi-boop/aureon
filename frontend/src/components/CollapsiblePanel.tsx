"use client";

import { useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

// Keep this breakpoint aligned with the mobile workspace shell.
const mobileQuery = "(max-width: 680px), (max-width: 950px) and (max-height: 600px) and (pointer: coarse)";
function subscribe(callback: () => void) {
  const media = window.matchMedia(mobileQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}
const compact = () => window.matchMedia(mobileQuery).matches;
const closed = () => true;
const noSubscribe = () => () => {};

export default function CollapsiblePanel({
  title, description, icon, actions, children, className = "", desktopOpen = false,
  open, onOpenChange, nested = false,
}: {
  title: string; description?: string; icon?: ReactNode; actions?: ReactNode;
  children: ReactNode; className?: string; desktopOpen?: boolean;
  open?: boolean; onOpenChange?: (value: boolean) => void; nested?: boolean;
}) {
  const id = useId();
  const isCompact = useSyncExternalStore(desktopOpen ? subscribe : noSubscribe, desktopOpen ? compact : closed, closed);
  const [preference, setPreference] = useState<boolean | null>(null);
  const expanded = open ?? preference ?? (desktopOpen && !isCompact);
  const Heading = nested ? "h3" : "h2";

  function toggle() {
    setPreference(!expanded);
    onOpenChange?.(!expanded);
  }

  return <section className={(nested ? "au-collapse-inset" : "au-card") + " au-collapsible " + className}>
    <header className="au-collapse-head">
      <Heading>
        <button type="button" className="au-collapse-trigger" id={id+"-trigger"} aria-expanded={expanded} aria-controls={id+"-body"} onClick={toggle}>
          <span className="au-collapse-label">{icon}<span className="au-collapse-copy"><span>{title}</span>{description && <span className="au-collapse-description">{description}</span>}</span></span>
          <ChevronDown size={18} className="au-collapse-chevron" aria-hidden="true"/>
        </button>
      </Heading>
      {actions && <div className="au-collapse-actions">{actions}</div>}
    </header>
    <div className="au-collapse-body" id={id+"-body"} hidden={!expanded}>{children}</div>
  </section>;
}
