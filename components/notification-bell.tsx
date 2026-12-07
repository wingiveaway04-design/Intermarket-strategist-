"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type NewNotification = { id: string; title: string; body: string; href: string; read_at: string | null };

function playAlert() {
  try {
    const AudioCtor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    const context = new AudioCtor();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine"; oscillator.frequency.value = 740;
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.08, context.currentTime + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.2);
    oscillator.connect(gain); gain.connect(context.destination);
    oscillator.start(); oscillator.stop(context.currentTime + 0.21);
    oscillator.onended = () => { void context.close(); };
  } catch { /* Browser autoplay policy may block notification sounds. */ }
}

export default function NotificationBell({ compact = false }: { compact?: boolean }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const supabase = createClient();
    let alive = true;
    let preferences = { sound_enabled: true, browser_enabled: false };
    async function load() {
      const [{ count: unread }, { data: prefs }] = await Promise.all([
        supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
        supabase.from("notification_preferences").select("sound_enabled,browser_enabled").maybeSingle(),
      ]);
      if (alive) {
        setCount(unread || 0);
        if (prefs) preferences = { sound_enabled: prefs.sound_enabled, browser_enabled: prefs.browser_enabled };
      }
    }
    void load();
    const channel = supabase.channel("notification-bell")
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications" }, (payload) => {
        if (payload.eventType === "INSERT") {
          const item = payload.new as NewNotification;
          if (item.read_at) return;
          if (preferences.sound_enabled) playAlert();
          if (preferences.browser_enabled && "Notification" in window && Notification.permission === "granted") {
            const notice = new Notification(item.title || "AIS update", { body: item.body || "You have a new notification.", tag: item.id });
            notice.onclick = () => { window.focus(); window.location.assign(item.href || "/notifications"); notice.close(); };
          }
        }
        void load();
      }).subscribe();
    return () => { alive = false; void supabase.removeChannel(channel); };
  }, []);
  return <Link href="/notifications" aria-label={count ? count + " unread notifications" : "Notifications"} className="relative inline-flex min-h-10 items-center rounded-lg border border-white/15 px-3 py-2 text-sm hover:bg-white/5">
    <span aria-hidden="true">🔔</span>
    {count > 0 && <span className="absolute -right-2 -top-2 grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">{count > 99 ? "99+" : count}</span>}
    {!compact && <span className="ml-2">Notifications</span>}
  </Link>;
}
