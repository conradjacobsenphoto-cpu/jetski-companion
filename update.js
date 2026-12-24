// Firmware updates for the speedo, sent over Bluetooth. Protocol: see src/ota.h.
const FW_BASE=(isApp?'https://conradjacobsenphoto-cpu.github.io/jetski-companion/':'')+'firmware/';
let fwLatest=null,fwDevice=null,fwBusy=false,otaEvent=null;

function sha256(bytes){           // hex; crypto.subtle isn't available in every web view
  const K=sha256.K||(sha256.K=(()=>{const k=[],f=x=>((x-Math.floor(x))*4294967296)|0;for(let n=2;k.length<64;n++){let p=true;for(let i=2;i*i<=n;i++)if(n%i===0){p=false;break}if(p)k.push(f(Math.cbrt(n)))}return k})());
  const H=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19].map(x=>x|0);
  const len=bytes.length,padded=new Uint8Array(((len+72)>>6)<<6);padded.set(bytes);padded[len]=0x80;
  const dv=new DataView(padded.buffer);dv.setUint32(padded.length-8,Math.floor(len/536870912));dv.setUint32(padded.length-4,(len*8)>>>0);
  const w=new Int32Array(64),r=(x,n)=>(x>>>n)|(x<<(32-n));
  for(let o=0;o<padded.length;o+=64){
    for(let i=0;i<16;i++)w[i]=dv.getInt32(o+i*4);
    for(let i=16;i<64;i++){const a=w[i-15],b=w[i-2];w[i]=(w[i-16]+(r(a,7)^r(a,18)^(a>>>3))+w[i-7]+(r(b,17)^r(b,19)^(b>>>10)))|0}
    let [a,b,c,d,e,f,g,h]=H;
    for(let i=0;i<64;i++){
      const t1=(h+(r(e,6)^r(e,11)^r(e,25))+((e&f)^(~e&g))+K[i]+w[i])|0,t2=((r(a,2)^r(a,13)^r(a,22))+((a&b)^(a&c)^(b&c)))|0;
      h=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0}
    [a,b,c,d,e,f,g,h].forEach((v,i)=>H[i]=(H[i]+v)|0);
  }
  return H.map(x=>(x>>>0).toString(16).padStart(8,'0')).join('');
}
function fwVersionOf(bytes){      // the firmware carries its own label
  const mark='JETSKI-SPEEDO-FW:',s=new TextDecoder('latin1').decode(bytes);
  for(let i=s.indexOf(mark);i>=0;i=s.indexOf(mark,i+1)){const m=/^(\d+\.\d+\.\d+)/.exec(s.slice(i+mark.length,i+mark.length+16));if(m)return m[1]}
  return null;
}
const vnum=v=>(v||'').split('.').reduce((a,x)=>a*1000+(parseInt(x)||0),0);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let fwMsg='',fwFrac=0;
function fwSay(t,f){fwMsg=t;if(f!==undefined)fwFrac=f;fwDraw()}
const fwOpen=()=>shell.open('p-fw');
// On the strip above the tabs, so it stays in view on every page. kind: ok or err when it is over
function fwJob(kind,text){if(globalThis.shell)shell.job('fw',{icon:'up',kind,act:'View',on:'p-fw',tap:fwOpen,text:text||(fwFrac>0&&fwFrac<1?'Updating speedo, '+Math.floor(fwFrac*100)+'%':fwFrac>=1?'Speedo is restarting…':'Preparing the update…'),p:kind?undefined:fwFrac})}

function fwDraw(){
  $('fwcur').textContent=fwDevice||'–';$('fwnew').textContent=fwLatest?fwLatest.version:'–';
  const on=link.connected&&!fwBusy,able=vnum(fwDevice)>=vnum('0.4.0'),newer=!!(fwLatest&&fwDevice&&vnum(fwLatest.version)>vnum(fwDevice));
  const wifi=vnum(fwDevice)>=vnum('0.4.1');
  $('bFwRe').disabled=!(on&&able&&fwLatest);$('bFwFile').disabled=!(on&&able);
  $('bFw').disabled=!(on&&able&&newer);$('bFw').hidden=$('fwshore').hidden=!(newer&&able&&on);$('bFw').textContent=newer?'Update to '+fwLatest.version:'Update';
  $('fwpct').hidden=$('fwprog').hidden=!fwBusy;$('fwvers').hidden=$('fwadv').hidden=fwBusy;
  $('fwpct').textContent=Math.floor(fwFrac*100)+'%';$('fwbar').style.width=Math.round(fwFrac*100)+'%';
  $('fwbadge').style.display=newer&&!fwBusy?'':'none';$('setDot').hidden=!(newer&&!fwBusy);
  $('setFw').textContent=fwBusy?'Updating…':fwDevice?'Speedo has '+fwDevice+(newer?', '+fwLatest.version+' is ready':''):'Not connected';
  $('bWifi').disabled=!(on&&wifi);
  $('wifist').textContent=!link.connected?'Connect to the speedo first.':fwDevice&&!wifi?'This speedo has software '+fwDevice+'. It needs 0.4.1 or newer: look under Speedo update.':'It is not shown while you are riding.';
  $('bDragPage').style.display=vnum(fwDevice)>=vnum('0.5.0')?'':'none';   // older firmware has no page 5
  $('fwst').textContent=fwMsg||(!link.connected?'Connect to the speedo first.'
    :!fwDevice?'Waiting for the speedo to say which version it has…'
    :!able?'This speedo has version '+fwDevice+'. It needs 0.4.0 installed once over USB before it can update wirelessly.'
    :!fwLatest?'Could not look up the latest version. Check your internet connection.'
    :newer?'Version '+fwLatest.version+' is ready to install.':'Your speedo is up to date.');
  $('fwnotes').textContent=on&&newer&&fwLatest.notes?fwLatest.notes:fwBusy?'You can look at other pages meanwhile. Keep the app open.':'';
  if(fwBusy)fwJob();
}
async function fwCheck(){
  try{const r=await fetch(FW_BASE+'latest.json?'+Date.now(),{cache:'no-store'});if(!r.ok)throw new Error('no firmware published yet');fwLatest=await r.json()}
  catch(e){fwLatest=null;log('update check: '+e.message)}
  fwDraw();
}
async function fwAsk(){             // the first answer can get lost while the phone is still pairing
  for(let i=0;i<5&&link.connected&&!fwDevice&&!fwBusy;i++){await sleep(2000);if(!fwDevice&&!fwBusy)await send({t:'get'}).catch(()=>{})}
}
function fwOnDevice(ver){fwDevice=ver;if(!fwBusy)fwMsg='';if(isApp)link.note({fw:ver});fwDraw();if(globalThis.drag)globalThis.drag.connected();if(globalThis.rides)globalThis.rides.connected()}

// Resolves with the next matching message from the speedo; an "err" always rejects.
function otaWait(states,ms){return new Promise((ok,no)=>{
  const t=setTimeout(()=>{otaEvent=null;no(new Error('no answer from the speedo'))},ms);
  otaEvent=m=>{if(m.st==='err'){clearTimeout(t);otaEvent=null;const e=new Error(m.msg);e.final=true;no(e)}else if(states.includes(m.st)){clearTimeout(t);otaEvent=null;ok(m)}}})}

let otaDone=false;                // remembered even if it arrives between two attempts
function otaMessage(m){if(m.st==='done')otaDone=true;if(otaEvent)otaEvent(m)}
let fwOff=0;                      // where the last attempt started
async function fwTransfer(bytes,ver,sha){
  let off,seek=null,err=null;
  const ready=otaWait(['ready','done'],30000);ready.catch(()=>{});
  await send({t:'ota',len:bytes.length,sha,ver});
  const first=await ready;if(first.st==='done')return;
  off=fwOff=first.n;
  otaEvent=m=>{if(m.st==='seek')seek=m.n;else if(m.st==='err')err=m.msg};
  try{
    const t0=performance.now(),o0=off;let k=0,n=Math.min(500,link.packet)-4;
    while(!otaDone&&!err&&off<bytes.length){
      if(seek!==null){off=seek;seek=null}
      const len=Math.min(n,bytes.length-off),pkt=new Uint8Array(len+4);
      new DataView(pkt.buffer).setUint32(0,off,true);pkt.set(bytes.subarray(off,off+len),4);
      // Every 6th packet is acknowledged, so the phone can't run ahead of the speedo.
      const ack=++k%6===0||off+len>=bytes.length;
      await gatt(()=>link.write('map',pkt,ack));off+=len;
      if(ack&&k%24===0){const s=(performance.now()-t0)/1000,rate=(off-o0)/s;
        fwSay('Sending '+Math.round(off/1024)+' of '+Math.round(bytes.length/1024)+' KB, about '+Math.max(1,Math.round((bytes.length-off)/rate))+' s left. Keep the phone close.',off/bytes.length)}
      if(off>=bytes.length){                       // all sent: wait for the check, or a request to go back
        for(let i=0;i<200&&!otaDone&&!err&&seek===null;i++){if(!link.connected)throw new Error('Bluetooth disconnected');await sleep(100)}
        if(seek===null)break;
        off=seek;seek=null;
      }
    }
    if(err){const e=new Error(err);e.final=true;throw e}
    if(!otaDone)throw new Error('no answer from the speedo');
  }finally{otaEvent=null}
}
async function fwReconnect(secs){
  const end=Date.now()+secs*1000;
  while(!link.connected&&Date.now()<end){try{await openLink()}catch(e){await sleep(1500)}}
  return link.connected;
}
async function fwInstall(bytes,ver){
  if(fwBusy||sending||(globalThis.drag&&globalThis.drag.busy()))return;
  const old=fwDevice,sha=sha256(bytes);let end=['err','Speedo update failed'];
  fwBusy=true;otaDone=false;fwFrac=0;fwDraw();if(isApp)link.keepAwake(true);
  try{
    fwSay('Preparing the speedo…',0);
    for(let tries=0,from=-1;;tries++){
      try{await fwTransfer(bytes,ver,sha);break}
      catch(e){
        if(otaDone)break;
        if(fwOff>from){from=fwOff;tries=0}         // still getting further: keep going
        if(e.final||tries>=5)throw e;               // the speedo remembers how far it got
        log('update: '+e.message+', resuming');fwSay('Connection hiccup, resuming…');
        await sleep(1000);if(!await fwReconnect(60))throw new Error('lost the speedo. Get closer, reconnect and try again');
      }
    }
    fwSay('Installed. The speedo is restarting…',1);
    for(let i=0;i<80&&link.connected;i++)await sleep(100);
    fwDevice=null;
    if(!await fwReconnect(60)){end=['ok','Installed. Reconnect to check it'];fwSay('Installed. Connect again to check the new version.');return}
    for(let i=0;i<50&&!fwDevice;i++)await sleep(100);
    if(fwDevice===ver){end=['ok','Speedo is updated to '+ver];fwSay('✓ Speedo is running '+ver+'. Leave it on for 30 seconds so it keeps this version.')}
    else if(fwDevice)fwSay('The new version did not start properly, so the speedo went back to '+fwDevice+'.');
    else{fwDevice=old;end=['ok','Installed. Reconnect to check it'];fwSay('Installed. Connect again to check the new version.')}
  }catch(e){
    if(link.connected&&!e.final)send({t:'ota_abort'}).catch(()=>{});
    fwSay('Update failed: '+e.message+'. The speedo still has its old firmware.',0);log('update: '+e.message);
  }finally{fwBusy=false;if(isApp)link.keepAwake(false);fwJob(...end);fwDraw();if(!link.connected&&globalThis.shell)linkLost()}
}
let fwLoading=false;
async function fwGet(again){
  if(fwBusy||fwLoading)return;
  if(sending)return shell.toast('Wait until the map is on the speedo');
  if(globalThis.drag&&globalThis.drag.busy())return shell.toast('Not during a drag run');
  if(!await shell.ask((again?'Reinstall ':'Update to ')+fwLatest.version+'?','It takes a few minutes. Do this on shore, with the speedo powered.',again?'Reinstall':'Update'))return;
  fwLoading=true;
  try{
    fwSay('Downloading…',0);
    const r=await fetch(FW_BASE+fwLatest.file,{cache:'no-store'});if(!r.ok)throw new Error('download failed ('+r.status+')');
    const b=new Uint8Array(await r.arrayBuffer());
    if(b.length!==fwLatest.size||sha256(b)!==fwLatest.sha256)throw new Error('the download is damaged, try again');
    await fwInstall(b,fwLatest.version);
  }catch(e){fwSay('Update failed: '+e.message)}finally{fwLoading=false}
}
$('bFw').onclick=()=>fwGet(false);$('bFwRe').onclick=()=>fwGet(true);
$('bFwFile').onclick=()=>$('fwfile').click();
$('fwfile').onchange=async()=>{
  const f=$('fwfile').files[0];$('fwfile').value='';if(!f)return;
  const b=new Uint8Array(await f.arrayBuffer()),v=fwVersionOf(b);
  if(!v||b.length>0x640000){shell.ask('Not a speedo file','That file is not software for the speedo.');return}
  if(await shell.ask('Install '+v+'?','From the file '+f.name+'. Do this on shore, with the speedo powered.','Install'))await fwInstall(b,v);
};
if(globalThis.shell)shell.on('p-fw',{show(){if(!fwBusy){shell.job('fw',null);if(!fwLatest)fwCheck()}}});
fwCheck();setInterval(()=>{if(!fwBusy)fwCheck()},3600000);
