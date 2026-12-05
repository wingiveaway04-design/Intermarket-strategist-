import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export default async function AiEconomyBriefPage({ params }: { params: { slug: string } }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: premium }] = await Promise.all([
    supabase.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    supabase.rpc("has_premium_access", { check_user_id: user.id }),
  ]);
  if (profile?.role !== "admin" && !premium) redirect("/pricing?feature=ai-economy");

  const { data: brief } = await supabase.from("ai_economy_briefs")
    .select("title,summary,body_md,published_at,ai_generated")
    .eq("slug", params.slug).eq("status", "published").maybeSingle();
  if (!brief) notFound();

  return <main className="min-h-screen bg-[#07111f] px-4 py-8 text-slate-100 sm:px-6">
    <article className="mx-auto max-w-4xl">
      <Link href="/ai-economy" className="text-xs text-cyan-200 hover:text-cyan-100">← AI Economy Intelligence</Link>
      <p className="mt-7 text-[10px] font-bold uppercase tracking-[.2em] text-cyan-200/70">Premium analyst research</p>
      <h1 className="mt-3 text-3xl font-semibold leading-tight sm:text-4xl">{brief.title}</h1>
      <p className="mt-4 text-base leading-8 text-slate-300">{brief.summary}</p>
      <div className="mt-5 flex flex-wrap gap-3 text-[10px] text-slate-500">
        <span>{brief.published_at ? new Date(brief.published_at).toLocaleDateString("en-NG", { dateStyle: "long", timeZone: "Africa/Lagos" }) : "Published"}</span>
        <span>·</span><span>{brief.ai_generated ? "AI-assisted · analyst reviewed" : "Analyst authored"}</span>
      </div>
      <div className="mt-8 rounded-2xl border border-white/[.08] bg-[#0d1b2c] p-5 sm:p-8">
        <div className="whitespace-pre-wrap break-words text-sm leading-8 text-slate-300">{brief.body_md}</div>
      </div>
      <p className="mt-5 text-[10px] leading-5 text-slate-600">This research is an analytical framework, not a guarantee of market outcomes. Verify source data and reassess the thesis as conditions change.</p>
    </article>
  </main>;
}
