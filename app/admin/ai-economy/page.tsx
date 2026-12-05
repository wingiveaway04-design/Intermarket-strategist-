import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { setAiEconomyBriefStatus } from "./actions";

export default async function AiEconomyAdminPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") redirect("/dashboard");

  const [{ data: briefs }, { data: sources }, { data: runs }] = await Promise.all([
    supabase.from("ai_economy_briefs").select("id,title,status,ai_generated,created_at,published_at").order("created_at", { ascending: false }).limit(20),
    supabase.from("ai_economy_sources").select("id,name,category,is_active").order("name"),
    supabase.from("ai_economy_ingestion_runs").select("id,job_key,status,records_received,records_written,error_summary,started_at,finished_at").order("started_at", { ascending: false }).limit(10),
  ]);

  return <main className="min-h-screen bg-[#07111f] px-4 py-8 text-slate-100 sm:px-6 lg:px-8">
    <div className="mx-auto max-w-6xl">
      <Link href="/ai-economy" className="text-xs text-cyan-200 hover:text-cyan-100">← AI Economy Intelligence</Link>
      <p className="mt-5 text-[10px] font-bold uppercase tracking-[.2em] text-cyan-200/70">Administrator only</p>
      <h1 className="mt-2 text-3xl font-semibold">AI Economy Research Control Room</h1>
      <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-400">Manage the source registry, review AI-assisted drafts, approve analyst research and monitor ingestion. Automated content is never published without your approval.</p>

      <div className="mt-7 grid gap-3 sm:grid-cols-3">
        {[["Drafts", briefs?.filter(x => x.status === "draft").length ?? 0], ["Awaiting review", briefs?.filter(x => x.status === "review").length ?? 0], ["Active sources", sources?.filter(x => x.is_active).length ?? 0]].map(([label, value]) => <div key={label} className="rounded-2xl border border-white/[.08] bg-[#0d1b2c] p-4"><p className="text-[10px] uppercase tracking-[.15em] text-slate-500">{label}</p><p className="mt-2 text-2xl font-semibold">{value}</p></div>)}
      </div>

      <section className="mt-7 rounded-2xl border border-white/[.08] bg-[#0d1b2c] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">Research publication queue</h2><p className="mt-1 text-xs text-slate-500">Move drafts through analyst review. Publishing is a deliberate administrator action.</p></div><Link href="/admin/ai-economy/new" className="rounded-xl border border-cyan-200/25 bg-cyan-200/[.08] px-4 py-2.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-200/[.14]">＋ New research brief</Link></div>
        <div className="mt-4 divide-y divide-white/[.07]">
          {briefs?.length ? briefs.map(brief => <div key={brief.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div><p className="text-sm font-medium">{brief.title}</p><p className="mt-1 text-[10px] text-slate-500">{brief.ai_generated ? "AI-assisted draft" : "Analyst-created"} · {new Date(brief.created_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" })}</p></div>
            <div className="flex flex-wrap items-center gap-2"><span className="rounded-full border border-cyan-200/15 bg-cyan-200/[.05] px-3 py-1 text-[10px] uppercase text-cyan-100">{brief.status}</span>
              {brief.status === "draft" && <form action={setAiEconomyBriefStatus}><input type="hidden" name="id" value={brief.id}/><input type="hidden" name="status" value="review"/><button className="rounded-lg border border-white/10 px-3 py-2 text-[10px] text-slate-300 hover:bg-white/[.05]">Submit for review</button></form>}
              {brief.status === "review" && <form action={setAiEconomyBriefStatus}><input type="hidden" name="id" value={brief.id}/><input type="hidden" name="status" value="published"/><button className="rounded-lg border border-emerald-300/20 bg-emerald-300/[.08] px-3 py-2 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-300/[.14]">Approve & publish</button></form>}
              {brief.status === "published" && <form action={setAiEconomyBriefStatus}><input type="hidden" name="id" value={brief.id}/><input type="hidden" name="status" value="archived"/><button className="rounded-lg border border-white/10 px-3 py-2 text-[10px] text-slate-300 hover:bg-white/[.05]">Archive</button></form>}
              {brief.status === "archived" && <form action={setAiEconomyBriefStatus}><input type="hidden" name="id" value={brief.id}/><input type="hidden" name="status" value="draft"/><button className="rounded-lg border border-white/10 px-3 py-2 text-[10px] text-slate-300 hover:bg-white/[.05]">Restore to draft</button></form>}
            </div>
          </div>) : <p className="py-5 text-xs text-slate-500">No AI Economy briefs have been created.</p>}
        </div>
      </section>

      <section className="mt-5 grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-white/[.08] bg-[#0d1b2c] p-5">
          <h2 className="text-lg font-semibold">Registered data sources</h2>
          <div className="mt-3 space-y-2">{sources?.length ? sources.map(source => <div key={source.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/[.06] p-3"><div><p className="text-xs font-medium">{source.name}</p><p className="mt-1 text-[10px] capitalize text-slate-500">{source.category}</p></div><span className={source.is_active ? "text-[10px] text-emerald-200" : "text-[10px] text-slate-500"}>{source.is_active ? "Active" : "Disabled"}</span></div>) : <p className="py-4 text-xs text-slate-500">No source adapters registered yet.</p>}</div>
        </div>
        <div className="rounded-2xl border border-white/[.08] bg-[#0d1b2c] p-5">
          <h2 className="text-lg font-semibold">Recent ingestion runs</h2>
          <div className="mt-3 space-y-2">{runs?.length ? runs.map(run => <div key={run.id} className="rounded-xl border border-white/[.06] p-3"><div className="flex items-center justify-between gap-3"><p className="text-xs font-medium">{run.job_key}</p><span className="text-[10px] uppercase text-cyan-200">{run.status}</span></div><p className="mt-1 text-[10px] text-slate-500">{run.records_written} written / {run.records_received} received · {new Date(run.started_at).toLocaleString("en-NG", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Lagos" })}</p>{run.error_summary && <p className="mt-2 text-[10px] text-rose-300">{run.error_summary}</p>}</div>) : <p className="py-4 text-xs text-slate-500">No ingestion runs recorded. Data collection has not been enabled yet.</p>}</div>
        </div>
      </section>
    </div>
  </main>;
}
