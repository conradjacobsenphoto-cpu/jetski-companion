const SVC='8f1a0001-5c2e-4b7a-9d0e-3a6b7c8d9e10',CMD='8f1a0002-5c2e-4b7a-9d0e-3a6b7c8d9e10',MAP='8f1a0003-5c2e-4b7a-9d0e-3a6b7c8d9e10',STAT='8f1a0004-5c2e-4b7a-9d0e-3a6b7c8d9e10';
const W=233,H=233;const $=id=>document.getElementById(id);const enc=new TextEncoder();
let dev,cCmd,cMap,cStat,last=null,mapC=null,sending=false,chunk=500;
const log=s=>{$('log').textContent=(new Date().toLocaleTimeString()+' '+s+'\n'+$('log').textContent).slice(0,3000)};
function ui(on){document.querySelectorAll('button').forEach(b=>{if(b.id!=='bConn')b.disabled=!on});$('bConn').disabled=on}
async function send(o){if(!cCmd)return;await cCmd.writeValueWithResponse(enc.encode(JSON.stringify(o)))}

$('bConn').onclick=async()=>{
  if(!navigator.bluetooth){alert('This browser has no Web Bluetooth. Use Chrome on Android/desktop, or the Bluefy browser on iPhone.');return}
  try{
    dev=await navigator.bluetooth.requestDevice({filters:[{services:[SVC]}]});
    dev.addEventListener('gattserverdisconnected',()=>{$('st').textContent='Disconnected';ui(false)});
    $('st').textContent='Connecting…';
    const s=await dev.gatt.connect();const svc=await s.getPrimaryService(SVC);
    cCmd=await svc.getCharacteristic(CMD);cMap=await svc.getCharacteristic(MAP);cStat=await svc.getCharacteristic(STAT);
    cStat.addEventListener('characteristicvaluechanged',e=>onStatus(new TextDecoder().decode(e.target.value)));
    await cStat.startNotifications();   // encrypted -> phone asks for the PIN on first pairing
    $('st').innerHTML='<span class=ok>Connected to '+dev.name+'</span>';ui(true);log('connected');
  }catch(e){$('st').textContent='Failed: '+e.message;log(e.message)}
};
$('bDisc').onclick=()=>dev&&dev.gatt.disconnect();

function onStatus(txt){
  try{last=JSON.parse(txt)}catch(e){return}
  $('spd').textContent=(last.kmh*0.621371).toFixed(1)+' mph';$('sats').textContent=last.sats;
  $('pos').textContent=last.fix?last.lat.toFixed(5)+', '+last.lon.toFixed(5):'no fix';
  if($('auto').checked&&last.fix&&!sending&&needMap())sendMap().catch(e=>log('map: '+e.message));
}
function needMap(){if(!mapC||!last.map)return true;
  const dx=(last.lon-mapC.lon)*Math.cos(mapC.lat*Math.PI/180)*111320,dy=(last.lat-mapC.lat)*110540;
  return Math.hypot(dx,dy)>mapC.mpp*W*0.25||mapC.z!=+$('zoom').value}

// --- map rendering: OSM tiles -> 466 canvas -> 233 RGB565 ---------------------
function lon2x(lon,z){return(lon+180)/360*256*2**z}
function lat2y(lat,z){const r=lat*Math.PI/180;return(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*256*2**z}
function loadImg(src){return new Promise((ok,no)=>{const i=new Image();i.crossOrigin='anonymous';i.onload=()=>ok(i);i.onerror=()=>no(new Error('tile '+src));i.src=src})}
async function renderMap(lat,lon,z){
  const big=document.createElement('canvas');big.width=466;big.height=466;const g=big.getContext('2d');
  const px=lon2x(lon,z)-233,py=lat2y(lat,z)-233,tpl=$('tiles').value;
  const jobs=[];
  for(let tx=Math.floor(px/256);tx<=Math.floor((px+466)/256);tx++)for(let ty=Math.floor(py/256);ty<=Math.floor((py+466)/256);ty++){
    const url=tpl.replace('{z}',z).replace('{x}',((tx%2**z)+2**z)%2**z).replace('{y}',ty);
    jobs.push(loadImg(url).then(im=>g.drawImage(im,tx*256-px,ty*256-py)).catch(e=>log(e.message)));
  }
  await Promise.all(jobs);
  const p=$('prev').getContext('2d');p.imageSmoothingQuality='high';p.drawImage(big,0,0,W,H);
  return p.getImageData(0,0,W,H).data;
}
function toRGB565(d){const out=new Uint8Array(W*H*2);for(let i=0,j=0;i<d.length;i+=4,j+=2){
  const v=((d[i]&0xF8)<<8)|((d[i+1]&0xFC)<<3)|(d[i+2]>>3);out[j]=v&255;out[j+1]=v>>8}return out}

async function sendMap(show){
  if(!last||!last.fix){$('mapst').textContent='Need a GPS fix on the speedo first';return}
  sending=true;const t0=performance.now();
  try{
    const z=+$('zoom').value,lat=last.lat,lon=last.lon;
    const mpp466=156543.03392*Math.cos(lat*Math.PI/180)/2**z;
    const px=toRGB565(await renderMap(lat,lon,z));
    await send({t:'map',w:W,h:H,lat,lon,mpp:mpp466*2,len:px.length});
    let off=0;
    while(off<px.length){
      const n=Math.min(chunk-4,px.length-off);const pkt=new Uint8Array(n+4);
      new DataView(pkt.buffer).setUint32(0,off,true);pkt.set(px.subarray(off,off+n),4);
      try{await cMap.writeValueWithoutResponse(pkt);off+=n}
      catch(e){if(chunk>20){chunk=chunk>240?240:(chunk>180?180:20);log('chunk -> '+chunk)}else throw e}
      if((off/(chunk-4)|0)%40==0)$('mapst').textContent='Sending '+Math.round(off*100/px.length)+'%';
    }
    await send({t:'map_end',show:!!show});
    mapC={lat,lon,mpp:mpp466*2,z};
    $('mapst').textContent='Map sent in '+((performance.now()-t0)/1000).toFixed(1)+' s ('+chunk+' B packets)';
  }finally{sending=false}
}
$('bMap').onclick=()=>sendMap(true).catch(e=>log(e.message));
$('bShow').onclick=()=>send({t:'page',n:3});

$('bNotif').onclick=()=>send({t:'notif',app:$('nApp').value,title:$('nTitle').value,body:$('nBody').value});
$('bHere').onclick=()=>navigator.geolocation.getCurrentPosition(p=>{$('wLat').value=p.coords.latitude.toFixed(6);$('wLon').value=p.coords.longitude.toFixed(6)},e=>alert(e.message),{enableHighAccuracy:true});
$('bWpt').onclick=()=>send({t:'wpt',name:$('wName').value.slice(0,15).toUpperCase(),lat:+$('wLat').value,lon:+$('wLon').value});
$('bWclr').onclick=()=>send({t:'wpt_clear'});
$('bReset').onclick=()=>send({t:'trip_reset'});
document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>send({t:'page',n:+b.dataset.page}));
