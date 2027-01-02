import AccountManagerPanel from "@/src/components/AccountManagerPanel";
import { PageHeader } from "@/src/components/ui";

export default function RiskGateControls() {
  return <div className="au-page"><PageHeader title="Accounts & risk" description="Manage accounts, risk limits and strategies by market." /><AccountManagerPanel /></div>;
}

