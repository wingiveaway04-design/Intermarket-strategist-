import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import EarningsCalendarManager from "./earnings-calendar-manager";

export default async function AdminEarningsCalendarPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") redirect("/dashboard");
  const { data: events } = await supabase.from("earnings_events").select("*").order("report_at", { ascending: true }).limit(300);
  return <EarningsCalendarManager initialEvents={events ?? []} />;
}
