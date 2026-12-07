"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

function decodeBase64Url(value: string) {
  const padded = value + "=".repeat((4 - value.length % 4) % 4);
  const base64 = padded.replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

export default function WebPushSubscription({ enabled, onChange }: { enabled: boolean; onChange: (value: boolean) => void }) {
  const [active, setActive] = useState(enabled);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const supabase = createClient();

  useEffect(() => setActive(enabled), [enabled]);

  async function enable() {
    setBusy(true); setMessage("");
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setMessage("This browser does not support web push. Try an updated Chrome browser.");
        return;
      }
      const publicKey = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY;
      if (!publicKey) {
        setMessage("Web push is not configured yet. The AIS administrator must finish the secure push setup.");
        return;
      }
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setMessage("Please sign in again."); return; }
      const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
      if (permission !== "granted") { setMessage("Allow notifications for this site in your browser settings, then try again."); return; }
      const registration = await navigator.serviceWorker.register("/ais-push-sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeBase64Url(publicKey) as BufferSource
        });
      }
      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) throw new Error("The browser returned an incomplete push subscription.");
      const { error } = await supabase.from("push_subscriptions").upsert({
        user_id: user.id,
        endpoint: json.endpoint,
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
        updated_at: new Date().toISOString()
      }, { onConflict: "endpoint" });
      if (error) throw error;
      const { error: preferenceError } = await supabase.from("notification_preferences")
        .upsert({ user_id: user.id, web_push_enabled: true, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      if (preferenceError) throw preferenceError;
      setActive(true);
      onChange(true);
      setMessage("Background push is enabled on this device.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not enable background push.");
    } finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true); setMessage("");
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Please sign in again.");
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await supabase.from("push_subscriptions").delete().eq("user_id", user.id).eq("endpoint", subscription.endpoint);
        await subscription.unsubscribe();
      }
      const { error } = await supabase.from("notification_preferences")
        .upsert({ user_id: user.id, web_push_enabled: false, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      if (error) throw error;
      setActive(false);
      onChange(false);
      setMessage("Background push has been disabled on this device.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not disable background push.");
    } finally { setBusy(false); }
  }

  return <div className="mt-5 rounded-xl border border-cyan-200/15 bg-cyan-200/[.04] p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0"><p className="text-sm font-semibold text-white">Background push on this device</p><p className="mt-1 text-xs leading-5 text-slate-400">Receive AIS announcements and Direct message alerts even when the website is closed, when your browser and device support web push.</p></div>
      <button type="button" disabled={busy} onClick={() => void (active ? disable() : enable())} className="shrink-0 rounded-lg border border-emerald-200/30 bg-emerald-300/10 px-4 py-2.5 text-xs font-semibold text-emerald-100 disabled:opacity-50">{busy ? "Please wait…" : active ? "Disable push" : "Enable push"}</button>
    </div>
    {message && <p role="status" className="mt-3 text-xs text-cyan-100">{message}</p>}
  </div>;
}
