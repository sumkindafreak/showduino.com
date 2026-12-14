/* HauntSync owner dashboard. No command transport; emergency is always local only. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const status = $('device-status'), inventory = $('account-devices'), systems = $('paired-systems');
  const refresh = $('refresh-devices'), submit = $('pair-submit'), result = $('pair-result');
  const code = $('pair-code'), pairStatus = $('pair-status');
  const service = window.ShowduinoSupabase;
  let generation = 0, loading = false, timer = null, signedIn = false;
  let currentUser = null;
  function add(parent, tag, value) {
    const node = document.createElement(tag); node.textContent = value; parent.append(node); return node;
  }
  function hideCode() {
    clearTimeout(timer); timer = null; code.value = ''; result.hidden = true;
  }
  function clearAccount() {
    generation++; signedIn = false; currentUser = null; submit.disabled = true;
    systems.replaceChildren(); inventory.replaceChildren(); hideCode();
    pairStatus.textContent = ''; status.textContent = 'Sign in to view systems.';
  }
  async function invoke(action, extra) {
    const {data,error} = await service.client().functions.invoke('hauntsync-device',{body:{version:1,action,...extra}});
    if(error || !data || data.error) throw new Error('Cloud service rejected the request or is unavailable.');
    return data;
  }
  function card(parent, name) {const item=document.createElement('article');item.className='card';add(item,'h3',name);parent.append(item);return item;}
  function renderSystems(rows) {
    systems.replaceChildren();
    if(!rows.length) add(systems,'p','No paired systems.');
    for(const row of rows) {
      const item=card(systems,row.name);
      const received=Date.parse(row.last_seen_at || '');
      const age=Date.now()-received;
      const recent=Number.isFinite(received)&&age>=0&&age<=45000&&!row.revoked_at;
      add(item,'p',row.revoked_at?'Revoked':recent?'Recent heartbeat':'Offline / not yet seen');
      add(item,'p','Last received: '+(Number.isFinite(received)?new Date(received).toLocaleString():'Never'));
      add(item,'p','Comms firmware: '+(recent&&row.firmware?row.firmware:'Unknown'));
      const link=v=>recent&&typeof v==='boolean'?(v?'Observed connected':'Observed disconnected'):'Unknown';
      add(item,'p','P4 link: '+link(row.p4_link));
      add(item,'p','Director link: '+link(row.director_link));
      add(item,'p','Emergency: local control only · status unknown');
      if(!row.revoked_at){
        const revoke=add(item,'button','Revoke pairing');revoke.className='btn secondary';revoke.type='button';
        revoke.addEventListener('click',async()=>{
          if(!signedIn||!window.confirm('Revoke this system’s cloud credential? Local operation is unaffected.'))return;
          revoke.disabled=true;
          try{await invoke('revoke',{system_id:row.id});await load();}
          catch{status.textContent='Revocation not confirmed. Refresh to check.';}
          finally{revoke.disabled=false;}
        });
      }
    }
  }
  async function load() {
    if(loading)return;
    loading=true;refresh.disabled=true;
    const mark=++generation;
    try {
      if(!service)throw new Error('Account service unavailable');
      const user=await service.getCurrentUser();
      if(mark!==generation)return;
      if(!user){clearAccount();return;}
      if(currentUser!==user.id){hideCode();systems.replaceChildren();inventory.replaceChildren();pairStatus.textContent='';}
      currentUser=user.id;signedIn=true;
      const client=service.client();
      const [paired,manual]=await Promise.all([
        client.from('hs_systems').select('id,name,revoked_at,last_seen_at,firmware,p4_link,director_link').eq('owner_id',user.id).order('created_at',{ascending:false}),
        client.from('devices').select('id,name,device_type').eq('user_id',user.id).order('created_at',{ascending:false})
      ]);
      if(mark!==generation)return;
      if(paired.error){systems.replaceChildren();add(systems,'p','Pairing service unavailable. No connectivity is confirmed.');submit.disabled=true;}
      else{renderSystems(paired.data||[]);submit.disabled=false;}
      inventory.replaceChildren();
      if(manual.error)add(inventory,'p','Account inventory unavailable.');
      else for(const row of manual.data||[]){const item=card(inventory,row.name);add(item,'p',row.device_type);add(item,'p','Inventory only · physical pairing not verified');}
      if(!manual.error&&!manual.data?.length)add(inventory,'p','No account inventory entries.');
      status.textContent=paired.error?'Cloud pairing service not available.':'Account systems loaded. No remote operation is enabled.';
    }catch{if(mark===generation){clearAccount();status.textContent='Account service unavailable. No system status is confirmed.';}}
    finally{loading=false;refresh.disabled=false;}
  }
  $('pair-form').addEventListener('submit',async e=>{
    e.preventDefault();if(!signedIn||submit.disabled)return;
    const user=currentUser;submit.disabled=true;hideCode();pairStatus.textContent='Requesting invitation…';
    try{
      const data=await invoke('issue',{name:$('pair-name').value.trim()});
      if(!signedIn||currentUser!==user)return;
      if(!/^[a-f0-9]{64}$/.test(data.code))throw new Error('Invalid response');
      code.value=data.code;result.hidden=false;pairStatus.textContent='Invitation expires in five minutes. Enter it on the local USB console.';
      timer=setTimeout(()=>{hideCode();pairStatus.textContent='Invitation expired. Generate a new one.';},Math.min(300,Number(data.expires_in)||300)*1000);
    }catch{if(currentUser===user)pairStatus.textContent='Invitation not created. The service may be unavailable or rate limited.';}
    finally{if(signedIn&&currentUser===user)submit.disabled=false;}
  });
  $('pair-copy').addEventListener('click',async()=>{if(!code.value)return;try{await navigator.clipboard.writeText(code.value);pairStatus.textContent='Invitation copied. Keep it private.';}catch{code.select();pairStatus.textContent='Select and copy the invitation manually.';}});
  $('pair-hide').addEventListener('click',()=>{hideCode();pairStatus.textContent='Invitation hidden; server expiry still applies.';});
  refresh.addEventListener('click',load);
  window.addEventListener('pagehide',()=>{clearAccount();});
  // A sign-out clears secrets and visible state immediately; never query inside auth callback.
  try {service?.client().auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT')clearAccount();else if(event==='SIGNED_IN')setTimeout(load,0);});}catch{}
  setInterval(()=>{if(!document.hidden)load();else{systems.replaceChildren();add(systems,'p','Refresh when visible.');}},10000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
  load();
})();
