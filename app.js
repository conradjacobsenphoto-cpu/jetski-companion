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
let dial=null,dialName='';               // the calm theme's speed page: 0 the bar, 1 the 1996 dial; null = not known, or software older than 0.7.6
let look=null;                        // the theme the speedo has now (0 Calm, 1 Neon '89); null = not known, or its software is older than 0.7.0
function ui(on){document.querySelectorAll('button[data-link]').forEach(b=>b.disabled=!on)}   // everything that needs the speedo
// What the top of the Ride page says. ok | wait (looking, connecting) | off | err | none (app: no jet ski yet)
function setSt(kind,text){
  document.body.dataset.link=kind;lookDraw();$('st').textContent=text;$('connst').textContent=(kind==='ok'?'Connected to '+(link.name||'the speedo'):text)+(/[.…]$/.test(text)&&kind!=='ok'?'':'.');
  $('skiName').textContent=link.known()?link.name:isApp?'No jet ski yet':'JetSki Speedo';
  $('connText').textContent=isApp&&!link.known()?'Add a jet ski':kind==='err'?'Try again':'Connect';
  $('intro').hidden=!(kind==='none'||!isApp&&!link.known()||!isApp&&kind==='err');
  if(kind!=='ok'){$('spd').textContent=$('sats').textContent=$('pos').textContent=$('rTide').textContent='–';pageOn(-1)}
  if(isApp){document.documentElement.style.setProperty('--ski',link.dev&&link.dev.color||'#ffd21a');$('setSkis').textContent=link.skis.length?link.skis.map(k=>k.name).join(', '):'Add your first one'}
}
const pageOn=n=>document.querySelectorAll('[data-page].on,.pages [data-page="'+n+'"]').forEach(b=>b.classList.toggle('on',+b.dataset.page===n));

let linkUp=false,wantLink=false;
link.onText=t=>onStatus(t);
link.onDown=()=>{linkUp=false;if(globalThis.drag)globalThis.drag.gone();if(globalThis.rides)globalThis.rides.gone();linkLost()};
function linkLost(){ui(false);fwDraw();
  if(fwBusy)setSt('wait','Updating…');
  else if(wantLink&&isApp){setSt('wait','Off or out of range. Reconnects by itself.');relink()}else setSt('off','Disconnected')}
async function openLink(ms){
  await link.open(ms);linkUp=true;wantLink=true;
  setSt('ok','Connected');ui(true);fwDraw();log('connected');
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
  if(globalThis.rides)globalThis.rides.gone();
  trailClear();
  q=Promise.resolve();last=null;lastAuto=0;fwDevice=null;chunk=500;look=dial=null;
  if(mapWait)mapWait({ok:false,msg:'you switched to another jet ski'});
  setDeviceWpt(null);
  if(meMk){map.removeLayer(meMk);meMk=null}
  if(devMapRect){map.removeLayer(devMapRect);devMapRect=null}
  drawArea();shell.job('map',null);shell.job('fw',null);
  fwSay('',0);ui(false);fwDraw();
  if(!d){setSt('none','Not set up yet');return}
  if(first){setSt('wait','Connecting…');return openLink(20000)}
  wantLink=true;setSt('wait','Looking for it…');relink();
}
$('bConn').onclick=async()=>{
  if(isApp&&!link.known()){skisPage(true);return}
  if(relinking)return;
  let to;
  try{
    wantLink=false;
    if(!isApp)await link.pick();
    to=link.dev;
    setSt('wait','Connecting…');await openLink();
  }catch(e){if(to&&to!==link.dev)return;setSt('err','That did not work: '+e.message);log(e.message)}
};
$('bDisc').onclick=()=>{if(fwBusy)return shell.ask('One moment','Wait until the speedo update is finished.');wantLink=false;link.close()};

function onStatus(txt){
  let j;try{j=JSON.parse(txt)}catch(e){return}
  if(j.dial!==undefined){dial=+j.dial;dialName=j.name||'';if(document.activeElement!==$('dialName'))$('dialName').value=dialName;lookDraw();return}
  if(j.theme){look=j.look===undefined?null:+j.look;Object.assign(TH,j.theme);store.set('theme',TH);syncSliders();drawPreview();if(j.fw){log('speedo firmware '+j.fw);fwOnDevice(j.fw)}lookDraw()}
  if(j.drag||j.dl||j.dg){if(globalThis.drag)globalThis.drag.message(j);return}   // app/drag.js
  if(j.rl||j.rg){if(globalThis.rides)globalThis.rides.message(j);return}                // app/rides.js
  if(j.ota){log('update: '+j.ota.st+(j.ota.msg?' '+j.ota.msg:''));otaMessage(j.ota);return}
  if(j.mapres){if(mapWait)mapWait(j.mapres);else log('speedo: '+j.mapres.msg);return}
  if(j.theme||j.wpt!==undefined){setDeviceWpt(j.wpt||null);if(j.mapc){log('speedo has a '+j.mapc.w+' px map');showDeviceMap(+j.mapc.lat,+j.mapc.lon,+j.mapc.mpp,+j.mapc.w)}return}
  last=j;
  $('spd').textContent=Math.round(last.kmh*0.621371);$('sats').textContent=last.sats;pageOn(last.page);
  $('pos').textContent=last.fix?last.lat.toFixed(5)+', '+last.lon.toFixed(5):'no GPS signal yet';
  if(last.fix){
    const ll=[last.lat,last.lon];
    if(!meMk)meMk=L.circleMarker(ll,{radius:8,color:'#fff',weight:3,fillColor:'#1e78ff',fillOpacity:1}).addTo(map).bindTooltip('Speedo');
    else meMk.setLatLng(ll);
    if($('follow').checked&&$('marea').value==='follow')map.panTo(ll,{animate:false});
    if($('marea').value==='follow')drawArea();
    tideMaybe(last.lat,last.lon);
    trailAdd(last.lat,last.lon,last.kmh,last.rd);
  }
  if(last.bc!==undefined&&!!last.bc!==crumbs&&Date.now()-crumbAt>2500)setCrumbs(!!last.bc);     // switched on the speedo
  if(globalThis.rides)globalThis.rides.status(last);
  $('rTide').textContent=last.fix&&tideShort||'–';
  if($('auto').checked&&!sending&&!fwBusy&&!(globalThis.drag&&globalThis.drag.busy())&&needMap()&&Date.now()-lastAuto>120000){lastAuto=Date.now();sendMap(false).catch(e=>mapFail(e,true))}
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

const map=L.map('map',{zoomControl:false}).setView(store.get('view',[37.8,-122.4]),store.get('viewZ',13));
map.on('moveend',()=>{const c=map.getCenter();store.set('view',[c.lat,c.lng]);store.set('viewZ',map.getZoom());if(!(last&&last.fix))tideMaybe(c.lat,c.lng)});
map.on('dragstart',()=>setFollow(false));
map.attributionControl.setPrefix('Leaflet');
// Keeps its size while another page is in front (see shell.js); this is for the sheet below it, turning the phone, the keyboard.
new ResizeObserver(()=>{map.invalidateSize({pan:false});if(pinMk)map.panInside(pinMk.getLatLng(),{paddingTopLeft:[40,130],paddingBottomRight:[90,60]});if($('marea').value==='pick')drawArea()}).observe($('map'));
function setFollow(on){if($('follow').checked!==on){$('follow').checked=on;savePrefs()}$('bFollow').classList.toggle('on',$('follow').checked)}
$('bIn').onclick=()=>map.zoomIn();$('bOut').onclick=()=>map.zoomOut();
$('bFollow').onclick=async()=>{
  if($('follow').checked)return setFollow(false);
  if($('marea').value==='follow')setFollow(true);
  if(last&&last.fix)return map.panTo([last.lat,last.lon]);
  const p=await phonePos();if(p)map.panTo(p);else shell.toast('No position yet, from the speedo or this phone');
};
$('bLayers').onclick=()=>shell.open('s-layers');$('bTide').onclick=()=>shell.open('s-tide');$('bWpts').onclick=()=>shell.open('s-wpts');
$('bMapSet').onclick=()=>shell.open('p-map');$('bToChart').onclick=()=>shell.go('chart');
let base=null,marks=null,meMk=null,devWptMk=null,pinMk=null;
function baseLayer(){
  const k=$('src').value;
  return k==='noaa'
    ?L.tileLayer.wms(NOAA,{layers:NOAA_LAYERS,format:'image/png',transparent:false,version:'1.3.0',DisplayParams:noaaParams(),maxZoom:18,attribution:'NOAA ENC®'})
    :L.tileLayer(TILES[k].url,{maxNativeZoom:TILES[k].max,maxZoom:18,attribution:TILES[k].attr});
}
function setBase(){
  if(base)map.removeLayer(base);
  base=baseLayer();
  base.addTo(map);base.bringToBack();
}
function setMarks(){
  if(marks){map.removeLayer(marks);marks=null}
  if($('seamarks').checked)marks=L.tileLayer(SEAMARK,{maxZoom:18,attribution:'OpenSeaMap'}).addTo(map);
}
setBase();setMarks();
$('src').onchange=$('dunits').onchange=()=>{setBase();savePrefs();if(tideHL)showTide()};
$('seamarks').onchange=()=>{setMarks();savePrefs()};
$('auto').onchange=savePrefs;$('follow').onchange=()=>{savePrefs();setFollow($('follow').checked)};setFollow($('follow').checked);

// ---- Breadcrumbs: the route of the ride in progress ----------------------------------
// One switch for the phone and the speedo's own map (firmware 0.6.0). The app adds what the speedo recorded before it was opened.
let crumbs=store.get('crumbs',true),crumbAt=0,trail=[],trailRide=0,trailOver=false;   // trail: [lat, lon, unix time]
const trailLn=[['#111',8],['#ff6e00',4]].map(([color,weight])=>L.polyline([],{color,weight,interactive:false}));
function setCrumbs(on){crumbs=on;store.set('crumbs',on);$('bCrumb').classList.toggle('on',on);$('bCrumb').setAttribute('aria-pressed',on);trailLn.forEach(l=>on?l.addTo(map):map.removeLayer(l))}
function trailDraw(){trailLn.forEach(l=>l.setLatLngs(trail))}
function trailClear(){trail=[];trailRide=0;trailOver=false;trailDraw()}
function trailAdd(lat,lon,kmh,ride){
  if(ride&&trailRide&&ride!==trailRide)trail=[];
  if(!ride&&trailRide)trailOver=true;                  // stays until the next ride begins
  if(ride){trailRide=ride;trailOver=false}
  if(!(kmh>3))return;
  if(trailOver){trail=[];trailRide=0;trailOver=false}
  const p=trail[trail.length-1];if(p&&map.distance(p,[lat,lon])<6)return;
  if(trail.length>12000)trail.splice(0,2000);
  trail.push([lat,lon,Date.now()/1000]);trailDraw();
}
function trailSet(pts,ride){const end=pts.length?pts[pts.length-1][2]:0;trail=pts.concat(trail.filter(p=>p[2]>end+2));trailRide=ride;trailOver=false;trailDraw()}
$('bCrumb').onclick=()=>{
  const both=conn()&&last&&last.bc!==undefined;crumbAt=Date.now();setCrumbs(!crumbs);
  if(both)send({t:'crumb',on:crumbs}).catch(()=>{});
  shell.toast('Breadcrumbs '+(crumbs?'on':'off')+(both?', also on the speedo':''));
};
setCrumbs(crumbs);

// ---- Waypoints -------------------------------------------------------------------
const green=L.divIcon({className:'',html:'<div style="width:18px;height:18px;border-radius:50%;background:#28e65a;border:3px solid #fff;box-shadow:0 0 4px #000"></div>',iconSize:[18,18],iconAnchor:[9,9]});
const orange=L.divIcon({className:'',html:'<div style="width:18px;height:18px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#ff9600;border:3px solid #fff;box-shadow:0 0 4px #000"></div>',iconSize:[18,18],iconAnchor:[9,18]});
function setPin(lat,lon){
  $('wLat').value=(+lat).toFixed(6);$('wLon').value=(+lon).toFixed(6);
  if(!pinMk)pinMk=L.marker([lat,lon],{icon:orange,draggable:true}).addTo(map).on('dragend',e=>{const p=e.target.getLatLng();setPin(p.lat,p.lng)});
  else pinMk.setLatLng([lat,lon]);
  pinForm(true);
}
function pinForm(on){$('wform').hidden=!on;$('mapbtns').hidden=on}
function clearPin(){if(pinMk){map.removeLayer(pinMk);pinMk=null}$('wLat').value=$('wLon').value='';pinForm(false)}
$('bUnpin').onclick=clearPin;$('bType').onclick=()=>{shell.close('s-wpts');pinForm(true);$('wLat').focus()};
$('wName').onkeydown=$('wLat').onkeydown=$('wLon').onkeydown=e=>{if(e.key==='Enter')e.target.blur()};
function setDeviceWpt(w){
  if(devWptMk){map.removeLayer(devWptMk);devWptMk=null}
  $('wdev').hidden=!w;$('wdevName').textContent=w?w.name:'';
  if(w)devWptMk=L.marker([+w.lat,+w.lon],{icon:green}).addTo(map).bindTooltip('On speedo: '+w.name,{permanent:true,direction:'top',offset:[0,-10]});
}
map.on('click',e=>setPin(e.latlng.lat,e.latlng.lng));
$('wLat').onchange=$('wLon').onchange=()=>{const a=+$('wLat').value,b=+$('wLon').value;if(a&&b){setPin(a,b);map.panTo([a,b])}};
const wptName=()=>($('wName').value||'WPT').slice(0,15).toUpperCase();
$('bWpt').onclick=async()=>{
  const lat=+$('wLat').value,lon=+$('wLon').value;
  if(!lat||!lon){shell.toast('Tap the chart or type the position first');return}
  const w={t:'wpt',name:wptName(),lat,lon};
  try{await send(w)}catch(e){shell.toast('Not sent: '+e.message);return}
  setDeviceWpt(w);log('waypoint '+w.name+' sent');clearPin();shell.toast(w.name+' is on the speedo');
};
$('bWclr').onclick=async()=>{await send({t:'wpt_clear'});setDeviceWpt(null)};
$('bHere').onclick=()=>shell.close('s-wpts')||navigator.geolocation.getCurrentPosition(p=>{setFollow(false);setPin(p.coords.latitude,p.coords.longitude);map.panTo([p.coords.latitude,p.coords.longitude])},e=>shell.toast('No position: '+e.message),{enableHighAccuracy:true});
let wlist=store.get('wpts',[]);
function drawList(){
  $('wlist').innerHTML='';
  $('wlist').hidden=!wlist.length;
  wlist.forEach((w,i)=>{
    const d=document.createElement('div');
    d.innerHTML='<button class="show"><b></b><small></small></button><button class="btn small">Send</button><button class="x" aria-label="Remove">'+shell.icon('x')+'</button>';
    d.querySelector('b').textContent=w.name;d.querySelector('small').textContent=w.lat.toFixed(4)+', '+w.lon.toFixed(4);
    const [bs,bg,bx]=d.querySelectorAll('button');
    bs.onclick=()=>{shell.close('s-wpts');$('wName').value=w.name;setFollow(false);map.setView([w.lat,w.lon],Math.max(map.getZoom(),14));setPin(w.lat,w.lon)};
    bg.onclick=async()=>{if(!conn()){shell.toast('Connect to the speedo first');return}
      try{await send({t:'wpt',...w})}catch(e){shell.toast('Not sent: '+e.message);return}
      setDeviceWpt(w);log('waypoint '+w.name+' sent');shell.toast(w.name+' is on the speedo')};
    bx.onclick=async()=>{if(!await shell.ask('Remove '+w.name+'?','It goes from the list on this phone.','Remove',true))return shell.open('s-wpts');wlist.splice(wlist.indexOf(w),1);store.set('wpts',wlist);drawList();shell.open('s-wpts')};
    $('wlist').appendChild(d);
  });
}
$('bSave').onclick=()=>{const lat=+$('wLat').value,lon=+$('wLon').value;if(!lat||!lon){shell.toast('Tap the chart or type the position first');return}const n=wptName();wlist.push({name:n,lat,lon});store.set('wpts',wlist);drawList();shell.toast(n+' saved')};
drawList();

// ---- Tide (NOAA CO-OPS) ----------------------------------------------------------
// Chart soundings are referenced to MLLW; NOAA tide predictions use the same datum.
let tideSt=null,tideHL=null,tideLast=0,tidePos=null;
const ymd=d=>d.toISOString().slice(0,10).replace(/-/g,'');
async function tideMaybe(lat,lon){
  const moved=!tidePos||Math.hypot(lat-tidePos[0],lon-tidePos[1])>0.15;
  if(!moved&&Date.now()-tideLast<60000)return;
  if(moved)tideShort='';
  tidePos=[lat,lon];tideLast=Date.now();
  try{
    if(moved||!tideSt){
      const r=await fetch(`https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/tidepredstations.json?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}&radius=50`).then(r=>r.json());
      tideSt=(r.stationList||[])[0]||null;tideHL=null;
      if(!tideSt){tideSay('No tide here','US waters only','There is no NOAA tide station within 50 miles. Tides only work in US waters.');return}
    }
    if(!tideHL||tideHL.until<Date.now()){
      const b=new Date(Date.now()-86400000);
      const u=`https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=predictions&station=${tideSt.stationId}&begin_date=${ymd(b)}&range=72&datum=MLLW&units=english&time_zone=gmt&interval=hilo&format=json&application=jetski_speedo`;
      const p=(await fetch(u).then(r=>r.json())).predictions||[];
      tideHL={pts:p.map(x=>({t:Date.parse(x.t.replace(' ','T')+'Z'),v:+x.v,k:x.type})),until:Date.now()+6*3600000};
    }
    showTide();
  }catch(e){tideSay('No tide yet','Needs internet','The tide could not be looked up: '+e.message)}
}
let tideShort='';                      // for the Ride page, only when the speedo knows where it is
function tideSay(big,small,long,ride){$('tide1').textContent=big;$('tide').textContent=small;$('tideLong').textContent=long;tideShort=ride||''}
function tideNow(){
  const p=tideHL&&tideHL.pts,n=Date.now();if(!p)return null;
  for(let i=0;i<p.length-1;i++)if(p[i].t<=n&&n<p[i+1].t){
    const f=(n-p[i].t)/(p[i+1].t-p[i].t);   // cosine between high and low water
    return {v:p[i].v+(p[i+1].v-p[i].v)*(1-Math.cos(Math.PI*f))/2,next:p[i+1]};
  }
  return null;
}
function showTide(){
  const t=tideNow();if(!t){tideSay('No tide yet','No prediction for now','NOAA has no prediction for this moment.');return}
  const m=+$('dunits').value,cv=m===0?0.3048:(m===2?1/6:1),un=m===0?'m':(m===2?'fm':'ft');
  const nx=new Date(t.next.t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  const now=(t.v>=0?'+':'')+(t.v*cv).toFixed(1)+' '+un,next=(t.next.k==='H'?'High ':'Low ')+(t.next.v*cv).toFixed(1)+' '+un+' at '+nx;
  tideSay('Tide '+now,next,'Now '+now+' above the depths on the chart. '+next+'. Station: '+tideSt.name+', '+tideSt.distance.toFixed(1)+' miles away.',now);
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
  if(pick)setFollow(false);
  $('bMapText').textContent=pick?'Send this area':'Send map';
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
  $('prevBox').hidden=false;const p=$('prev'),pg=p.getContext('2d'),S=p.width;pg.imageSmoothingQuality='high';pg.drawImage(c,0,0,S,S);
  pg.strokeStyle='#ff9600';pg.lineWidth=2;pg.beginPath();pg.arc(S/2,S/2,S*116.5/N,0,7);pg.stroke();
  return g.getImageData(0,0,N,N);
}
const phonePos=()=>new Promise(ok=>navigator.geolocation?navigator.geolocation.getCurrentPosition(p=>ok([p.coords.latitude,p.coords.longitude]),()=>ok(null),{enableHighAccuracy:true,timeout:8000}):ok(null));
const mapSet=()=>shell.open('p-map');
function mapSay(long,f,short){$('mapst').textContent=long;$('mapbar').style.width=Math.round((f||0)*100)+'%';if(short)shell.job('map',{icon:'send',text:short,p:f})}
function mapFail(e,auto){log('map: '+e.message);mapSay('The map did not arrive: '+e.message,0);
  shell.job('map',{icon:'map',kind:'err',text:/connected/.test(e.message)?'Map not sent, speedo out of range':'Map not sent: '+e.message,act:'Try again',tap:()=>$('bMap').onclick(),ms:auto?8000:0})}

async function sendMap(show){
  if(sending||fwBusy)return;
  chunk=Math.min(chunk,link.packet);
  sending=true;$('bMap').disabled=true;const t0=performance.now(),to=link.dev;mapSay('Preparing the map…',0,'Preparing the map…');
  const same=()=>{if(link.dev!==to)throw new Error('you switched to another jet ski')};
  try{
    let lat,lon,from;
    const ac=areaCentre();
    if(ac){({lat,lon,from}=ac)}
    else{
      mapSay('The speedo has no GPS signal, using your phone\'s location…',0,'Looking up where you are…');
      const p=await phonePos();
      if(p){[lat,lon]=p;from='your phone\'s location'}else{const c=map.getCenter();lat=c.lat;lon=c.lng;from='the chart above'}
    }
    const z=+$('zoom').value,N=+$('msize').value,mpp=156543.03392*Math.cos(lat*Math.PI/180)/2**(z-1);
    mapSay('Drawing the chart around '+from+'…',0,'Drawing the chart…');
    const img=await renderChart(lat,lon,z,N);
    const png=new Uint8Array(UPNG.encode([img.data.buffer],N,N,64));
    const km=(N*mpp/1000).toFixed(1);
    if(!conn()){mapSay('Only a preview, '+km+' km across. Connect to the speedo to send it.',0);shell.job('map',{icon:'map',kind:'err',text:'Not connected, so the map was not sent',act:'Preview',tap:mapSet});return}
    same();
    await send({t:'map',fmt:'png',len:png.length,lat,lon,mpp});
    let off=0,n0=0,tl=performance.now();
    while(off<png.length){
      const n=Math.min(chunk-4,png.length-off);const pkt=new Uint8Array(n+4);
      new DataView(pkt.buffer).setUint32(0,off,true);pkt.set(png.subarray(off,off+n),4);
      same();
      try{await gatt(()=>link.write('map',pkt));off+=n}
      catch(e){same();if(!conn())throw new Error('Bluetooth disconnected');if(chunk>100){chunk=chunk>240?240:(chunk>180?180:100);log('packet size -> '+chunk)}else throw e}
      if(++n0%8==0||off>=png.length){
        const kbs=off/1024/((performance.now()-tl)/1000),f=off/png.length;
        mapSay('Sending '+Math.round(off/1024)+' of '+Math.round(png.length/1024)+' KB ('+kbs.toFixed(1)+' KB/s)…',f,f<1?'Sending map, '+Math.floor(f*100)+'%':'Speedo is checking the map…')}
    }
    const res=new Promise(ok=>{mapWait=ok;setTimeout(()=>ok({ok:false,msg:'no answer from the speedo'}),20000)});
    await send({t:'map_end',show:!!show});
    const r=await res;mapWait=null;
    if(!r.ok)throw new Error('speedo says: '+r.msg);
    mapSay('✓ On the speedo: '+km+' km across, around '+from+'. It took '+((performance.now()-t0)/1000).toFixed(0)+' s.',1);
    shell.job('map',{icon:'check',kind:'ok',text:'Map is on the speedo',ms:5000});
    log('map ok: '+r.msg);
    showDeviceMap(lat,lon,mpp,N);
  }finally{sending=false;mapWait=null;$('bMap').disabled=false}
}
$('bMap').onclick=()=>{if(fwBusy)return shell.toast('Wait until the speedo update is finished');if(globalThis.drag&&globalThis.drag.busy())return shell.toast('Not during a drag run');return sendMap(true).catch(e=>mapFail(e))};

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
  const track=(id,...c)=>$(id).style.setProperty('--track','linear-gradient(90deg,'+c.join()+')');
  track('tS',hsl2hex(h,0,l),hsl2hex(h,100,l));track('tL','#000',hsl2hex(h,s,50),'#fff');
  $('tH').style.setProperty('--track',`linear-gradient(90deg,${[0,60,120,180,240,300,360].map(x=>hsl2hex(x,100,50)).join(',')})`)}
function setColour(hex){TH[tsel]=hex.toLowerCase();$('tHex').value=TH[tsel];drawPreview();store.set('theme',TH);
  clearTimeout(tTimer);tTimer=setTimeout(()=>{if(conn())send({t:'theme',...TH}).catch(e=>log(e.message))},120)}
['tH','tS','tL'].forEach(id=>$(id).oninput=()=>setColour(hsl2hex(+$('tH').value,+$('tS').value,+$('tL').value)));
$('tHex').oninput=()=>{setColour($('tHex').value);syncSliders()};
document.querySelectorAll('.chips button').forEach(b=>b.onclick=()=>{document.querySelectorAll('.chips button').forEach(x=>x.classList.remove('on'));b.classList.add('on');tsel=b.dataset.t;syncSliders()});
['#ffd200','#ffffff','#000000','#28e65a','#00d2ff','#ff3b3b','#ff7a00','#b44dff','#0a1a3a','#1b1b1b'].forEach(c=>{
  const i=document.createElement('button');i.style.background=c;i.setAttribute('aria-label','Colour '+c);i.onclick=()=>{setColour(c);syncSliders()};$('swatches').appendChild(i)});
// The two themes, drawn in the user's own colours. Neon's figures are lines, like on the speedo itself.
const NEON42=new Path2D('M27 2L4 58H54M39 34V88M78 21C82-4 122-4 122 24C122 44 90 58 78 86H124');
const lum=h=>(parseInt(h.slice(1,3),16)*3+parseInt(h.slice(3,5),16)*6+parseInt(h.slice(5,7),16))/10;
function drawPreview(){document.querySelectorAll('.looks canvas').forEach(c=>{
  const neon=c.parentNode.dataset.look==='1';
  const g=c.getContext('2d'),k=c.width/466,ink=lum(TH.bg)>120?'#000':'#fff',on=h=>Math.abs(lum(h)-lum(TH.bg))<25?ink:h,acc=on(TH.logo),num=on(TH.speed);   // never the same as the background
  const text=(t,x,y,px,col,al='center')=>{g.fillStyle=col;g.textAlign=al;g.textBaseline='middle';g.font=`italic 900 ${px}px system-ui`;g.fillText(t,x,y)};
  g.setTransform(k,0,0,k,0,0);g.globalAlpha=1;g.fillStyle=TH.bg;g.fillRect(0,0,466,466);g.lineCap=g.lineJoin='round';
  if(neon){
    const arc=(a,b,w,col,al=1)=>{g.globalAlpha=al;g.strokeStyle=col;g.lineWidth=w;g.lineCap='butt';g.beginPath();g.arc(233,233,214,a*Math.PI/180,b*Math.PI/180);g.stroke();g.globalAlpha=1};
    arc(140,402,24,ink,.18);arc(140,258,24,'#ff2fa0');arc(258,300,24,'#ff7a1a');
    const n=(d,w,col)=>{g.save();g.translate(112+d,112+d);g.rotate(-.087);g.scale(1.85,1.85);g.lineCap='round';g.lineWidth=w;g.strokeStyle=col;g.stroke(NEON42);g.restore()};
    n(13,23,'#ff2fa0');n(7,23,on(TH.compass));n(0,27,lum(num)>95?'#000':'#fff');n(0,22,num);
    text('MPH',236,338,40,'#ff2fa0');text('MPH',233,335,40,acc);text('TOP 51',233,383,30,ink);
  }else{
    const bar=(w,col,al=1)=>{g.globalAlpha=al;g.fillStyle=col;g.beginPath();g.roundRect(59,300,w,30,15);g.fill();g.globalAlpha=1};
    text('42',228,184,232,num);bar(348,ink,.2);bar(208,acc);g.fillStyle=ink;g.fillRect(310,294,8,42);
    text('mph',186,366,38,acc);g.font='700 30px system-ui';g.fillStyle=ink;g.fillText('Top 51',292,366);
  }
})}
function lookDraw(){
  const mark=(k,v)=>document.querySelectorAll(`[data-${k}]`).forEach(b=>{const on=+b.dataset[k]===v&&conn();b.classList.toggle('on',on);b.setAttribute('aria-checked',on)});
  mark('look',look);mark('dial',dial);
  $('dialBox').hidden=!conn()||look!==0;$('dialNameL').hidden=dial!==1;
  $('dialSt').textContent=dial===null?'The 1996 dial needs speedo software 0.7.6 or newer.':dial?'Only the speed page changes. The needle stops at 60 mph.':'';
  $('lookSt').textContent=!conn()?'Connect to the speedo to choose a theme.':look===null&&fwDevice?'Choosing a theme needs speedo software 0.7.0 or newer. This one has '+fwDevice+'.':'';
}
document.querySelectorAll('[data-look]').forEach(b=>b.onclick=async()=>{
  const v=+b.dataset.look,name=b.innerText.trim();
  if(!conn())return shell.toast('Connect to the speedo first');
  if(look===null)return shell.toast('This speedo needs an update first');
  if(v===look)return;
  try{await send({t:'look',v});look=v;lookDraw();shell.toast(name+' is on the speedo')}catch(e){shell.toast('Not sent: '+e.message)}
});
document.querySelectorAll('[data-dial]').forEach(b=>b.onclick=async()=>{
  const v=+b.dataset.dial;
  if(!conn())return shell.toast('Connect to the speedo first');
  if(dial===null)return shell.toast('This speedo needs an update first');
  if(v===dial)return;
  try{await send({t:'dial',v});dial=v;lookDraw();shell.toast(v?'The 1996 dial is on the speedo':'The bar is on the speedo')}catch(e){shell.toast('Not sent: '+e.message)}
});
$('dialName').onchange=async()=>{
  const name=$('dialName').value.replace(/[\u2018\u2019]/g,"'").replace(/[^ -~]/g,'').trim();$('dialName').value=name;if(name===dialName)return;   // what the speedo's lettering can write
  try{await send({t:'dial',v:dial,name});dialName=name;shell.toast('Saved on the speedo')}catch(e){shell.toast('Not sent: '+e.message)}
};
syncSliders();drawPreview();lookDraw();

// ---- Notifications + quick controls -----------------------------------------------
const told=(o,ok)=>send(o).then(()=>shell.toast(ok),e=>shell.toast('Not sent: '+e.message));
$('bReset').onclick=async()=>{if(await shell.ask('Reset the trip?','Distance, time and top speed on the speedo start again from zero.','Reset trip'))told({t:'trip_reset'},'Trip is reset')};
$('bWifi').onclick=()=>told({t:'wifi_show'},'Look at the speedo\'s screen');
document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{pageOn(+b.dataset.page);send({t:'page',n:+b.dataset.page}).catch(e=>shell.toast('Not sent: '+e.message))});
if(isApp&&link.known()){wantLink=true;setSt('wait','Looking for it…');setTimeout(relink,300)}
else setSt(isApp?'none':'off',isApp?'Not set up yet':'Not connected');
shell.start();
