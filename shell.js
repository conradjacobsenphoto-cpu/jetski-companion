// The frame around everything: tabs, pages opened from a tab, sheets, the strip above the tabs, back.
// Pages are never removed or display:none, only invisible, so the chart keeps its size and app.js finds its elements.
window.shell=(()=>{
  const $=id=>document.getElementById(id),hooks={},jobs={},ORDER=['drag','fw','map'];
  let tab='ride',stack=[],shown='',guard=false,ans=null,toastT=0;
  const isSheet=id=>id.startsWith('s-');
  const icon=n=>'<svg class="i"><use href="#i-'+n+'"/></svg>';
  const page=()=>[...stack].reverse().find(x=>!isSheet(x))||tab;

  // Pages with a data-title get a bar with a back button
  document.querySelectorAll('.page[data-title]').forEach(p=>p.prepend(bar(p.dataset.title)));
  function bar(title){const d=document.createElement('div');d.className='bar';d.innerHTML='<button class="back" aria-label="Back">'+icon('back')+'</button><h1></h1>';d.querySelector('h1').textContent=title;d.querySelector('button').onclick=()=>back();return d}

  function draw(){
    const p=page(),top=stack[stack.length-1];
    document.querySelectorAll('.screen').forEach(s=>{s.classList.toggle('on',s.id===p);s.inert=s.id!==p});
    document.querySelectorAll('.over').forEach(s=>s.hidden=s.id!==top);
    document.querySelectorAll('#tabs [data-tab]').forEach(b=>{b.classList.toggle('on',b.dataset.tab===tab);b.setAttribute('aria-current',b.dataset.tab===tab?'page':'false')});
    document.body.dataset.page=p;
    if(p!==shown){const was=shown;shown=p;if(document.activeElement&&document.activeElement.blur)document.activeElement.blur();
      if(hooks[was]&&hooks[was].hide)hooks[was].hide();if(hooks[p]&&hooks[p].show)hooks[p].show()}
    drawJob();
    // In a browser, one history entry makes the browser's Back button close pages. The Android app asks shell.back() directly.
    if((stack.length||tab!=='ride')&&!guard){guard=true;history.pushState({in:1},'')}
  }
  function settle(){if(ans){const a=ans;ans=null;a(false)}}           // a question that is left counts as Cancel
  function go(t){settle();stack=[];tab=t;draw()}
  function open(id){if(stack.includes(id))stack=stack.slice(0,stack.indexOf(id)+1);else{if(stack.length&&isSheet(stack[stack.length-1])&&id!=='s-ask')stack.pop();stack.push(id)}
    const e=$(id);e.scrollTop=0;draw()}
  function back(){                                                    // false = nothing left to go back to
    if(!$('gate').hidden)return false;                                // Back never skips the safety page: Android leaves the app, and it is still there afterwards
    if(stack.length){if(stack.pop()==='s-ask')settle()}else if(tab!=='ride')tab='ride';else return false;
    draw();return true}
  function close(id){if(stack.includes(id)){stack=stack.slice(0,stack.indexOf(id));draw()}}
  addEventListener('popstate',()=>{guard=false;back()});
  addEventListener('keydown',e=>{if(e.key==='Escape')back()});

  // ---- Something is going on: one strip above the tabs, on every page ----
  // job('map',{icon,text,p:0..1,kind:'run'|'ok'|'err',act:'View',tap:fn,on:'page where it is not needed',ms:hide after}) ; job('map',null) = gone
  function job(id,o){
    const old=jobs[id];if(old)clearTimeout(old.timer);
    if(!o)delete jobs[id];else{jobs[id]=o;if(o.ms)o.timer=setTimeout(()=>{delete jobs[id];drawJob()},o.ms)}
    drawJob()}
  let jobKey='';
  function drawJob(){
    const p=page(),id=ORDER.find(k=>jobs[k]&&jobs[k].on!==p),o=jobs[id],box=$('job'),key=o?JSON.stringify([id,o.icon,o.text,o.kind,o.act]):'';
    if(key!==jobKey){                                                 // redrawing would swallow a tap
      const structure=k=>{try{const a=JSON.parse(k);a.splice(2,1);return a.join()}catch(e){return ''}};
      if(o&&jobKey&&structure(key)===structure(jobKey))box.querySelector('span').textContent=o.text;
      else if(o){box.className='j-'+(o.kind||'run');
        box.innerHTML='<button class="main">'+icon(o.icon)+'<span></span><em></em></button>'+(o.kind==='run'||!o.kind?'':'<button class="shut" aria-label="Close">'+icon('x')+'</button>')+'<u></u>';
        box.querySelector('span').textContent=o.text;box.querySelector('em').textContent=o.act||'';
        box.querySelector('.main').onclick=()=>{const j=jobs[id];if(!j)return;if(j.kind&&j.kind!=='run')job(id,null);if(j.tap)j.tap()};
        const s=box.querySelector('.shut');if(s)s.onclick=()=>job(id,null)}
      jobKey=key}
    box.hidden=!o;if(o){const u=box.querySelector('u');u.hidden=o.p===undefined;u.style.width=Math.round((o.p||0)*100)+'%'}}

  function toast(t){const e=$('toast');e.textContent=t;e.classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>e.classList.remove('on'),2800)}
  // A question with one big answer. Resolves true or false. Without yes: just a message.
  function ask(title,text,yes,danger){settle();return new Promise(ok=>{ans=ok;$('askT').textContent=title;$('askP').textContent=text||'';$('askY').textContent=yes||'OK';$('askY').className='btn'+(danger?' stop':'');$('askN').hidden=!yes;open('s-ask')})}
  $('askY').onclick=()=>{const a=ans;ans=null;close('s-ask');if(a)a(true)};$('askN').onclick=()=>back();

  // ---- Safety page: once, at the first start (also after an update from a version without it) ----
  // Only ever decided here, at the start, so it cannot come up during a ride. The app below already connects.
  const SAFETY=1;                                                     // raise only when the wording changes in an important way: everyone is asked again
  (()=>{let seen=0;try{seen=+localStorage.getItem('safety')||0}catch(e){}
    if(seen>=SAFETY)return;
    const g=$('gate'),d=document.createElement('div'),b=document.createElement('button');
    d.innerHTML=$('safety').innerHTML;const t=d.querySelector('h2'),h=document.createElement('h1');h.id='gateT';h.tabIndex=-1;h.textContent=t.textContent;t.replaceWith(h);
    b.className='btn';b.id='bSafe';b.textContent='I understand';
    b.onclick=()=>{try{localStorage.setItem('safety',SAFETY)}catch(e){}g.hidden=true;$('app').inert=false;g.replaceChildren()};   // cannot save? then it asks again next time
    g.append(d,b);$('app').inert=true;g.hidden=false;h.focus({preventScroll:true})})();

  document.querySelectorAll('.over').forEach(o=>o.onclick=e=>{if(e.target===o)back()});
  document.querySelectorAll('#tabs [data-tab]').forEach(b=>b.onclick=()=>go(b.dataset.tab));
  document.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>open(b.dataset.open));
  if(!isApp)document.querySelectorAll('.appOnly').forEach(e=>e.remove());
  // While typing, the tabs make room for the keyboard; iPhones leave the page shifted up afterwards.
  const typing=e=>e.target.matches&&e.target.matches('input:not([type=checkbox]):not([type=range]):not([type=color]):not([type=file]),textarea');
  let untype=0;                                                       // a moment later: the page may not move under the tap that ends the typing
  addEventListener('focusin',e=>{if(typing(e)){clearTimeout(untype);document.body.classList.add('typing')}});
  addEventListener('focusout',()=>{clearTimeout(untype);untype=setTimeout(()=>{document.body.classList.remove('typing');scrollTo(0,0)},300)});
  return {go,open,back,close,job,toast,ask,bar,icon,page,on:(id,h)=>{hooks[id]=h},start:draw};
})();
