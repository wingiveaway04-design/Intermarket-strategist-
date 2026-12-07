import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import AiEconomyBrowser from "./ai-economy-browser";

export default async function AiEconomyPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: premiumAccess }] = await Promise.all([
    supabase.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    supabase.rpc("has_premium_access", { check_user_id: user.id }),
  ]);

  const isAdmin = profile?.role === "admin";
  if (!isAdmin && !premiumAccess) redirect("/pricing");

  const { data: series, error: seriesError } = await supabase
    .from("ai_economy_series")
    .select("id,series_key,label,category,unit,frequency")
    .eq("is_active", true)
    .in("category", ["ai_capex", "company_fundamentals"])
    .order("label", { ascending: true });

  const seriesIds = (series ?? []).map((item) => item.id);
  const { data: observations, error: observationsError } = seriesIds.length
    ? await supabase
        .from("ai_economy_observations")
        .select("id,series_id,period_start,period_end,value,unit,source_label,source_url,observed_at")
        .in("series_id", seriesIds)
        .order("period_start", { ascending: true })
        .limit(1500)
    : { data: [], error: null };

  const loadError = seriesError || observationsError;

  return (
    <main className="min-h-screen bg-[#07111f] px-4 py-7 text-slate-100 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-7xl">
        <Link href="/dashboard" className="text-xs font-semibold tracking-wider text-cyan-200 hover:text-cyan-100">← AIS TERMINAL</Link>
        <header className="mt-5 rounded-3xl border border-violet-300/15 bg-gradient-to-br from-[#1b2340] via-[#111e32] to-[#0d1929] p-5 sm:p-8">
          <p className="text-[10px] font-bold uppercase tracking-[.22em] text-violet-200">AIS · Premium intelligence</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">AI Economy Intelligence</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300">Track how major technology companies are investing, growing and allocating capital. Explore reported capex, revenue and research spending with source-linked observations.</p>
          <div className="mt-5 flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <span className="rounded-full border border-violet-200/20 bg-violet-200/[.07] px-3 py-1.5 text-violet-100">Company intelligence</span>
            <span className="rounded-full border border-white/10 px-3 py-1.5">Capital expenditure</span>
            <span className="rounded-full border border-white/10 px-3 py-1.5">Financial performance</span>
          </div>
        </header>
        {loadError ? (
          <div role="alert" className="mt-6 rounded-2xl border border-rose-300/20 bg-rose-300/5 p-5 text-sm text-rose-200">AI Economy observations could not be loaded. Please refresh the page or try again later.</div>
        ) : (
          <AiEconomyBrowser series={series ?? []} observations={observations ?? []} />
        )}
      </div>
    </main>
  );
}
