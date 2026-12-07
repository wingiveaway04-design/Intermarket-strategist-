import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import EarningsCalendarBrowser from "./earnings-calendar-browser";

export default async function EarningsCalendarPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: premiumAccess }] = await Promise.all([
    supabase.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    supabase.rpc("has_premium_access", { check_user_id: user.id }),
  ]);
  const isAdmin = profile?.role === "admin";
  if (!isAdmin && !premiumAccess) redirect("/pricing");

  const { data: events, error } = await supabase
    .from("earnings_events")
    .select("*")
    .order("report_at", { ascending: true })
    .limit(300);

  return (
    <main className="min-h-screen bg-[#07111f] px-4 py-7 text-slate-100 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-7xl">
        <Link href="/dashboard" className="text-xs font-semibold tracking-wider text-cyan-200 hover:text-cyan-100">← AIS TERMINAL</Link>
        <header className="mt-5 rounded-3xl border border-emerald-200/15 bg-gradient-to-br from-[#173b3b] via-[#102b35] to-[#0d1929] p-5 sm:p-8">
          <p className="text-[10px] font-bold uppercase tracking-[.22em] text-emerald-200">AIS · Company intelligence</p>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Earnings Intelligence Calendar</h1>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300">Track major AI-company reporting dates, verify published results and assess what earnings may mean for Nasdaq and the wider intermarket picture.</p>
            </div>
            {isAdmin && <Link href="/admin/earnings-calendar" className="rounded-xl border border-emerald-200/25 bg-emerald-200/10 px-4 py-3 text-xs font-bold text-emerald-100 hover:bg-emerald-200/15">Manage calendar ↗</Link>}
          </div>
          <div className="mt-5 flex flex-wrap gap-2 text-[10px] font-semibold uppercase tracking-wider">
            <span className="rounded-full border border-emerald-200/20 bg-emerald-200/[.07] px-3 py-1.5 text-emerald-100">Earnings schedule</span>
            <span className="rounded-full border border-white/10 px-3 py-1.5 text-slate-300">EPS & revenue</span>
            <span className="rounded-full border border-white/10 px-3 py-1.5 text-slate-300">Guidance & market implications</span>
          </div>
        </header>
        {error ? <div role="alert" className="mt-6 rounded-2xl border border-rose-300/20 bg-rose-300/5 p-5 text-sm text-rose-200">Earnings events could not be loaded. Please refresh the page.</div> : <EarningsCalendarBrowser events={events ?? []} />}
        <p className="mt-6 text-center text-[10px] leading-5 text-slate-600">Reporting dates and estimates are provisional until checked against company investor-relations releases and other cited sources. Results are marked verified only after source review. This is research context, not a trade signal.</p>
      </div>
    </main>
  );
}
