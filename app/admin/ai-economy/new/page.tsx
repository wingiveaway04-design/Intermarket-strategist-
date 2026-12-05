import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAiEconomyBrief } from "../actions";

export default async function NewAiEconomyBriefPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") redirect("/dashboard");

  return <main className="min-h-screen bg-[#07111f] px-4 py-8 text-slate-100 sm:px-6">
    <div className="mx-auto max-w-4xl">
      <Link href="/admin/ai-economy" className="text-xs text-cyan-200 hover:text-cyan-100">← Research control room</Link>
      <p className="mt-5 text-[10px] font-bold uppercase tracking-[.2em] text-cyan-200/70">Analyst publishing desk</p>
      <h1 className="mt-2 text-3xl font-semibold">Create research brief</h1>
      <p className="mt-2 text-sm leading-6 text-slate-400">Every brief starts as a private draft. Review source links and factual claims before changing its status to Published.</p>
      <form action={createAiEconomyBrief} className="mt-7 space-y-5 rounded-2xl border border-white/[.08] bg-[#0d1b2c] p-5">
        <div><label htmlFor="title" className="mb-2 block text-xs font-medium text-slate-300">Research title</label><input id="title" name="title" required minLength={5} maxLength={180} className="w-full rounded-xl border border-white/10 bg-[#07111f] px-3 py-3 text-sm outline-none focus:border-cyan-200/50" placeholder="AI infrastructure investment and the next macro cycle"/></div>
        <div><label htmlFor="slug" className="mb-2 block text-xs font-medium text-slate-300">URL slug</label><input id="slug" name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={180} className="w-full rounded-xl border border-white/10 bg-[#07111f] px-3 py-3 text-sm outline-none focus:border-cyan-200/50" placeholder="ai-infrastructure-next-macro-cycle"/><p className="mt-1 text-[10px] text-slate-500">Lowercase letters, numbers and hyphens only.</p></div>
        <div><label htmlFor="summary" className="mb-2 block text-xs font-medium text-slate-300">Executive summary</label><textarea id="summary" name="summary" required minLength={20} maxLength={500} rows={3} className="w-full rounded-xl border border-white/10 bg-[#07111f] px-3 py-3 text-sm outline-none focus:border-cyan-200/50" placeholder="State the key thesis, the evidence and why it matters to markets."/></div>
        <div><label htmlFor="body_md" className="mb-2 block text-xs font-medium text-slate-300">Full research (Markdown supported)</label><textarea id="body_md" name="body_md" required minLength={40} maxLength={50000} rows={18} className="w-full rounded-xl border border-white/10 bg-[#07111f] px-3 py-3 font-mono text-xs leading-6 outline-none focus:border-cyan-200/50" placeholder={"## Thesis\n\n## Evidence and source links\n\n## Macro transmission\n\n## Asset implications\n\n## Risks and invalidation"} /></div>
        <label className="flex items-center gap-3 rounded-xl border border-white/[.07] bg-black/10 p-3 text-xs text-slate-300"><input type="checkbox" name="ai_generated" className="h-4 w-4 accent-cyan-300"/> AI-assisted draft (requires analyst verification)</label>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[.07] pt-4"><p className="max-w-md text-[10px] leading-5 text-slate-500">Saving creates a private draft. It will not be visible to Premium members until you review and publish it.</p><button type="submit" className="rounded-xl border border-cyan-200/25 bg-cyan-200/[.1] px-5 py-3 text-xs font-semibold text-cyan-100 hover:bg-cyan-200/[.16]">Save private draft</button></div>
      </form>
    </div>
  </main>;
}
