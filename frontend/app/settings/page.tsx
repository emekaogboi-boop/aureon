import AccountManagerPanel from "@/src/components/AccountManagerPanel";

export default function RiskGateControls() {
  return <div className="min-h-screen bg-[#F8FAFC] text-[#0B1F3A]">
    <div className="mx-auto max-w-5xl px-4 py-8 space-y-5">
      <h1 className="text-2xl font-bold">Risk &amp; account controls</h1>
      <AccountManagerPanel />
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold">Demo-only development</h2>
        <p className="text-sm text-slate-600 mt-2">Live and prop execution are locked. Risk configuration is read-only until the account-level execution controls are implemented and tested.</p>
      </div>
    </div>
  </div>;
}
