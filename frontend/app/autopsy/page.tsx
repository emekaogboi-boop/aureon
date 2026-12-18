"use client";

import { useState, useEffect } from "react";
import { fetchAutopsy, AutopsyItem } from "@/src/lib/api";
import { Download, Search, CheckCircle2, XCircle, AlertOctagon } from "lucide-react";

export default function AutopsyPage() {
  const [items, setItems] = useState<AutopsyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterAction, setFilterAction] = useState<string>("ALL");
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [selectedItem, setSelectedItem] = useState<AutopsyItem | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const data = await fetchAutopsy();
        setItems(data);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const filteredItems = items.filter((item) => {
    const matchesAction = filterAction === "ALL" || item.action === filterAction;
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
    const rows = filteredItems.map((i) => [i.id, i.timestamp, i.symbol, i.action, i.timeframe, `"${i.reason}"`, i.fvgSizePts, i.spreadPts]);
    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const dlAnchor = document.createElement("a");
    dlAnchor.setAttribute("href", encodeURI(csvContent));
    dlAnchor.setAttribute("download", "aureon_autopsy.csv");
    document.body.appendChild(dlAnchor);
    dlAnchor.click();
    dlAnchor.remove();
  };

import { runBacktest, fetchAutopsy, fetchConfig, updateConfig } from "@/src/lib/api";
