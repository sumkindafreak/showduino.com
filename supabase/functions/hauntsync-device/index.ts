// HauntSync protocol v1: pairing and read-only gateway heartbeat. No command route exists.
// Deploy with gateway JWT verification disabled ONLY after reviewing this handler:
// human actions verify their bearer with Auth; device actions require a high-entropy secret.
const SITE = 'https://show-duino.com';
const hex64 = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const hex = (a: Uint8Array) => Array.from(a, b => b.toString(16).padStart(2,'0')).join('');
const hash = async (s: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))));
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const cors = {'Access-Control-Allow-Origin':SITE,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin'};
function response(status: number, body: unknown) {
  return new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json','Cache-Control':'no-store'}});
}
function env(name:string) { const s=Deno.env.get(name); if(!s) throw new Error('configuration'); return s; }
function base() { return env('SUPABASE_URL').replace(/\/$/,''); }
async function owner(req:Request) {
  const auth=req.headers.get('authorization') || '';
  if (!/^Bearer [^\s]+$/.test(auth)) return null;
  const res=await fetch(base()+'/auth/v1/user',{headers:{apikey:env('HAUNTSYNC_PUBLISHABLE_KEY'),Authorization:auth},redirect:'error'});
  if(!res.ok) return null;
  const user=await res.json();
  return typeof user.id==='string' && uuid.test(user.id) && user.is_anonymous!==true ? user.id : null;
}
async function rpc(name:string,body:Record<string,unknown>) {
  const key=env('HAUNTSYNC_SERVER_KEY');
  const headers:Record<string,string>={apikey:key,'Content-Type':'application/json'};
  // Legacy JWT service-role keys need Authorization; new sb_secret keys use apikey.
  if (!key.startsWith('sb_secret_')) headers.Authorization='Bearer '+key;
  const res=await fetch(base()+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(body),redirect:'error'});
  if(!res.ok) throw new Error('database request');
  return await res.json();
}
Deno.serve(async req => {
  const origin=req.headers.get('origin');
  if(origin && origin!==SITE) return response(403,{error:'origin_not_allowed'});
  if(req.method==='OPTIONS') return new Response(null,{status:204,headers:cors});
  if(req.method!=='POST') return response(405,{error:'method_not_allowed'});
  try {
    if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return response(415,{error:'json_required'});
    // Bound body size even when Content-Length is absent.
    const reader=req.body?.getReader(); if(!reader) return response(400,{error:'body_required'});
    const chunks:Uint8Array[]=[]; let size=0;
    while(true){const {done,value}=await reader.read(); if(done) break; size+=value.length;
      if(size>2048){await reader.cancel();return response(413,{error:'body_too_large'});} chunks.push(value);}
    const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    let b;try{b=JSON.parse(new TextDecoder().decode(bytes));}catch{return response(400,{error:'bad_json'});}
    if(!b || typeof b!=='object' || b.version!==1) return response(400,{error:'protocol_version'});
    if(b.action==='issue' || b.action==='revoke') {
      const id=await owner(req); if(!id) return response(401,{error:'sign_in_required'});
      if(b.action==='issue'){
        const name=typeof b.name==='string'?b.name.trim():'';
        if(!name || name.length>60) return response(400,{error:'invalid_name'});
        const code=random();
        const ok=await rpc('hs_issue_ticket',{p_owner:id,p_name:name,p_code_hash:await hash(code)});
        return ok===true?response(200,{code,expires_in:300}):response(429,{error:'pairing_limit'});
      }
      if(typeof b.system_id!=='string'||!uuid.test(b.system_id))return response(400,{error:'invalid_id'});
      const ok=await rpc('hs_revoke_system',{p_owner:id,p_id:b.system_id});
      return ok===true?response(200,{ok:true}):response(404,{error:'not_found'});
    }
    if(b.action==='pair'||b.action==='heartbeat'){
      if(typeof b.credential!=='string'||!hex64.test(b.credential))return response(401,{error:'device_credential_required'});
      const credential=await hash(b.credential);
      if(b.action==='pair'){
        if(typeof b.code!=='string'||!hex64.test(b.code)||b.code===b.credential)return response(400,{error:'invalid_pairing_code'});
        const sid=await rpc('hs_consume_ticket',{p_code_hash:await hash(b.code),p_credential_hash:credential});
        return typeof sid==='string'&&uuid.test(sid)?response(200,{system_id:sid}):response(403,{error:'pairing_rejected'});
      }
      if(typeof b.system_id!=='string'||!uuid.test(b.system_id)||typeof b.firmware!=='string'||
        !/^[A-Za-z0-9._+-]{1,32}$/.test(b.firmware)||typeof b.p4_link!=='boolean'||typeof b.director_link!=='boolean')
        return response(400,{error:'invalid_heartbeat'});
      const ok=await rpc('hs_heartbeat',{p_id:b.system_id,p_credential_hash:credential,p_firmware:b.firmware,p_p4_link:b.p4_link,p_director_link:b.director_link});
      return ok===true?response(200,{ok:true}):response(403,{error:'credential_rejected'});
    }
    return response(403,{error:'action_not_allowed'});
  } catch { return response(503,{error:'service_unavailable'}); }
});
