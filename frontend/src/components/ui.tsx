import type { ReactNode } from "react";
import { AlertCircle, Inbox, RefreshCw } from "lucide-react";

export type Tone = "neutral" | "blue" | "good" | "bad";

export function Tag({ children, tone = "neutral", dot = false }: { children: ReactNode; tone?: Tone; dot?: boolean }) {
  return <span className={"au-tag" + (tone === "neutral" ? "" : " au-tag-" + tone)}>{dot && <span className="au-dot" />}{children}</span>;
}
export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return <header className="au-page-header"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{actions && <div className="au-actions">{actions}</div>}</header>;
}
export function Panel({ title, description, icon, actions, children, className = "" }: {
  title: string; description?: string; icon?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string;
}) {
  return <section className={"au-card " + className}><header className="au-card-head"><div><h2>{icon}{title}</h2>{description && <p>{description}</p>}</div>{actions}</header>{children}</section>;
}
export function Metric({ label, value, detail, icon, tone }: { label: string; value: ReactNode; detail?: string; icon?: ReactNode; tone?: Tone }) {
  return <div className="au-metric"><div className="au-metric-label">{label}{icon && <span className="au-metric-icon">{icon}</span>}</div>
    <div className={"au-metric-value " + (tone === "good" ? "au-positive" : tone === "bad" ? "au-negative" : "")}>{value}</div>
    {detail && <div className="au-metric-note">{detail}</div>}
  </div>;
}
export function Empty({ title, description, icon }: { title: string; description?: string; icon?: ReactNode }) {
  return <div className="au-empty">{icon ?? <Inbox />}<strong>{title}</strong>{description && <p>{description}</p>}</div>;
}
export function ErrorBanner({ message }: { message?: string | null }) {
  return message ? <div className="au-alert" role="alert"><AlertCircle size={17} /><span>{message}</span></div> : null;
}
export function RefreshButton({ action, loading = false, label = "Refresh" }: { action: () => void; loading?: boolean; label?: string }) {
  return <button type="button" className="au-btn" onClick={action} disabled={loading}><RefreshCw size={15} className={loading ? "au-spin" : ""} />{label}</button>;
}
export function number(value: unknown, digits = 2) {
  if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) return "—";
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(value));
}
export function signed(value: unknown, digits = 2) {
  if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) return "—";
  return (Number(value) > 0 ? "+" : "") + number(value, digits);
}
export function resultTone(value: unknown): Tone {
  return value == null || !Number.isFinite(Number(value)) || Number(value) === 0 ? "neutral" : Number(value) > 0 ? "good" : "bad";
}
export function resultClass(value: unknown) {
  const tone = resultTone(value);
  return tone === "good" ? "au-positive" : tone === "bad" ? "au-negative" : "";
}
export function strategyName(value: string) {
  const id = value.split("@")[0];
  return id.includes("STRAT_01") ? "Multi-timeframe FVG" : id.includes("STRAT_02") ? "Break & retest" : id.includes("STRAT_03") ? "Breaker block" : id.includes("STRAT_04") ? "Opening range breakout" : id;
}
export function formatUtc(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString().slice(0, 19).replace("T", " ") + " UTC";
}

