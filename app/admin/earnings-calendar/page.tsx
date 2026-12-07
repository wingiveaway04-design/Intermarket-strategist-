import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import EarningsCalendarManager from "./earnings-calendar-manager";

export default async function AdminEarningsCalendarPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") redirect("/dashboard");
  const [{ data: events }, { data: runs }] = await Promise.all([
    supabase.from("earnings_events").select("*").order("report_at", { ascending: true }).limit(300),
    supabase.from("earnings_ingestion_runs").select("id,status,started_at,finished_at,companies_checked,events_discovered,actuals_updated,errors,summary").order("started_at", { ascending: false }).limit(5),
  ]);
  return <EarningsCalendarManager initialEvents={events ?? []} initialRuns={runs ?? []} />;
}
