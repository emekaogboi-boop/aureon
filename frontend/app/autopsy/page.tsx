"use client";

import { useState, useEffect } from "react";
import { fetchAutopsy, AutopsyItem } from "@/src/lib/api";
import { Download, Search, CheckCircle2, XCircle, AlertOctagon } from "lucide-react";

export default function AutopsyPage() {
  const [items, setItems] = useState<AutopsyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filterAction, setFilterAction] = useState<string>("ALL");
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [showHeartbeats, setShowHeartbeats] = useState<boolean>(false);
  const [selectedItem, setSelectedItem] = useState<AutopsyItem | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const data = await fetchAutopsy();
        setItems(data);
      } catch (err) {
        setItems([]); setError(err instanceof Error ? err.message : "Autopsy unavailable");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const isHeartbeat = (item: AutopsyItem) =>
    item.reason.toLowerCase().includes("tick_evaluated") ||
    item.action.toUpperCase() === "SKIPPED";

  const filteredItems = items.filter((item) => {
    if (!showHeartbeats && filterAction === "ALL" && isHeartbeat(item)) return false;
    const matchesAction =
      filterAction === "ALL" ||
      item.action.toUpperCase() === filterAction ||
      (filterAction === "REJECTED" && item.action.toUpperCase() === "BLOCKED");
    const matchesSearch =
      item.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.reason.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.symbol.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesAction && matchesSearch;
  });

  const exportJson = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(filteredItems, null, 2));
    const dlAnchor = document.createElement("a");
    dlAnchor.setAttribute("href", dataStr);
    dlAnchor.setAttribute("download", "aureon_autopsy.json");
    document.body.appendChild(dlAnchor);
    dlAnchor.click();
    dlAnchor.remove();
  };

  const exportCsv = () => {
    const headers = ["ID", "Timestamp", "Symbol", "Action", "Timeframe", "Reason", "FVG Size", "Spread"];
    const rows = filteredItems.map((i) => [
      i.id,
      i.timestamp,
      i.symbol,
      i.action,
      i.timeframe,
      `"${i.reason.replace(/"/g, '""')}"`,
      i.fvgSizePts,
      i.spreadPts,
    ]);
    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const dlAnchor = document.createElement("a");
    dlAnchor.setAttribute("href", encodeURI(csvContent));
    dlAnchor.setAttribute("download", "aureon_autopsy.csv");
    document.body.appendChild(dlAnchor);
    dlAnchor.click();
    dlAnchor.remove();
  };

  const renderActionBadge = (action: string) => {
    const normalized = action.toUpperCase();
    if (normalized === "EXECUTED" || normalized === "FILLED") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#16A34A]/10 px-2.5 py-1 text-xs font-semibold text-[#16A34A]">
          <CheckCircle2 className="h-3.5 w-3.5" />
          {action}
        </span>
      );
    }
    if (normalized === "REJECTED" || normalized === "BLOCKED") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DC2626]/10 px-2.5 py-1 text-xs font-semibold text-[#DC2626]">
          <XCircle className="h-3.5 w-3.5" />
          {action}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1D4ED8]/10 px-2.5 py-1 text-xs font-semibold text-[#1D4ED8]">
        <AlertOctagon className="h-3.5 w-3.5" />
        {action}
      </span>
    );
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0B1F3A]">
      {error && <p role="alert" className="text-red-700 p-3 text-sm">{error}</p>}
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Header & Export Actions */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#0B1F3A] sm:text-3xl">
              Trade Autopsy &amp; Decision Telemetry
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Deterministic audit log of multi-asset setup validations, spread gates, and execution decisions (UTC).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-[#0B1F3A] shadow-sm transition hover:bg-slate-50"
            >
              <Download className="h-4 w-4 text-[#1D4ED8]" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={exportJson}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F3A] px-3.5 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-[#1D4ED8]"
            >
              <Download className="h-4 w-4" />
              Export JSON
            </button>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="mt-6 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter by event ID, symbol, or rejection reason..."
              className="w-full rounded-lg border border-slate-300 bg-[#F8FAFC] py-2 pl-9 pr-3 text-sm text-[#0B1F3A] placeholder-slate-400 focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowHeartbeats((v) => !v)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                showHeartbeats
                  ? "border-[#0B1F3A] bg-[#0B1F3A] text-white"
                  : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {showHeartbeats ? "Hide Heartbeats" : "Show Heartbeats"}
            </button>
            {["ALL", "EXECUTED", "REJECTED", "SKIPPED"].map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setFilterAction(status)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  filterAction === status
                    ? "bg-[#1D4ED8] text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        {/* Telemetry Table */}
        <div className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          {loading ? (
            <div className="p-10 text-center text-sm text-slate-500">Loading autopsy telemetry...</div>
          ) : filteredItems.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No autopsy events match the active filter criteria.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-[#0B1F3A] text-xs font-semibold uppercase tracking-wider text-white">
                  <tr>
                    <th className="px-4 py-3.5">Event ID</th>
                    <th className="px-4 py-3.5">UTC Timestamp</th>
                    <th className="px-4 py-3.5">Symbol / TF</th>
                    <th className="px-4 py-3.5">Outcome</th>
                    <th className="px-4 py-3.5">FVG (pts)</th>
                    <th className="px-4 py-3.5">Spread (pts)</th>
                    <th className="px-4 py-3.5">Diagnostic Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {filteredItems.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => setSelectedItem(item)}
                      className="cursor-pointer transition hover:bg-slate-50"
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-medium text-[#1D4ED8]">
                        {item.id}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">
                        {item.timestamp}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-[#0B1F3A]">
                        {item.symbol} <span className="text-xs text-slate-500">({item.timeframe})</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">{renderActionBadge(item.action)}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-700">
                        {item.fvgSizePts}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-700">
                        {item.spreadPts}
                      </td>
                      <td className="max-w-md truncate px-4 py-3 text-slate-700">{item.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Event Detail Modal */}
        {selectedItem && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            onClick={() => setSelectedItem(null)}
          >
            <div
              className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="font-mono text-xs font-semibold text-[#1D4ED8]">{selectedItem.id}</span>
                  <h2 className="mt-1 text-lg font-bold text-[#0B1F3A]">
                    {selectedItem.symbol} &middot; {selectedItem.timeframe}
                  </h2>
                </div>
                {renderActionBadge(selectedItem.action)}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-[#F8FAFC] p-3 text-xs">
                <div>
                  <span className="text-slate-500">Timestamp (UTC)</span>
                  <p className="mt-0.5 font-mono font-medium text-[#0B1F3A]">{selectedItem.timestamp}</p>
                </div>
                <div>
                  <span className="text-slate-500">FVG Size</span>
                  <p className="mt-0.5 font-mono font-medium text-[#0B1F3A]">{selectedItem.fvgSizePts} pts</p>
                </div>
                <div>
                  <span className="text-slate-500">Quoted Spread</span>
                  <p className="mt-0.5 font-mono font-medium text-[#0B1F3A]">{selectedItem.spreadPts} pts</p>
                </div>
              </div>

              <div className="mt-4">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Diagnostic Notes
                </span>
                <p className="mt-1.5 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-sm text-slate-700">
                  {selectedItem.reason}
                </p>
              </div>

              <div className="mt-6 flex justify-end">
                <button
                  type="button"
                  onClick={() => setSelectedItem(null)}
                  className="rounded-lg bg-[#0B1F3A] px-4 py-2 text-sm font-medium text-white hover:bg-[#1D4ED8]"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
