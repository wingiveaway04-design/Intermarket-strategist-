import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import NotificationsList from "@/components/notifications-list";

export default async function NotificationsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data } = await supabase.from("notifications").select("id,title,body,href,read_at,created_at,notification_type,priority").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100);
  return <main className="min-h-screen bg-[#07111f] px-5 py-10 text-slate-100 md:px-12"><div className="mx-auto max-w-3xl">
    <div className="flex flex-wrap items-center justify-between gap-3"><Link href="/dashboard" className="text-sm text-cyan-300">← Dashboard</Link><Link href="/settings/notifications" className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:border-cyan-200/30">Notification settings ⚙</Link></div>
    <h1 className="mt-5 text-3xl font-semibold">AIS Notification Centre</h1><p className="mt-2 text-sm text-slate-400">Important Community announcements, private messages and account updates in one place.</p>
    <div className="mt-7"><NotificationsList items={data || []}/></div>
  </div></main>;
}