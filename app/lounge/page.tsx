import Link from "next/link";
import {redirect} from "next/navigation";
import {createClient} from "@/lib/supabase/server";
import PremiumBadge from "@/components/premium-badge";
import PremiumLoungeChat from "@/components/premium-lounge-chat";

export default async function PremiumLoungePage(){
 const supabase=await createClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user)redirect("/login");
 const {data:profile}=await supabase.from("profiles").select("role").eq("id",user.id).single();
 const isAdmin=profile?.role==="admin";
 const {data:premium}=await supabase.rpc("has_premium_access",{check_user_id:user.id});
 if(!premium&&!isAdmin)redirect("/pricing");

 const {data:rows}=await supabase.from("premium_chat_messages").select("id,user_id,message_type,body,media_path,media_type,file_name,reply_to_id,mentioned_user_ids,is_pinned,pinned_at,created_at,edited_at").order("created_at",{ascending:false}).limit(150);
 const {data:profiles}=await supabase.from("profiles").select("id,username,display_name,avatar_path,role").order("username");
 const profileMap=new Map((profiles||[]).map(p=>[p.id,p]));
 const {data:readState}=await supabase.from("premium_chat_reads").select("last_read_at").eq("user_id",user.id).maybeSingle();
 const lastReadAt=readState?.last_read_at||rows?.[0]?.created_at||new Date(0).toISOString();
 if(!readState){await supabase.from("premium_chat_reads").upsert({user_id:user.id,last_read_at:lastReadAt},{onConflict:"user_id",ignoreDuplicates:true});}
 const {count:unreadCount}=await supabase.from("premium_chat_messages").select("id",{count:"exact",head:true}).gt("created_at",lastReadAt).neq("user_id",user.id);
 const messages=await Promise.all([...(rows||[])].reverse().map(async m=>{
  let media_url:string|null=null;
  if(m.media_path){const {data}=await supabase.storage.from("premium-lounge").createSignedUrl(m.media_path,3600);media_url=data?.signedUrl||null;}
  const parent=(rows||[]).find(p=>p.id===m.reply_to_id);
  return {...m,media_url,profiles:profileMap.get(m.user_id)||null,reply_preview:parent?{body:parent.body,message_type:parent.message_type,username:profileMap.get(parent.user_id)?.username||"member"}:null};
 }));
 return <main className="min-h-screen px-5 py-10 md:px-12">
  <div className="mx-auto max-w-5xl">
   <div className="flex flex-wrap items-center justify-between gap-3">
    <Link href="/dashboard" className="text-sm text-cyan-300">← AIS Terminal</Link>
    <Link href="/messages" className="rounded-xl border border-violet-300/25 bg-violet-300/10 px-4 py-2 text-sm font-semibold text-violet-100 transition hover:bg-violet-300/15">Open AIS Direct ↗</Link>
   </div>
   <header className="mt-5 flex flex-wrap items-center justify-between gap-4">
    <div><div className="flex items-center gap-3"><h1 className="text-3xl font-semibold">AIS Community</h1><PremiumBadge/></div>
     <p className="mt-2 text-sm text-slate-400">One private Premium space for market discussion, chart sharing and research conversations.</p>
    </div>
    <span className="rounded-full border border-emerald-300/20 px-3 py-2 text-xs text-emerald-200">Premium members only</span>
   </header>
   <PremiumLoungeChat initialMessages={messages} initialUnreadCount={unreadCount||0} initialLastReadAt={lastReadAt} userId={user.id} isAdmin={isAdmin} members={(profiles||[]).map(p=>({id:p.id,username:p.username,display_name:p.display_name,role:p.role}))}/>
  </div>
 </main>;
}
