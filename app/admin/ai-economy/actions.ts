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

function parseSourceForm(formData: FormData) {
  const name = String(formData.get("name") || "").trim();
  const category = String(formData.get("category") || "");
  const baseUrl = String(formData.get("base_url") || "").trim();
  const trustLevel = String(formData.get("trust_level") || "");
  if (name.length < 2 || name.length > 120) throw new Error("Source name must be between 2 and 120 characters.");
  if (!["official", "market_data", "news", "research"].includes(category)) throw new Error("Choose a valid source category.");
  if (!["primary", "secondary", "tertiary"].includes(trustLevel)) throw new Error("Choose a valid source trust level.");
  let parsedUrl: URL;
  try { parsedUrl = new URL(baseUrl); } catch { throw new Error("Enter a valid source URL."); }
  if (parsedUrl.protocol !== "https:" || !parsedUrl.hostname || parsedUrl.username || parsedUrl.password) {
    throw new Error("Source URLs must use HTTPS and cannot contain embedded credentials.");
  }
  return { name, category, base_url: parsedUrl.toString(), trust_level: trustLevel };
}

function sourceKeyFromName(name: string) {
  const key = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
  if (!key) throw new Error("Source name must contain letters or numbers.");
  return key;
}

export async function createAiEconomySource(formData: FormData) {
  const { supabase, user } = await requireAdmin();
  const source = parseSourceForm(formData);
  const { data, error } = await supabase.from("ai_economy_sources").insert({
    ...source, source_key: sourceKeyFromName(source.name), is_active: true,
  }).select("id").single();
  if (error) throw new Error(error.message);
  const { error: auditError } = await supabase.from("ai_economy_audit_log").insert({
    actor_id: user.id, action: "source_created", entity_type: "source", entity_id: data.id,
    details: { name: source.name, category: source.category, trust_level: source.trust_level },
  });
  if (auditError) throw new Error("Source saved, but its audit record could not be written. Contact support before continuing.");
  redirect("/admin/ai-economy");
}

export async function updateAiEconomySource(formData: FormData) {
  const { supabase, user } = await requireAdmin();
  const id = String(formData.get("id") || "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Invalid source identifier.");
  const source = parseSourceForm(formData);
  const { data, error } = await supabase.from("ai_economy_sources").update({
    ...source, updated_at: new Date().toISOString(),
  }).eq("id", id).select("id").maybeSingle();
  if (error || !data) throw new Error(error?.message || "Source not found.");
  const { error: auditError } = await supabase.from("ai_economy_audit_log").insert({
    actor_id: user.id, action: "source_updated", entity_type: "source", entity_id: id,
    details: { name: source.name, category: source.category, trust_level: source.trust_level },
  });
  if (auditError) throw new Error("Source updated, but its audit record failed. Contact support before continuing.");
  redirect("/admin/ai-economy");
}

export async function setAiEconomySourceActive(formData: FormData) {
  const { supabase, user } = await requireAdmin();
  const id = String(formData.get("id") || "");
  const activeValue = String(formData.get("is_active") || "");
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["true", "false"].includes(activeValue)) throw new Error("Invalid source update.");
  const isActive = activeValue === "true";
  const { data, error } = await supabase.from("ai_economy_sources")
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq("id", id).select("id").maybeSingle();
  if (error || !data) throw new Error(error?.message || "Source not found.");
  const { error: auditError } = await supabase.from("ai_economy_audit_log").insert({
    actor_id: user.id, action: isActive ? "source_enabled" : "source_disabled",
    entity_type: "source", entity_id: id, details: { is_active: isActive },
  });
  if (auditError) throw new Error("Source status changed, but its audit record failed. Contact support before continuing.");
  redirect("/admin/ai-economy");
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

  const { error: auditError } = await supabase.from("ai_economy_audit_log").insert({
    actor_id: user.id, action: "brief_created", entity_type: "brief", entity_id: data.id,
    details: { ai_generated: aiGenerated, initial_status: "draft" },
  });
  if (auditError) throw new Error("Brief saved, but its audit record could not be written. Contact support before continuing.");
  redirect("/admin/ai-economy");
}

export async function setAiEconomyBriefStatus(formData: FormData) {
  const { supabase, user } = await requireAdmin();
  const id = String(formData.get("id") || "");
  const requestedStatus = String(formData.get("status") || "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Invalid brief identifier.");

  const { data: current, error: readError } = await supabase
    .from("ai_economy_briefs").select("status").eq("id", id).maybeSingle();
  if (readError || !current) throw new Error("Research brief not found.");

  const allowedTransitions: Record<string, string[]> = {
    draft: ["review"],
    review: ["draft", "published"],
    published: ["archived"],
    archived: ["draft"],
  };
  if (!allowedTransitions[current.status]?.includes(requestedStatus)) {
    throw new Error("That publication transition is not allowed. Refresh the control room and try again.");
  }

  const now = new Date().toISOString();
  const update: Record<string, unknown> = { status: requestedStatus, updated_at: now };
  if (requestedStatus === "published") {
    update.published_at = now;
    update.reviewed_by = user.id;
  }
  if (requestedStatus === "draft") {
    update.published_at = null;
    update.reviewed_by = null;
  }

  const { data: updated, error: updateError } = await supabase
    .from("ai_economy_briefs").update(update).eq("id", id).eq("status", current.status)
    .select("id").maybeSingle();
  if (updateError || !updated) throw new Error("The brief changed before this action completed. Refresh and try again.");

  const { error: auditError } = await supabase.from("ai_economy_audit_log").insert({
    actor_id: user.id,
    action: requestedStatus === "published" ? "brief_published" : "brief_status_changed",
    entity_type: "brief", entity_id: id,
    details: { from: current.status, to: requestedStatus },
  });
  if (auditError) throw new Error("Status changed, but the audit record failed. Contact support before continuing.");
  redirect("/admin/ai-economy");
}
