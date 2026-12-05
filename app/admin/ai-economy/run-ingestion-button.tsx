"use client";

import { useState } from "react";

type IngestionResult = {
  status?: string;
  results?: Array<{ job: string; status: string; received: number; written: number; errors?: string[] }>;
  failures?: string[];
  error?: string;
};

export default function RunAiEconomyIngestion() {
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState("");
  const [details, setDetails] = useState<IngestionResult | null>(null);

  async function runCollection() {
    if (running) return;
    setRunning(true);
    setMessage("");
    setDetails(null);
    try {
      const response = await fetch("/api/ai-economy/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
      });
      const payload = await response.json() as IngestionResult;
      setDetails(payload);
      if (!response.ok && response.status !== 207) {
        setMessage(payload.error || "Data collection could not be completed.");
      } else {
        setMessage(payload.status === "succeeded"
          ? "Collection completed successfully."
          : "Collection finished with warnings. Review the run details below.");
      }
    } catch {
      setMessage("The request failed. Check your connection and try again.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <button
        type="button"
        onClick={runCollection}
        disabled={running}
        className="rounded-xl border border-emerald-300/25 bg-emerald-300/[.08] px-4 py-2.5 text-xs font-semibold text-emerald-100 hover:bg-emerald-300/[.14] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {running ? "Collecting source data…" : "▶ Run data collection"}
      </button>
      {message && <p role="status" className="text-xs text-slate-300">{message}</p>}
      {details?.results?.map((item) => (
        <p key={item.job} className="text-[10px] text-slate-400">
          {item.job}: {item.status} · {item.written} written / {item.received} received
          {item.errors?.length ? ` · ${item.errors.join("; ")}` : ""}
        </p>
      ))}
      {details?.failures?.map((failure, index) => (
        <p key={index} className="text-[10px] text-rose-300">{failure}</p>
      ))}
    </div>
  );
}
