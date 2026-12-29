const $=id=>document.getElementById(id)
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const fmt=s=>[Math.floor(s/60),Math.floor(s%60)].map(x=>String(x).padStart(2,'0')).join(':')
let worldMeta={name:'App Worlds',subtitle:'Real app sessions · persistent SOUL.md identities · private memory',timezone:'UTC',timezoneLabel:'UTC',deskTitle:'World desk',deskSubtitle:'Local simulation · messages, reviews, scheduling and state',usesMobile:false}
const when=t=>{
 try{return new Date(t).toLocaleTimeString('en-GB',{timeZone:worldMeta.timezone})}
 catch{return new Date(t).toLocaleTimeString('en-GB',{timeZone:'UTC'})}
}
const day=t=>{
 try{return new Date(t).toLocaleString('en-GB',{timeZone:worldMeta.timezone,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}
 catch{return new Date(t).toLocaleString('en-GB',{timeZone:'UTC',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}
}
const busy=m=>['Preparing','Running','Finalizing'].includes(m?.state)
let page='world',selected='',focused='',data=null,key='',revision=0,position=0,playing=false,last=0,loading=false
const params=new URLSearchParams(location.search)
if(/^\d{4}-[\dTZ-]+$/.test(params.get('run'))){page='run';selected=params.get('run');position=Math.max(0,Number(params.get('t'))||0)}
let sought=Number(params.get('event'))||0
const base=()=>'/run/'+data.m.id+'/'
async function get(path,opts){
 const res=await fetch(path,opts),out=await res.json()
 if(!res.ok)throw Error(out.error||'Service unavailable')
 return out
}
function applyMeta(meta){
 if(!meta)return
 worldMeta={...worldMeta,...meta}
 if(typeof document!=='undefined'&&document.title!==undefined)document.title=worldMeta.name
 if($('brandName'))$('brandName').textContent=worldMeta.name
 if($('subtitle'))$('subtitle').textContent=worldMeta.subtitle
 if($('tzLabel'))$('tzLabel').textContent=worldMeta.timezoneLabel
 if($('deskTitle'))$('deskTitle').textContent=worldMeta.deskTitle
 if($('deskSubtitle'))$('deskSubtitle').textContent=worldMeta.deskSubtitle
}
function jump(p,id=''){
 caseFilter=''
 history.replaceState(null,'',id?'/?run='+id:'/');page=p;selected=id;sought=0;focused='';key='';playing=false;position=0;data=null;revision++;refresh()
}
$('archive').onclick=()=>jump('archive')
$('world').onclick=()=>jump('world')
const subscription=$('subscription')
try{
 const saved=localStorage.getItem('worlds-subscription')
 if([...subscription.options].some(option=>option.value===saved))subscription.value=saved
}catch{}
subscription.onchange=()=>{
 try{localStorage.setItem('worlds-subscription',subscription.value)}catch{}
}
let storageRevision=0,storageTimer
function showStorage(){
 const form=$('setup'),hint=$('storage'),request=++storageRevision
 clearTimeout(storageTimer)
 hint.textContent=''
 if(form.hidden||!form.checkValidity())return
 const {population,minutes}=form.elements
 const query=new URLSearchParams({population:population.value,minutes:minutes.value})
 storageTimer=setTimeout(async()=>{
  try{
   const plan=await get('/storage?'+query)
   if(request!==storageRevision)return
   hint.classList.toggle('low',!plan.fits)
   hint.textContent=plan.message
  }catch{
   if(request===storageRevision)hint.textContent='Storage will be checked when you start.'
  }
 },150)
}
$('setup').oninput=()=>{
 $('error').textContent=data?.m.error||''
 showStorage()
}
$('setup').onsubmit=async e=>{
 e.preventDefault()
 const btn=e.target.querySelector('button');btn.disabled=true
 try{await get('/start?'+new URLSearchParams(new FormData(e.target)),{method:'POST',headers:{'X-Worlds':'start'}});jump('world')}
 catch(err){$('error').textContent=err.message}
 finally{btn.disabled=false}
}
const providerName=id=>({codex:'Codex',claude:'Claude',agy:'Antigravity'}[id]||'')
const faceClass=p=>/staff|admin|support|mod|ops/i.test(p.role||'')?'role-staff':/host|seller|driver|provider/i.test(p.role||'')?'role-alt':''
function soulCard(p){
 if(!p.soul)return ''
 const body=p.soul.text.split('\n').slice(1).filter(Boolean).map(l=>l.startsWith('## ')?'<b>'+esc(l.slice(3))+'</b>':'<p>'+esc(l)+'</p>').join('')
 return '<details class="info soul"><summary>About '+esc(p.name)+'</summary>'+body+'<p><small>SOUL.md · '+esc(p.soul.version)+'</small></p></details>'
}
function perspective(p,at){
 const panel=$('why-'+p.id)
 if(!panel)return
 if(p.initialStage){
  const signed=p.initialStage==='member'||data.events.some(e=>e.actor===p.id&&e.kind==='account verified'&&e.elapsed_ms<=at)
  const badge=$('stage-'+p.id)
  if(badge)badge.textContent=p.paused&&at===Infinity?'Private sign-in needs review':signed?'Signed in':/staff|admin/i.test(p.role||'')?'Staff sign-in':'Guest'
 }
 const d=data.events.findLast(e=>e.kind==='decision'&&e.actor===p.id&&e.elapsed_ms<=at)
 const own=data.memories.filter(e=>e.person===p.id&&Date.parse(e.when)<=data.m.start+at)
 const prior=(data.prior?.[p.id]||[]).filter(e=>!e.id.startsWith(data.m.id))
 const stamp=[d?.seq,own.length,prior.length].join('/')
 if(panel.dataset.stamp===stamp)return
 panel.dataset.stamp=stamp
 panel.hidden=!p.soul
 panel.innerHTML=d?.motive?
  '<small>'+esc(d.choice)+' · '+esc(d.attention)+'</small><strong>'+esc(d.intent)+'</strong><p>'+esc(d.motive)+'</p>'+(d.followUp?'<p><small>Still on my mind</small><br>'+esc(d.followUp)+'</p>':''):
  '<small>About '+esc(p.name)+'</small><p>'+esc(p.soul?.text.split('\n')[1])+'</p>'
 $('mem-'+p.id).innerHTML='<small>'+p.prior+' earlier memories loaded</small>'+[...prior.reverse(),...own].slice(-6).reverse().map(e=>'<p>'+when(e.when)+' · '+esc(e.choice)+'<br><small>'+esc(e.facts.join(' · ')||e.screen.join(' · ')||e.outcome)+'</small></p>').join('')
}
function library(list){
 $('library').innerHTML='<h1>Run archive</h1>'+(list.length?list.map(m=>`<button class="list" data-id="${m.id}"><div class="row">${day(m.created)} ${esc(worldMeta.timezoneLabel)} · ${m.people.length} people · ${fmt(m.minutes*60)}${m.supervised?' · Supervised':''} ${watched[m.id]?'✓ Watched':''} <span class="badge">${esc(m.state)} ›</span></div><small>${m.people.map(p=>esc(p.name)).join(' · ')} · ${esc(m.provider)} · ${m.people.flatMap(p=>p.tracks).filter(t=>t.verified).length} verified clips</small></button>`).join(''):'<p>No runs yet.</p>')
}
$('library').onclick=e=>{const b=e.target.closest('[data-id]');if(b)jump('run',b.dataset.id)}
let caseFilter=params.get('case')||''
$('cases').onclick=e=>{
 const b=e.target.closest('[data-case]')
 if(!b)return
 caseFilter=b.dataset.case
 deskAt(busy(data.m)?Infinity:Math.round(position*1000))
}
function caseStates(events,at){
 const result=new Map()
 for(const event of events){
  if(event.elapsed_ms>at)continue
  for(const fact of event.facts||[]){
   const candidate=fact.match(/^([A-Z]\d+) (.+?) · ([a-z ]+) · (\d+\/\d+) passed$/)
   if(candidate){
    const [,id,name,state,progress]=candidate
    result.set(id,name+' · '+state+' '+progress)
   }
   if(/^[A-Z]\d+ · .* · \d+\/\d+ /.test(fact)){
    const parts=fact.split(' · ')
    if(parts.length>=6)result.set(parts[0],parts[1]+' · '+parts[4]+' · '+parts.at(-1))
   }
  }
 }
 return result
}
function deskAt(at){
 const {m,events}=data
 $('desk').hidden=!m.desk
 if(!m.desk)return
 const name=id=>esc(m.people.find(p=>p.id===id)?.name||id)
 const all=[...(data.earlierDesk||[]),...events.filter(e=>e.exchange&&e.elapsed_ms<=at)]
  .filter(e=>!focused||[e.actor,e.exchange.peer].includes(focused))
 const states=caseStates(events,at)
 const cases=[...new Set(all.map(e=>e.exchange.scope).filter(Boolean))]
 const filter=cases.includes(caseFilter)?caseFilter:''
 const list=all.filter(e=>!filter||e.exchange.scope===filter)
 const stamp=[m.id,focused,filter,all.length,busy(m),...states.values()].join('/')
 if($('notes').dataset.stamp===stamp)return
 $('notes').dataset.stamp=stamp
 $('cases').innerHTML=cases.length?['',...cases].map(id=>'<button aria-pressed="'+(filter===id)+'" data-case="'+esc(id)+'">'+(id?(id.startsWith('T')?'Case ':'Case ')+esc(id)+(states.has(id)?' · '+esc(states.get(id)):''):'All cases')+'</button>').join(''):''
 $('deskCount').textContent=list.length+(list.length===1?' event':' events')
 $('notes').innerHTML=list.reverse().map(e=>{
  const x=e.exchange
  const body=x.message?.text||x.read?.text
  if(e.run!==m.id){
   const href='/?run='+encodeURIComponent(e.run)+'&t='+e.elapsed_ms/1000+'&case='+encodeURIComponent(x.scope)
   return '<a href="'+href+'"><small>Earlier run ↗ · '+day(e.utc)+' · '+esc(x.scope)+'</small><b>'+esc(e.actorName||e.actor)+(x.peer?(x.read?' read from ':' → ')+esc(e.peerName||x.peer):'')+'</b><span>'+esc(body||x.choice)+'</span></a>'
  }
  return '<button '+(busy(m)?'disabled':'data-t="'+(e.elapsed_ms/1000)+'"')+'><small>'+fmt(e.elapsed_ms/1000)+' · '+esc(x.scope||'Desk')+' · '+name(e.actor)+(x.peer?(x.read?' read from ':' → ')+name(x.peer):'')+'</small><b>'+esc(x.choice.replace(/^Desk · /,'').replace(/ · write$/,''))+'</b>'+(body?'<span>'+esc(body)+'</span>':'')+'</button>'
 }).join('')||'<small>Waiting for the first simulation action in this run.</small>'
}
function draw(){
 const {m,events,memories,contacts}=data
 const live=busy(m),hasVideo=m.people.some(p=>p.tracks.some(t=>t.verified))
 const duration=m.minutes*60
 const allowance=m.allowance?.map(w=>w.usedPercent+'% used'+(w.windowDurationMins===10080?' of weekly window':'')).join(', ')
 $('title').textContent=live?worldMeta.name+' · '+m.people.length+' people':day(m.created)+' '+worldMeta.timezoneLabel
 $('state').textContent=m.state
 $('providers').textContent=m.provider||'Subscription sessions'
 $('error').textContent=m.error||''
 $('bar').hidden=!live||!m.start
 const t=m.start?Math.min(duration,((m.finished||Date.now())-m.start)/1000):0
 $('bar').max=duration;$('bar').value=t
 $('status').innerHTML=`<div class="row"><span class="mono">${fmt(t)} / ${fmt(duration)} · ${events.length} events</span><small>${live?'Screens update every few seconds':'Recorded locally'} · ${contacts.filter(c=>['message read','desk read'].includes(c.type)).length} message reads · ${contacts.filter(c=>c.type==='roster observation').length} roster observations</small></div>${allowance?'<div class="weak">Codex at start · '+esc(allowance)+' across this account</div>':''}`
 const replay=!live&&hasVideo
 if(!replay)deskAt(Infinity)
 if(m.people.some(p=>p.initialStage)){
  const publicUsers=m.people.filter(p=>!/staff|admin/i.test(p.role||''))
  const first=publicUsers.filter(p=>p.initialStage==='guest'&&!p.prior).length
  const registered=publicUsers.filter(p=>p.initialStage==='guest'&&p.stage==='member').length
  const guests=publicUsers.filter(p=>p.stage==='guest').length
  const pending=publicUsers.filter(p=>p.stage==='verifying').length
  $('status').innerHTML+='<small>'+esc(m.scope)+' · '+first+(first===1?' first visit':' first visits')+' · '+registered+(registered===1?' new signup':' new signups')+' · '+guests+' signed out'+(pending?' · '+pending+' awaiting verification':'')+'</small>'
 }
 for(const note of m.corrections||[])$('status').innerHTML+='<p class="scope">'+esc(note)+'</p>'
 if(m.supervised)$('status').innerHTML+='<p class="scope">'+esc(m.summary||m.scope)+'</p>'
 const chapters={booking:'Booking',enable:'Availability',payment:'Assignment',question:'Client sends',answer:'Host replies',cancel:'Cancellation'}
 $('chapters').innerHTML=replay?events.filter(e=>e.kind==='reserved'&&chapters[e.choice]).map(e=>'<button data-t="'+Math.max(0,e.elapsed_ms/1000-(e.choice==='answer'||e.choice==='question'?2:0))+'">'+chapters[e.choice]+'</button>').join(''):''
 if(replay){
  const cases=new Set()
  for(const e of events.filter(e=>e.exchange?.scope)){
   const scope=e.exchange.scope
   if(cases.has(scope))continue
   cases.add(scope)
   $('chapters').innerHTML+='<button data-t="'+(e.elapsed_ms/1000)+'">Case '+esc(scope)+'</button>'
  }
  for(const event of events.filter(e=>e.kind==='account verified')){
   const p=m.people.find(person=>person.id===event.actor)
   const clip=p?.tracks.find(t=>t.verified&&t.start>=m.start+event.elapsed_ms)
   if(clip)$('chapters').innerHTML+='<button data-t="'+((clip.start-m.start)/1000+0.5)+'">'+esc(p.name)+' signed in</button>'
  }
 }
 if(replay&&sought){
  const e=events.find(x=>x.seq===sought)
  if(e)position=Math.max(0,(e.elapsed_ms-900)/1000)
  sought=0
 }
 if(replay&&position===0)skipGap()
 const citations=events.filter(e=>e.recall&&!e.recall.startsWith(m.id+'/'))
 $('recalls').innerHTML=citations.length?'<summary>'+citations.length+' references to earlier runs</summary>'+citations.map(e=>{
  const [run,id]=e.recall.split('/')
  const person=m.people.find(p=>p.id===e.actor)
  return '<p>'+esc(person.name)+' · '+esc(e.choice)+' · <a href="/?run='+encodeURIComponent(run)+'&event='+Number(id)+'">Replay memory #'+Number(id)+'</a></p>'
 }).join(''):''
 $('recalls').hidden=!citations.length
 $('transport').hidden=!replay
 $('watched').textContent=watched[m.id]?'✓ Watched':'Mark watched'
 $('seek').max=duration
 const k=[m.id,focused,replay,m.provider,m.people[0]?.provider].join('/')
 if(k!==key){
  key=k
  $('tiles').classList.toggle('focus',!!focused)
  $('tiles').innerHTML=m.people.filter(p=>!focused||focused===p.id).map(p=>`<article class="tile"><div class="row"><div class="control"><span class="face ${faceClass(p)}">${esc(p.name[0])}</span><div><h3>${esc(p.name)}</h3><small>${esc(p.role)} · ${esc(p.surface)}</small></div></div><small>${providerName(p.provider)}</small><button data-person="${p.id}" aria-label="${focused?'Everyone':'Focus '+esc(p.name)}">${focused?'All':'↗'}</button></div>
  <div class="screen">${replay?`<video muted playsinline id="v-${p.id}"></video>`:`<img id="img-${p.id}" alt="${esc(p.name)} · waiting for verified screen">`}<div class="gap" id="gap-${p.id}">Waiting for capture</div></div>
  <div class="stage" id="stage-${p.id}"></div><div class="perspective" id="why-${p.id}" hidden></div><div class="foot" id="status-${p.id}"></div>${soulCard(p)}<details class="info"><summary>Personal memory</summary><div id="mem-${p.id}"></div></details>
  ${replay?`<details class="info"><summary>Video files</summary>${p.tracks.filter(t=>t.verified).map(t=>`<p><a download="${esc(p.name)}-${t.file.split('/').pop()}" href="${base()+t.file}">${t.file.split('/').pop()} · ${fmt(t.duration/1000)}</a></p>`).join('')}</details>`:''}</article>`).join('')
 }
 for(const p of m.people){
  if(focused&&focused!==p.id)continue
  const img=$('img-'+p.id),gap=$('gap-'+p.id)
  if(img&&p.frame&&img.dataset.stamp!==String(p.frame)){
   img.dataset.stamp=p.frame;img.onload=()=>gap.hidden=true
   img.src=base()+p.id+'.png?v='+p.frame
  }
  if(img&&p.status==='Private sign-in'){gap.hidden=false;gap.textContent='Private sign-in · recording paused'}
  if(img&&!p.frame)gap.textContent=live?'Waiting for verified screen':'No capture'
  const age=p.frame?Math.floor((Date.now()-p.frame)/1000):0
  $('status-'+p.id).textContent=(live&&p.status==='Rotating clip'&&p.tracks.at(-1)?.recording?'Waiting for next check':p.status)+(live&&age>10?' · stale '+age+'s':!live?' · '+(p.coverage||0)+'% video coverage':'')
  if(!replay)perspective(p,Infinity)
 }
 $('downloads').innerHTML=['events.jsonl','memory-changes.jsonl','relationships.jsonl','manifest.json',...(m.captions?['desk.vtt']:[]),...(!live?['analysis.md',...(m.index?['video-index.md']:[])]:[])].map(f=>`<a href="${base()+f}">${f}</a>`).join('')
 $('events').innerHTML=events.filter(e=>e.kind!=='recall'&&(!focused||e.actor===focused)).reverse().map(e=>{
  const p=m.people.find(p=>p.id===e.actor)
  const note=e.recall?'Cites #'+e.recall.split('/').pop()+(e.recall.startsWith(m.id)?'':' · earlier run'):e.kind==='reserved'?'One-use action':e.outcome||e.kind
  return `<button class="event" data-t="${e.elapsed_ms/1000}" ${replay?'':'disabled'}><span class="mono">${when(e.utc)}</span><strong>${esc(p?.name||e.actor)}</strong><span>${esc(e.choice||e.exchange?.choice||e.kind)+(e.exchange?.message?'<small>'+esc(e.exchange.message.text)+'</small>':'')}${e.motive?'<small>'+esc(e.motive)+'</small>':''}</span><small>${esc(note)}</small></button>`
 }).join('')
 if(replay)sync()
}
$('tiles').onclick=e=>{const b=e.target.closest('[data-person]');if(b){focused=focused?'':b.dataset.person;draw()}}
let watched={}
try{watched=JSON.parse(localStorage.getItem('world-review')||'{}')}catch{}
function markWatched(){
 watched[data.m.id]=!watched[data.m.id]
 try{localStorage.setItem('world-review',JSON.stringify(watched))}catch{}
 $('watched').textContent=watched[data.m.id]?'✓ Watched':'Mark watched'
}
$('watched').onclick=markWatched
function sync(){
 if(data)deskAt(Math.round(position*1000))
 const m=data?.m
 if(!m||busy(m)||$('transport').hidden)return
 $('time').textContent=fmt(position)+' / '+fmt(m.minutes*60)
 $('seek').value=position
 $('play').textContent=playing?'Pause':'Play'
 for(const p of m.people){
  perspective(p,Math.round(position*1000))
  const video=$('v-'+p.id)
  if(!video)continue
  const now=m.start+position*1000,t=p.tracks.find(x=>x.verified&&x.start<=now&&now<Math.min(x.end??Infinity,x.start+x.duration))
  const gap=$('gap-'+p.id)
  gap.hidden=!!t
  if(!t){
   video.pause()
   if(p.privateIntervals?.some(i=>now>=i.start&&now<i.end)){
    gap.textContent='Private sign-in · recording paused'
    delete gap.dataset.still
    continue
   }
   const still=p.tracks.flatMap(x=>x.stills||[]).reverse().find(s=>s.at<=now&&now-s.at<4200)
   if(still){
    if(gap.dataset.still!==still.file){
     gap.dataset.still=still.file
     gap.innerHTML='<img src="'+base()+still.file+'" alt="Timestamped mobile still"><span>Still · '+when(still.at)+' '+esc(worldMeta.timezoneLabel)+' · video gap</span>'
    }
   }else{gap.textContent='No recorded frame · '+fmt(position);delete gap.dataset.still}
   continue
  }
  if(video.dataset.clip!==t.file){video.dataset.clip=t.file;video.src=base()+t.file;video.onloadedmetadata=sync}
  if(video.readyState<1)continue
  const target=(now-t.start)/1000
  if(Math.abs(video.currentTime-target)>(playing?.45:.04))video.currentTime=target
  video.playbackRate=Number($('speed').value)
  if(playing&&video.paused)video.play().catch(()=>{})
  if(!playing)video.pause()
 }
}
function skipGap(){
 const tracks=data.m.people.filter(p=>!focused||focused===p.id).flatMap(p=>p.tracks).filter(t=>t.verified)
 const now=data.m.start+position*1000
 if(tracks.some(t=>t.start<=now&&now<Math.min(t.end,t.start+t.duration)))return
 const next=Math.min(...tracks.filter(t=>t.start>now).map(t=>t.start))
 if(Number.isFinite(next))position=(next-data.m.start)/1000
}
$('notes').onclick=$('chapters').onclick=$('events').onclick=e=>{const b=e.target.closest('[data-t]');if(!b)return;position=+b.dataset.t;playing=false;history.replaceState(null,'','/?run='+data.m.id+'&t='+position);sync();$('transport').scrollIntoView()}
$('seek').oninput=e=>{position=+e.target.value;sync()}
$('speed').onchange=sync
$('play').onclick=()=>{if(position>=data.m.minutes*60)position=0;playing=!playing;last=performance.now();sync()}
setInterval(()=>{
 if(!playing||!data)return
 const now=performance.now();position+=(now-last)/1000*Number($('speed').value);last=now
 skipGap()
 if(position>=data.m.minutes*60){position=data.m.minutes*60;playing=false;if(!watched[data.m.id])markWatched()}
 sync()
},130)
async function refresh(){
 if(loading)return
 const rev=revision
 loading=true
 try{
  const {runs,android,world}=await get('/runs')
  if(rev!==revision)return
  applyMeta(world)
  $('world').setAttribute('aria-pressed',page==='world')
  $('archive').setAttribute('aria-pressed',page!=='world')
  $('library').hidden=page!=='archive';$('watch').hidden=page==='archive'
  if(page==='archive'){$('setup').hidden=true;library(runs);return}
  const m=selected?runs.find(m=>m.id===selected):runs[0]
  const wasHidden=$('setup').hidden
  $('setup').hidden=page!=='world'||runs.some(busy)
  if(wasHidden!==$('setup').hidden)showStorage()
  if(!m){$('title').textContent='Start a world';$('state').textContent='Ready';if(worldMeta.usesMobile&&!android)$('error').textContent='Mobile device binding is missing for mobile personas.';return}
  if(!busy(m)&&data?.m.id===m.id&&!busy(data.m)&&data.m.index===m.index)return
  const next=await get('/run/'+m.id+'/data')
  if(rev!==revision)return
  data=next;draw()
  if(worldMeta.usesMobile&&!android&&!busy(m))$('error').textContent+=' Mobile device binding is missing.'
 }catch(e){$('error').textContent=e.message}
 finally{loading=false;if(rev!==revision)refresh()}
}
refresh();setInterval(refresh,2500)
