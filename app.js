const W=233,H=233;const $=id=>document.getElementById(id);const enc=new TextEncoder();
let last=null,sending=false,chunk=500,mapWait=null,lastAuto=0;
const log=s=>{$('log').textContent=(new Date().toLocaleTimeString()+' '+s+'\n'+$('log').textContent).slice(0,3000)};
const store={get:(k,d)=>{try{const v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return d}},set:(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};

// ---- BLE ----------------------------------------------------------------------
// Web Bluetooth allows one GATT operation at a time, so every write goes through this queue.
let q=Promise.resolve();
function gatt(fn){const p=q.then(()=>fn());q=p.catch(()=>{});return p}
async function send(o){if(!link.connected)return;return gatt(()=>link.write('cmd',enc.encode(JSON.stringify(o))))}
const conn=()=>link.connected;
function ui(on){document.querySelectorAll('button[disabled],button[data-page],#bDisc,#bWpt,#bWclr,#bShow,#bNotif,#bReset').forEach(b=>{if(b.id!=='bConn')b.disabled=!on});$('bConn').disabled=on}

let linkUp=false,wantLink=false;
link.onText=t=>onStatus(t);
link.onDown=()=>{linkUp=false;if(globalThis.drag)globalThis.drag.gone();$('st').textContent=wantLink&&isApp?link.name+' is off or out of range. Reconnecting when it is back…':'Disconnected';ui(false);fwDraw();if(wantLink&&isApp&&!fwBusy)relink()};
async function openLink(ms){
  await link.open(ms);linkUp=true;wantLink=true;
  $('st').innerHTML='<span class=ok>Connected to <b></b></span>';$('st').querySelector('b').textContent=link.name;ui(true);fwDraw();log('connected');
  await send({t:'get'});              // speedo answers with its colours + saved waypoint
  fwAsk();
}
let relinking=false,search=0;         // a newer search replaces the one before
async function relink(){              // app only: keep trying while the speedo is off
  if(!link.known())return;const me=++search;relinking=true;
  try{while(me===search&&wantLink&&!link.connected&&!fwBusy){try{await openLink(3600000)}catch(e){if(me===search)await sleep(3000)}}}finally{if(me===search)relinking=false}
}
// App only: go over to another jet ski from the list (null = none left). Nothing of the old one may stay on screen.
async function useSpeedo(d,first){    // first = just being added: try once, and report if it fails
  if(fwBusy)throw new Error('Wait until the firmware update is finished.');
  wantLink=false;search++;relinking=false;linkUp=false;
  await link.use(d);
  if(globalThis.drag)globalThis.drag.gone();
  q=Promise.resolve();last=null;lastAuto=0;fwDevice=null;chunk=500;
  if(mapWait)mapWait({ok:false,msg:'you switched to another jet ski'});
  setDeviceWpt(null);
  if(meMk){map.removeLayer(meMk);meMk=null}
  if(devMapRect){map.removeLayer(devMapRect);devMapRect=null}
  drawArea();['spd','sats','pos'].forEach(i=>$(i).textContent='-');
  fwSay(FW_HINT,0);ui(false);fwDraw();
  if(!d){$('st').textContent='No jet ski yet. Tap Connect to add one.';return}
  if(first){$('st').textContent='Connecting to '+link.name+'…';return openLink(20000)}
  wantLink=true;$('st').textContent='Looking for '+link.name+'…';relink();
}
$('bConn').onclick=async()=>{
  if(isApp&&!link.known()){skisPage(true);return}
  if(relinking){$('st').textContent='Still looking for '+link.name+'. Is it switched on and nearby?';return}
  let to;
  try{
    wantLink=false;
    if(!isApp)await link.pick();
    to=link.dev;
    $('st').textContent='Connecting…';await openLink();
  }catch(e){if(to&&to!==link.dev)return;$('st').textContent='Failed: '+e.message;log(e.message)}
};
$('bDisc').onclick=()=>{wantLink=false;link.close()};

function onStatus(txt){
  let j;try{j=JSON.parse(txt)}catch(e){return}
  if(j.theme){Object.assign(TH,j.theme);store.set('theme',TH);syncSliders();drawPreview();if(j.fw){log('speedo firmware '+j.fw);fwOnDevice(j.fw)}}
  if(j.drag||j.dl||j.dg){if(globalThis.drag)globalThis.drag.message(j);return}   // app/drag.js
  if(j.ota){log('update: '+j.ota.st+(j.ota.msg?' '+j.ota.msg:''));otaMessage(j.ota);return}
  if(j.mapres){if(mapWait)mapWait(j.mapres);else log('speedo: '+j.mapres.msg);return}
  if(j.theme||j.wpt!==undefined){setDeviceWpt(j.wpt||null);if(j.mapc){log('speedo has a '+j.mapc.w+' px map');showDeviceMap(+j.mapc.lat,+j.mapc.lon,+j.mapc.mpp,+j.mapc.w)}return}
  last=j;
  $('spd').textContent=(last.kmh*0.621371).toFixed(1)+' mph';$('sats').textContent=last.sats;
  $('pos').textContent=last.fix?last.lat.toFixed(5)+', '+last.lon.toFixed(5):'no fix';
  if(last.fix){
    const ll=[last.lat,last.lon];
    if(!meMk)meMk=L.circleMarker(ll,{radius:8,color:'#fff',weight:3,fillColor:'#1e78ff',fillOpacity:1}).addTo(map).bindTooltip('Speedo');
    else meMk.setLatLng(ll);
    if($('follow').checked&&$('marea').value==='follow')map.panTo(ll,{animate:false});
    if($('marea').value==='follow')drawArea();
    tideMaybe(last.lat,last.lon);
  }
  if($('auto').checked&&!sending&&!fwBusy&&!(globalThis.drag&&globalThis.drag.busy())&&needMap()&&Date.now()-lastAuto>120000){lastAuto=Date.now();sendMap(false).catch(e=>mapFail(e))}
}

// ---- Chart (Leaflet) -------------------------------------------------------------
const NOAA='https://gis.charttools.noaa.gov/arcgis/rest/services/MCS/NOAAChartDisplay/MapServer/exts/MaritimeChartService/WMSServer';
const NOAA_LAYERS='0,1,2,3,4,5,6,7,8,9,10,11,12';
const TILES={ocean:{url:'https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}',max:16,attr:'Esri, GEBCO, NOAA'},
             osm:{url:'https://tile.openstreetmap.org/{z}/{x}/{y}.png',max:19,attr:'© OpenStreetMap contributors'}};
const SEAMARK='https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png';
const noaaParams=()=>JSON.stringify({ECDISParameters:{version:'10.6',DynamicParameters:{Parameter:[{name:'DisplayDepthUnits',value:+$('dunits').value},{name:'DisplayCategory',value:'1,2,4'}]}}});

const prefs=store.get('prefs',{});
['src','dunits','zoom','msize','marea'].forEach(k=>{if(prefs[k])$(k).value=prefs[k]});
['seamarks','follow','auto'].forEach(k=>{if(prefs[k]!==undefined)$(k).checked=prefs[k]});
function savePrefs(){const p={};['src','dunits','zoom','msize','marea'].forEach(k=>p[k]=$(k).value);['seamarks','follow','auto'].forEach(k=>p[k]=$(k).checked);store.set('prefs',p)}

const map=L.map('map').setView(store.get('view',[37.8,-122.4]),store.get('viewZ',13));
map.on('moveend',()=>{const c=map.getCenter();store.set('view',[c.lat,c.lng]);store.set('viewZ',map.getZoom());if(!(last&&last.fix))tideMaybe(c.lat,c.lng)});
map.on('dragstart',()=>{if($('follow').checked){$('follow').checked=false;savePrefs()}});
let base=null,marks=null,meMk=null,devWptMk=null,pinMk=null;
function setBase(){
  if(base)map.removeLayer(base);
  const k=$('src').value;
  base=k==='noaa'
    ?L.tileLayer.wms(NOAA,{layers:NOAA_LAYERS,format:'image/png',transparent:false,version:'1.3.0',DisplayParams:noaaParams(),maxZoom:18,attribution:'NOAA ENC®'})
    :L.tileLayer(TILES[k].url,{maxNativeZoom:TILES[k].max,maxZoom:18,attribution:TILES[k].attr});
  base.addTo(map);base.bringToBack();
}
function setMarks(){
  if(marks){map.removeLayer(marks);marks=null}
  if($('seamarks').checked)marks=L.tileLayer(SEAMARK,{maxZoom:18,attribution:'OpenSeaMap'}).addTo(map);
}
setBase();setMarks();
$('src').onchange=$('dunits').onchange=()=>{setBase();savePrefs()};
$('seamarks').onchange=()=>{setMarks();savePrefs()};
$('follow').onchange=$('auto').onchange=savePrefs;

// ---- Waypoints -------------------------------------------------------------------
const green=L.divIcon({className:'',html:'<div style="width:18px;height:18px;border-radius:50%;background:#28e65a;border:3px solid #fff;box-shadow:0 0 4px #000"></div>',iconSize:[18,18],iconAnchor:[9,9]});
const orange=L.divIcon({className:'',html:'<div style="width:18px;height:18px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#ff9600;border:3px solid #fff;box-shadow:0 0 4px #000"></div>',iconSize:[18,18],iconAnchor:[9,18]});
function setPin(lat,lon){
  $('wLat').value=(+lat).toFixed(6);$('wLon').value=(+lon).toFixed(6);
  if(!pinMk)pinMk=L.marker([lat,lon],{icon:orange,draggable:true}).addTo(map).on('dragend',e=>{const p=e.target.getLatLng();setPin(p.lat,p.lng)});
  else pinMk.setLatLng([lat,lon]);
}
function setDeviceWpt(w){
  if(devWptMk){map.removeLayer(devWptMk);devWptMk=null}
  if(w)devWptMk=L.marker([+w.lat,+w.lon],{icon:green}).addTo(map).bindTooltip('On speedo: '+w.name,{permanent:true,direction:'top',offset:[0,-10]});
}
map.on('click',e=>setPin(e.latlng.lat,e.latlng.lng));
$('wLat').onchange=$('wLon').onchange=()=>{const a=+$('wLat').value,b=+$('wLon').value;if(a&&b){setPin(a,b);map.panTo([a,b])}};
const wptName=()=>($('wName').value||'WPT').slice(0,15).toUpperCase();
$('bWpt').onclick=async()=>{
  const lat=+$('wLat').value,lon=+$('wLon').value;
  if(!lat||!lon){alert('Tap the map (or type a lat/lon) first');return}
  const w={t:'wpt',name:wptName(),lat,lon};
  await send(w);setDeviceWpt(w);log('waypoint '+w.name+' sent');
};
$('bWclr').onclick=async()=>{await send({t:'wpt_clear'});setDeviceWpt(null)};
$('bHere').onclick=()=>navigator.geolocation.getCurrentPosition(p=>{setPin(p.coords.latitude,p.coords.longitude);map.panTo([p.coords.latitude,p.coords.longitude])},e=>alert(e.message),{enableHighAccuracy:true});
let wlist=store.get('wpts',[]);
function drawList(){
  $('wlist').innerHTML='';
  wlist.forEach((w,i)=>{
    const d=document.createElement('div');d.className='w';
    d.innerHTML='<span><b></b> <small></small></span><button>Show</button><button>Send</button><button>✕</button>';
    d.querySelector('b').textContent=w.name;d.querySelector('small').textContent=w.lat.toFixed(4)+', '+w.lon.toFixed(4);
    const [bs,bg,bx]=d.querySelectorAll('button');
    bs.onclick=()=>{$('wName').value=w.name;setPin(w.lat,w.lon);$('follow').checked=false;map.setView([w.lat,w.lon],Math.max(map.getZoom(),14))};
    bg.onclick=async()=>{if(!conn()){alert('Connect to the speedo first');return}await send({t:'wpt',...w});setDeviceWpt(w);log('waypoint '+w.name+' sent')};
    bx.onclick=()=>{wlist.splice(i,1);store.set('wpts',wlist);drawList()};
    $('wlist').appendChild(d);
  });
}
$('bSave').onclick=()=>{const lat=+$('wLat').value,lon=+$('wLon').value;if(!lat||!lon)return;wlist.push({name:wptName(),lat,lon});store.set('wpts',wlist);drawList()};
drawList();

// ---- Tide (NOAA CO-OPS) ----------------------------------------------------------
// Chart soundings are referenced to MLLW; NOAA tide predictions use the same datum.
let tideSt=null,tideHL=null,tideLast=0,tidePos=null;
const ymd=d=>d.toISOString().slice(0,10).replace(/-/g,'');
async function tideMaybe(lat,lon){
  if(tidePos&&Date.now()-tideLast<60000)return;
  const moved=!tidePos||Math.hypot(lat-tidePos[0],lon-tidePos[1])>0.15;
  tidePos=[lat,lon];tideLast=Date.now();
  try{
    if(moved||!tideSt){
      const r=await fetch(`https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/tidepredstations.json?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}&radius=50`).then(r=>r.json());
      tideSt=(r.stationList||[])[0]||null;tideHL=null;
      if(!tideSt){$('tide').textContent='Tide: no NOAA station within 50 miles (US waters only).';return}
    }
    if(!tideHL||tideHL.until<Date.now()){
      const b=new Date(Date.now()-86400000);
      const u=`https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=predictions&station=${tideSt.stationId}&begin_date=${ymd(b)}&range=72&datum=MLLW&units=english&time_zone=gmt&interval=hilo&format=json&application=jetski_speedo`;
      const p=(await fetch(u).then(r=>r.json())).predictions||[];
      tideHL={pts:p.map(x=>({t:Date.parse(x.t.replace(' ','T')+'Z'),v:+x.v,k:x.type})),until:Date.now()+6*3600000};
    }
    showTide();
  }catch(e){$('tide').textContent='Tide: '+e.message}
}
function tideNow(){
  const p=tideHL&&tideHL.pts,n=Date.now();if(!p)return null;
  for(let i=0;i<p.length-1;i++)if(p[i].t<=n&&n<p[i+1].t){
    const f=(n-p[i].t)/(p[i+1].t-p[i].t);   // cosine between high and low water
    return {v:p[i].v+(p[i+1].v-p[i].v)*(1-Math.cos(Math.PI*f))/2,next:p[i+1]};
  }
  return null;
}
function showTide(){
  const t=tideNow();if(!t){$('tide').textContent='Tide: no prediction for now';return}
  const m=+$('dunits').value,cv=m===0?0.3048:(m===2?1/6:1),un=m===0?'m':(m===2?'fm':'ft');
  const nx=new Date(t.next.t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  $('tide').innerHTML=`Tide now <b>${t.v>=0?'+':''}${(t.v*cv).toFixed(1)} ${un}</b> above chart depths · ${t.next.k==='H'?'high':'low'} ${(t.next.v*cv).toFixed(1)} ${un} at ${nx}<br><small></small>`;
  $('tide').querySelector('small').textContent=tideSt.name+' ('+tideSt.distance.toFixed(1)+' mi away)';
  if(conn())send({t:'tide',ft:+t.v.toFixed(2)}).catch(()=>{});
}
setInterval(()=>{if(tideHL)showTide()},5*60000);
map.whenReady(()=>{const c=map.getCenter();tideMaybe(c.lat,c.lng)});

// ---- Map for the speedo ------------------------------------------------------------
// One big chart (PNG, 64-colour palette) is stored on the speedo, which scrolls it with
// its GPS. Every packet is acknowledged (write with response) and the speedo reports
// whether the whole file arrived and decoded.
// Map pixel = web-map zoom (z-1) pixel; the speedo shows each map pixel as 2x2.
function needMap(){
  if(!last||!conn()||$('marea').value!=='follow')return false;   // a picked area is never replaced automatically
  if(!last.map)return true;                              // speedo has no map at all
  return last.fix&&last.edge!==undefined&&(+last.edge<0||+last.edge<0.15);  // off the map / near the edge
}
// Outlines on the chart: what will be sent (dashed orange) and what the speedo has (green).
let areaRect=null,devMapRect=null;
function boundsFor(lat,lon,zz,N){
  const p=map.project(L.latLng(lat,lon),zz);
  return L.latLngBounds(map.unproject(p.subtract([N/2,N/2]),zz),map.unproject(p.add([N/2,N/2]),zz));
}
function areaCentre(){
  if($('marea').value==='pick'){const c=map.getCenter();return {lat:c.lat,lon:c.lng,from:'the area you picked'}}
  if(last&&last.fix)return {lat:last.lat,lon:last.lon,from:'speedo GPS'};
  return null;
}
function drawArea(){
  const c=areaCentre();
  if(!c){if(areaRect){map.removeLayer(areaRect);areaRect=null}return}
  const b=boundsFor(c.lat,c.lon,+$('zoom').value-1,+$('msize').value);
  if(!areaRect)areaRect=L.rectangle(b,{color:'#ff9600',weight:2,fill:false,dashArray:'8 6',interactive:false}).addTo(map);
  else areaRect.setBounds(b);
}
function showDeviceMap(lat,lon,mpp,N){
  if(!(mpp>0))return;
  const zz=Math.log2(156543.03392*Math.cos(lat*Math.PI/180)/mpp);
  const b=boundsFor(lat,lon,zz,N);
  if(!devMapRect)devMapRect=L.rectangle(b,{color:'#28e65a',weight:2,fillOpacity:.05,interactive:false}).addTo(map);
  else devMapRect.setBounds(b);
}
function areaMode(){
  const pick=$('marea').value==='pick';
  $('autoRow').style.display=pick?'none':'';
  if(pick&&$('follow').checked)$('follow').checked=false;
  $('bMap').textContent=pick?'Send this area to speedo':'Send map to speedo';
  drawArea();
}
map.on('move',()=>{if($('marea').value==='pick')drawArea()});
$('marea').onchange=()=>{savePrefs();areaMode()};
$('zoom').onchange=$('msize').onchange=()=>{savePrefs();drawArea()};
setTimeout(areaMode,0);

const lon2x=(lon,z)=>(lon+180)/360*256*2**z;
const lat2y=(lat,z)=>{const r=lat*Math.PI/180;return(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*256*2**z};
function loadImg(src){return new Promise((ok,no)=>{const i=new Image();i.crossOrigin='anonymous';i.onload=()=>ok(i);i.onerror=()=>no(new Error('could not load '+src.split('?')[0]));i.src=src})}
async function drawTiles(g,tpl,lat,lon,z,maxNative,N){
  const zz=Math.min(z,maxNative||z),s=2**(z-zz);           // overzoom by scaling
  const px=lon2x(lon,z)-N/2,py=lat2y(lat,z)-N/2,ts=256*s,jobs=[];
  for(let tx=Math.floor(px/ts);tx<=Math.floor((px+N)/ts);tx++)for(let ty=Math.floor(py/ts);ty<=Math.floor((py+N)/ts);ty++){
    const n=2**zz,url=tpl.replace('{z}',zz).replace('{x}',((tx%n)+n)%n).replace('{y}',ty);
    jobs.push(loadImg(url).then(im=>g.drawImage(im,tx*ts-px,ty*ts-py,ts,ts)).catch(e=>log(e.message)));
  }
  await Promise.all(jobs);
}
async function renderChart(lat,lon,z,N){
  const c=document.createElement('canvas');c.width=c.height=N;const g=c.getContext('2d'),zz=z-1,k=$('src').value;
  g.fillStyle='#000';g.fillRect(0,0,N,N);
  if(k==='noaa'){
    const R=6378137,mx=lon*Math.PI/180*R,my=R*Math.log(Math.tan(Math.PI/4+lat*Math.PI/360));
    const h=N/2*(2*Math.PI*R/256/2**zz);
    const u=NOAA+'?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS='+NOAA_LAYERS+'&STYLES=&CRS=EPSG:3857&BBOX='+[mx-h,my-h,mx+h,my+h].map(v=>v.toFixed(1)).join(',')+
            '&WIDTH='+N+'&HEIGHT='+N+'&FORMAT=image/png&TRANSPARENT=FALSE&DisplayParams='+encodeURIComponent(noaaParams());
    g.drawImage(await loadImg(u),0,0);
  }else await drawTiles(g,TILES[k].url,lat,lon,zz,TILES[k].max,N);
  if($('seamarks').checked)await drawTiles(g,SEAMARK,lat,lon,zz,18,N);
  // preview: whole chart + the area one screen shows (466 screen px = 233 map px)
  const p=$('prev'),pg=p.getContext('2d'),S=p.width;pg.imageSmoothingQuality='high';pg.drawImage(c,0,0,S,S);
  pg.strokeStyle='#ff9600';pg.lineWidth=2;pg.beginPath();pg.arc(S/2,S/2,S*116.5/N,0,7);pg.stroke();
  return g.getImageData(0,0,N,N);
}
const phonePos=()=>new Promise(ok=>navigator.geolocation?navigator.geolocation.getCurrentPosition(p=>ok([p.coords.latitude,p.coords.longitude]),()=>ok(null),{enableHighAccuracy:true,timeout:8000}):ok(null));
const bar=f=>$('mapbar').style.width=Math.round(f*100)+'%';
function mapFail(e){log('map: '+e.message);$('mapst').textContent='Map failed: '+e.message;bar(0)}

async function sendMap(show){
  if(sending||fwBusy)return;
  chunk=Math.min(chunk,link.packet);
  sending=true;const t0=performance.now(),to=link.dev;bar(0);
  const same=()=>{if(link.dev!==to)throw new Error('you switched to another jet ski')};
  try{
    let lat,lon,from;
    const ac=areaCentre();
    if(ac){({lat,lon,from}=ac)}
    else{
      $('mapst').textContent='Speedo has no GPS fix, using your phone\'s location…';
      const p=await phonePos();
      if(p){[lat,lon]=p;from='your phone\'s location'}else{const c=map.getCenter();lat=c.lat;lon=c.lng;from='the chart above'}
    }
    const z=+$('zoom').value,N=+$('msize').value,mpp=156543.03392*Math.cos(lat*Math.PI/180)/2**(z-1);
    $('mapst').textContent='Drawing chart around '+from+'…';
    const img=await renderChart(lat,lon,z,N);
    const png=new Uint8Array(UPNG.encode([img.data.buffer],N,N,64));
    const km=(N*mpp/1000).toFixed(1);
    if(!conn()){$('mapst').textContent='Preview only: '+km+' km across, '+Math.round(png.length/1024)+' KB. Connect to send it.';return}
    same();
    await send({t:'map',fmt:'png',len:png.length,lat,lon,mpp});
    let off=0,n0=0,tl=performance.now();
    while(off<png.length){
      const n=Math.min(chunk-4,png.length-off);const pkt=new Uint8Array(n+4);
      new DataView(pkt.buffer).setUint32(0,off,true);pkt.set(png.subarray(off,off+n),4);
      same();
      try{await gatt(()=>link.write('map',pkt));off+=n}
      catch(e){same();if(!conn())throw new Error('Bluetooth disconnected');if(chunk>100){chunk=chunk>240?240:(chunk>180?180:100);log('packet size -> '+chunk)}else throw e}
      if(++n0%8==0||off>=png.length){bar(off/png.length);
        const kbs=off/1024/((performance.now()-tl)/1000);
        $('mapst').textContent='Sending '+Math.round(off/1024)+' of '+Math.round(png.length/1024)+' KB ('+kbs.toFixed(1)+' KB/s)…'}
    }
    const res=new Promise(ok=>{mapWait=ok;setTimeout(()=>ok({ok:false,msg:'no answer from the speedo'}),20000)});
    await send({t:'map_end',show:!!show});
    const r=await res;mapWait=null;
    if(!r.ok)throw new Error('speedo says: '+r.msg);
    $('mapst').textContent='✓ Speedo: '+r.msg+'. '+km+' km across, centred on '+from+', '+((performance.now()-t0)/1000).toFixed(0)+' s total.';
    log('map ok: '+r.msg);
    showDeviceMap(lat,lon,mpp,N);
  }finally{sending=false;mapWait=null}
}
$('bMap').onclick=()=>sendMap(true).catch(e=>mapFail(e));
$('bShow').onclick=()=>send({t:'page',n:3});

// ---- Colours ---------------------------------------------------------------------
const TH=Object.assign({bg:'#000000',logo:'#ffd200',compass:'#00d2ff',speed:'#ffffff',wpt:'#28e65a'},store.get('theme',{}));
let tsel='logo',tTimer=null;
function hex2hsl(h){let r=parseInt(h.slice(1,3),16)/255,g=parseInt(h.slice(3,5),16)/255,b=parseInt(h.slice(5,7),16)/255;
  const mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx+mn)/2;let hh=0,s=0;
  if(mx!==mn){const d=mx-mn;s=l>.5?d/(2-mx-mn):d/(mx+mn);hh=mx===r?(g-b)/d+(g<b?6:0):mx===g?(b-r)/d+2:(r-g)/d+4;hh*=60}
  return [Math.round(hh),Math.round(s*100),Math.round(l*100)]}
function hsl2hex(h,s,l){s/=100;l/=100;const k=n=>(n+h/30)%12,a=s*Math.min(l,1-l),f=n=>l-a*Math.max(-1,Math.min(k(n)-3,9-k(n),1));
  return '#'+[f(0),f(8),f(4)].map(x=>Math.round(x*255).toString(16).padStart(2,'0')).join('')}
function syncSliders(){const [h,s,l]=hex2hsl(TH[tsel]);$('tH').value=h;$('tS').value=s;$('tL').value=l;$('tHex').value=TH[tsel];
  $('tH').style.background=`linear-gradient(90deg,${[0,60,120,180,240,300,360].map(x=>hsl2hex(x,100,50)).join(',')})`}
function setColour(hex){TH[tsel]=hex.toLowerCase();$('tHex').value=TH[tsel];drawPreview();store.set('theme',TH);
  clearTimeout(tTimer);tTimer=setTimeout(()=>{if(conn())send({t:'theme',...TH}).catch(e=>log(e.message))},120)}
['tH','tS','tL'].forEach(id=>$(id).oninput=()=>setColour(hsl2hex(+$('tH').value,+$('tS').value,+$('tL').value)));
$('tHex').oninput=()=>{setColour($('tHex').value);syncSliders()};
document.querySelectorAll('.chips button').forEach(b=>b.onclick=()=>{document.querySelectorAll('.chips button').forEach(x=>x.classList.remove('on'));b.classList.add('on');tsel=b.dataset.t;syncSliders()});
['#ffd200','#ffffff','#000000','#28e65a','#00d2ff','#ff3b3b','#ff7a00','#b44dff','#0a1a3a','#1b1b1b'].forEach(c=>{
  const i=document.createElement('i');i.style.background=c;i.onclick=()=>{setColour(c);syncSliders()};$('swatches').appendChild(i)});
function drawPreview(){
  const c=$('tprev'),g=c.getContext('2d'),S=c.width,cx=S/2,R=S/2-2,k=S/466;
  g.clearRect(0,0,S,S);g.fillStyle=TH.bg;g.beginPath();g.arc(cx,cx,R,0,7);g.fill();
  const dim=TH.compass+'88';
  for(let b=0;b<360;b+=10){const a=(b-20-90)*Math.PI/180,mj=b%30==0,r1=R-2*k,r2=R-(mj?20:11)*k;
    g.strokeStyle=mj?TH.compass:dim;g.lineWidth=mj?2:1;g.beginPath();g.moveTo(cx+r1*Math.cos(a),cx+r1*Math.sin(a));g.lineTo(cx+r2*Math.cos(a),cx+r2*Math.sin(a));g.stroke();
    if(b%90==0){const L='NESW'[b/90],rr=R-36*k;g.fillStyle=b?TH.compass:'#ff1e1e';g.font=`bold ${18*k*1.3}px system-ui`;g.textAlign='center';g.textBaseline='middle';g.fillText(L,cx+rr*Math.cos(a),cx+rr*Math.sin(a))}}
  g.fillStyle='#ff9600';g.beginPath();g.moveTo(cx,24*k+2);g.lineTo(cx-10*k,3);g.lineTo(cx+10*k,3);g.fill();
  g.textAlign='center';g.textBaseline='middle';
  g.fillStyle=TH.compass;g.font=`bold ${18*k*1.3}px system-ui`;g.fillText('020 N',cx,cx-135*k);
  g.fillStyle=TH.speed;g.font=`bold ${170*k}px system-ui`;g.fillText('42',cx,cx-12*k);
  g.fillStyle=dim;g.font=`bold ${14*k*1.3}px system-ui`;g.fillText('MPH',cx,cx+98*k);
  g.fillStyle=TH.wpt;g.font=`bold ${18*k*1.3}px system-ui`;g.fillText('RAMP 1.24 mi',cx,cx+124*k);
  g.fillStyle=TH.logo;g.font=`900 italic ${26*k*1.3}px system-ui`;g.fillText('SEA-DOO',cx,cx+150*k);
  // the waypoint marker on the ring
  const wa=(55-20-90)*Math.PI/180;g.fillStyle=TH.wpt;g.beginPath();g.moveTo(cx+(R-34*k)*Math.cos(wa),cx+(R-34*k)*Math.sin(wa));
  g.lineTo(cx+R*Math.cos(wa+.09),cx+R*Math.sin(wa+.09));g.lineTo(cx+R*Math.cos(wa-.09),cx+R*Math.sin(wa-.09));g.fill();
}
syncSliders();drawPreview();

// ---- Notifications + quick controls -----------------------------------------------
$('bNotif').onclick=()=>send({t:'notif',app:$('nApp').value,title:$('nTitle').value,body:$('nBody').value});
$('bReset').onclick=()=>send({t:'trip_reset'});
$('bWifi').onclick=()=>send({t:'wifi_show'});
document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>send({t:'page',n:+b.dataset.page}));
if(isApp&&link.known()){wantLink=true;$('st').textContent='Looking for '+link.name+'…';setTimeout(relink,300)}
else if(isApp)$('st').textContent='No jet ski yet. Tap Connect to add one.';
