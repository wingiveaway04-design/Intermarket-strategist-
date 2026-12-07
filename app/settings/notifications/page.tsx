import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import NotificationPreferences from "@/components/notification-preferences";

export default async function NotificationSettingsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data } = await supabase.from("notification_preferences").select("community_messages,direct_messages,admin_announcements,sound_enabled,browser_enabled,web_push_enabled").eq("user_id", user.id).maybeSingle();
  return <main className="min-h-screen bg-[#07111f] px-4 py-8 text-slate-100 md:px-10 md:py-12"><div className="mx-auto max-w-3xl">
    <Link href="/settings" className="text-sm text-cyan-300 hover:text-cyan-100">← Account settings</Link>
    <header className="mb-7 mt-5"><p className="text-[10px] font-bold uppercase tracking-[.2em] text-cyan-200">AIS · Preferences</p><h1 className="mt-2 text-3xl font-semibold">Notifications</h1><p className="mt-2 text-sm text-slate-400">Control Community, Direct Message and browser alerts.</p></header>
    <NotificationPreferences initial={data} />
    <div className="mt-5"><Link href="/notifications" className="text-sm text-cyan-300 hover:text-cyan-100">Open notification centre →</Link></div>
  </div></main>;
}
