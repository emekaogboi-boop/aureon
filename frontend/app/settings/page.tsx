import AccountManagerPanel from "@/src/components/AccountManagerPanel";
import { PageHeader } from "@/src/components/ui";

export default function RiskGateControls() {
  return <div className="au-page"><PageHeader title="Accounts & risk" description="Account identity, terminal verification and stored risk parameters." /><AccountManagerPanel /></div>;
}
