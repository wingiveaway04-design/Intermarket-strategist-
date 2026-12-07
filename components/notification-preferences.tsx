"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import WebPushSubscription from "@/components/web-push-subscription";

type Preferences = {
  community_messages: boolean;
  direct_messages: boolean;
  admin_announcements: boolean;
  sound_enabled: boolean;
  browser_enabled: boolean;
  web_push_enabled: boolean;
};

const defaults: Preferences = {
  community_messages: true,
  direct_messages: true,
  admin_announcements: true,
  sound_enabled: true,
  browser_enabled: false,
  web_push_enabled: false,
};

function Toggle({ label, description, checked, disabled, onChange }: {
  label: string; description: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void;
}) {
  return <div className="flex items-center justify-between gap-4 border-b border-white/[.07] py-4 last:border-0">
    <div className="min-w-0"><p className="text-sm font-medium text-slate-100">{label}</p><p className="mt-1 text-xs leading-5 text-slate-400">{description}</p></div>
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
      className={`relative h-7 w-12 shrink-0 rounded-full border transition disabled:cursor-not-allowed disabled:opacity-50 ${checked ? "border-emerald-300/50 bg-emerald-400/30" : "border-white/15 bg-white/5"}`}>
      <span className={`absolute top-1 h-5 w-5 rounded-full transition-all ${checked ? "left-6 bg-emerald-200" : "left-1 bg-slate-400"}`} />
    </button>
  </div>;
}

export default function NotificationPreferences({ initial }: { initial: Partial<Preferences> | null }) {
  const [prefs, setPrefs] = useState<Preferences>({ ...defaults, ...(initial || {}) });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const supabase = createClient();

  async function save(next: Preferences) {
    setPrefs(next); setSaving(true); setMessage("");
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setMessage("Please sign in again to save your preferences."); setSaving(false); return; }
    const { error } = await supabase.from("notification_preferences").upsert({ user_id: user.id, ...next, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    setMessage(error ? "Could not save your settings. Please try again." : "Your notification settings have been saved.");
    setSaving(false);
  }

  async function setBrowser(value: boolean) {
    if (!value) { await save({ ...prefs, browser_enabled: false }); return; }
    if (!("Notification" in window)) { setMessage("This browser does not support browser notifications."); return; }
    const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (permission !== "granted") { setMessage("Browser permission was not granted. You can enable it in your browser site settings."); return; }
    await save({ ...prefs, browser_enabled: true });
  }

  function testSound() {
    try {
      const AudioCtor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) { setMessage("Sound playback is not supported by this browser."); return; }
      const context = new AudioCtor();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine"; oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.12, context.currentTime + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.22);
      oscillator.connect(gain); gain.connect(context.destination);
      oscillator.start(); oscillator.stop(context.currentTime + 0.23);
      oscillator.onended = () => { void context.close(); };
      setMessage("Sound test played.");
    } catch { setMessage("Your browser blocked the sound test."); }
  }

  return <section className="rounded-2xl border border-white/10 bg-[#101a2a] p-5 md:p-6">
    <div className="mb-3"><p className="text-[10px] font-bold uppercase tracking-[.18em] text-cyan-200">AIS Connect</p><h2 className="mt-2 text-xl font-semibold text-white">Notification preferences</h2><p className="mt-1 text-sm leading-6 text-slate-400">Choose which updates reach your notification centre and whether this browser can alert you while AIS is open.</p></div>
    <Toggle label="Community activity" description="Replies and @mentions that involve you." checked={prefs.community_messages} onChange={v => void save({ ...prefs, community_messages: v })} />
    <Toggle label="AIS Direct messages" description="Alerts when the administrator or you receive a private message." checked={prefs.direct_messages} onChange={v => void save({ ...prefs, direct_messages: v })} />
    <Toggle label="Administrator announcements" description="Priority alerts for posts published by the AIS administrator in Community." checked={prefs.admin_announcements} onChange={v => void save({ ...prefs, admin_announcements: v })} />
    <Toggle label="Notification sound" description="Play a short sound for new in-app notifications when the browser allows it." checked={prefs.sound_enabled} onChange={v => void save({ ...prefs, sound_enabled: v })} />
    <Toggle label="Browser notifications" description="Show system notifications while the AIS website is open. Requires browser permission." checked={prefs.browser_enabled} onChange={v => void setBrowser(v)} />
    <div className="mt-4 flex flex-wrap items-center gap-3"><button type="button" onClick={testSound} className="rounded-lg border border-cyan-200/20 bg-cyan-200/[.07] px-4 py-2.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-200/[.12]">Test sound</button><span className="text-xs text-slate-500">{saving ? "Saving…" : message || "Changes save automatically."}</span></div>
    <WebPushSubscription enabled={prefs.web_push_enabled} onChange={value => setPrefs(current => ({ ...current, web_push_enabled: value }))} />
    <p className="mt-4 text-[11px] leading-5 text-slate-500">Background push requires browser permission and a supported device/browser. Android Chrome may require adding AIS to your home screen.</p>
  </section>;
}