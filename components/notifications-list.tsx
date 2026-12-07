"use client";
import Link from "next/link";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
type Item = { id:string; title:string; body:string; href:string; read_at:string|null; created_at:string; notification_type?:string; priority?:string };
export default function NotificationsList({items}:{items:Item[]}) {
  const [rows,setRows] = useState(items);
  async function mark(id:string) {
    const supabase=createClient(); const now=new Date().toISOString();
    const {error}=await supabase.from("notifications").update({read_at:now}).eq("id",id);
    if(!error)setRows(old=>old.map(x=>x.id===id?{...x,read_at:now}:x));
  }
  async function markAll() {
    const supabase=createClient(); const now=new Date().toISOString();
    const {error}=await supabase.from("notifications").update({read_at:now}).is("read_at",null);
    if(!error)setRows(old=>old.map(x=>({...x,read_at:x.read_at||now})));
  }
  return <>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><Link href="/settings/notifications" className="text-xs text-cyan-300 hover:text-cyan-100">Notification preferences ⚙</Link><button onClick={()=>void markAll()} className="text-xs text-cyan-300">Mark all as read</button></div>
    <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-[#101a2a]">
      {rows.length ? rows.map(n=><article key={n.id} className={`p-5 ${!n.read_at?"bg-blue-400/5":""} ${n.priority==="important"||n.priority==="high"?"border-l-2 border-l-amber-300":""}`}>
        <div className="flex items-start justify-between gap-4"><div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><p className="font-semibold text-slate-100">{n.title}</p>{(n.priority==="important"||n.priority==="high")&&<span className="rounded-full border border-amber-300/20 bg-amber-300/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-200">Priority</span>}{!n.read_at&&<span className="inline-block h-2 w-2 rounded-full bg-cyan-400"/>}</div>
          <p className="mt-1 text-sm leading-6 text-slate-400">{n.body}</p><p className="mt-2 text-xs text-slate-500">{new Date(n.created_at).toLocaleString()}</p>
        </div>{!n.read_at&&<button onClick={()=>void mark(n.id)} className="shrink-0 text-xs text-cyan-300">Mark read</button>}</div>
        <Link href={n.href} onClick={()=>{if(!n.read_at)void mark(n.id);}} className="mt-3 inline-block text-xs font-semibold text-blue-300">Open update →</Link>
      </article>) : <p className="p-6 text-sm text-slate-400">You’re all caught up. New AIS announcements and messages will appear here.</p>}
    </div>
  </>;
}
