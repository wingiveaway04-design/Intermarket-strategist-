import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

type DbWebhook = {
  type: string;
  table: string;
  schema: string;
  record: { id: string; user_id: string; title: string; body: string; href: string };
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json" }
});

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const expectedSecret = Deno.env.get("AIS_WEBHOOK_SECRET");
  const suppliedSecret = req.headers.get("x-ais-webhook-secret");
  if (!expectedSecret || !suppliedSecret || suppliedSecret !== expectedSecret) {
    return json({ error: "Unauthorized webhook" }, 401);
  }

  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  const subject = Deno.env.get("VAPID_SUBJECT") || "https://intermarket-strategist.vercel.app";
  const url = Deno.env.get("SUPABASE_URL");
  let serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey) {
    try {
      const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}") as Record<string, string>;
      serviceKey = secretKeys.default || Object.values(secretKeys)[0] || null;
    } catch { serviceKey = null; }
  }
  if (!publicKey || !privateKey || !url || !serviceKey) return json({ error: "Web push secrets are not configured" }, 503);

  let event: DbWebhook;
  try { event = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  if (event.type !== "INSERT" || event.schema !== "public" || event.table !== "notifications" ||
      !event.record?.id || !event.record?.user_id) return json({ ignored: true });

  webpush.setVapidDetails(subject, publicKey, privateKey);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const [{ data: preference }, { data: subscriptions, error }] = await Promise.all([
    admin.from("notification_preferences").select("web_push_enabled").eq("user_id", event.record.user_id).maybeSingle(),
    admin.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", event.record.user_id)
  ]);
  if (error) return json({ error: "Could not load push subscriptions" }, 500);
  if (!preference?.web_push_enabled || !subscriptions?.length) return json({ sent: 0, reason: "Push disabled or no registered device" });

  const payload = JSON.stringify({
    title: event.record.title || "AIS update",
    body: event.record.body || "You have a new AIS notification.",
    url: event.record.href || "/notifications",
    notificationId: event.record.id
  });
  let sent = 0;
  const expired: string[] = [];
  for (const sub of subscriptions) {
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { TTL: 60 * 60, urgency: "high" });
      sent++;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) expired.push(sub.id);
      else console.error("Web push delivery failed", status || "unknown");
    }
  }
  if (expired.length) await admin.from("push_subscriptions").delete().in("id", expired);
  return json({ sent, removedExpiredSubscriptions: expired.length });
});
