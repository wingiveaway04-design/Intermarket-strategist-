"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

async function requireAdmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") redirect("/dashboard");
  return { supabase, user };
}

export async function createAiEconomyBrief(formData: FormData) {
  const { supabase, user } = await requireAdmin();
  const title = String(formData.get("title") || "").trim();
  const slug = String(formData.get("slug") || "").trim().toLowerCase();
  const summary = String(formData.get("summary") || "").trim();
  const body = String(formData.get("body_md") || "").trim();
  const aiGenerated = formData.get("ai_generated") === "on";

  if (title.length < 5 || title.length > 180) throw new Error("Title must be between 5 and 180 characters.");
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 180) throw new Error("Use a URL-safe slug with lowercase letters, numbers and hyphens.");
  if (summary.length < 20 || summary.length > 500) throw new Error("Summary must be between 20 and 500 characters.");
  if (body.length < 40 || body.length > 50000) throw new Error("Research body must be between 40 and 50,000 characters.");

  const { data, error } = await supabase.from("ai_economy_briefs").insert({
    title, slug, summary, body_md: body, ai_generated: aiGenerated,
    status: "draft", access_level: "premium", created_by: user.id,
  }).select("id").single();
  if (error) throw new Error(error.message);

  await supabase.from("ai_economy_audit_log").insert({
    actor_id: user.id, action: "brief_created", entity_type: "brief", entity_id: data.id,
    details: { ai_generated: aiGenerated, initial_status: "draft" },
  });
  redirect("/admin/ai-economy");
}

export async function setAiEconomyBriefStatus(formData: FormData) {
  const { supabase, user } = await requireAdmin();
  const id = String(formData.get("id") || "");
  const status = String(formData.get("status") || "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Invalid brief identifier.");
  if (!["draft", "review", "published", "archived"].includes(status)) throw new Error("Invalid publication status.");

  const update: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
  if (status === "published") {
    update.published_at = new Date().toISOString();
    update.reviewed_by = user.id;
  }
  const { error } = await supabase.from("ai_economy_briefs").update(update).eq("id", id);
  if (error) throw new Error(error.message);

  await supabase.from("ai_economy_audit_log").insert({
    actor_id: user.id, action: status === "published" ? "brief_published" : "brief_status_changed",
    entity_type: "brief", entity_id: id, details: { status },
  });
  redirect("/admin/ai-economy");
}
