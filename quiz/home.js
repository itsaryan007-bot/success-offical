/* home.js - HOME button: profile, welcome card, counters, splash screen */
const displayName=user?([user.first_name,user.last_name].filter(Boolean).join(' ')||'Learner'):'Guest Learner';
$('profileName').textContent=displayName;$('welcomeName').textContent=displayName;$('userInitial').textContent=(displayName[0]||'U').toUpperCase();
if(user?.photo_url){$('userPhoto').src=user.photo_url;$('userPhoto').hidden=false;$('userInitial').hidden=true;}
const attemptKey='edge_quiz_attempts_'+(user?.id||'guest');$('attemptCount').textContent=localStorage.getItem(attemptKey)||'0';
function updatePublishedCount(n){$('publishedCount').textContent=String(n??'—')}

/* ---------- start ---------- */
let splashTimer=setInterval(()=>{const p=$('loadProgress');if(p)p.style.width=Math.min(88,(parseInt(p.style.width)||8)+7)+'%';},180);
function finishSplash(){if(window._splashFinished)return;window._splashFinished=true;clearInterval(splashTimer);$('loadProgress').style.width='100%';$('loadLabel').textContent='Ready';setTimeout(()=>$('splash').classList.add('done'),350);}

/* ---------- Home: overall leaderboard, resume card, links ---------- */
let glbPeriod={home:'all',full:'all'};
const medal=r=>['🥇','🥈','🥉'][r-1]||r;
const plural=(n,a,b)=>n===1?a:b;
const emptyMsg=t=>`<p class="muted sm" style="padding:10px">${esc(t)}</p>`;
const initialOf=n=>([...String(n||'?').trim()][0]||'?').toUpperCase();
const avHTML=r=>`<span class="av"><b>${esc(initialOf(r.name))}</b>${r.avatar?`<img src="${esc(API+'?avatar='+encodeURIComponent(r.avatar))}" alt="" loading="lazy" onerror="this.remove()">`:''}</span>`;
// one leaderboard row: rank, round profile picture, name, points
const lbRow=(r,tap)=>`<div class="lb-row ${r.me?'me':''}"${tap?' data-act="glbfull" style="cursor:pointer"':''}><span class="rk">${medal(r.rank)}</span>${avHTML(r)}<span class="nm">${esc(r.name)}</span><b>${fmtNum(r.score)}</b></div>`;
function glbRowsHTML(d,tap){
  if(!d.top.length)return emptyMsg('No results in this period yet. Attempt a quiz to appear here.');
  return d.top.map(r=>lbRow(r,tap)).join('');
}
function glbMeHTML(d){
  return d.my?`Your rank <b>#${d.my.rank}</b> of ${d.participants} · ${fmtNum(d.my.score)} marks · ${d.my.quizzes} ${plural(d.my.quizzes,'quiz','quizzes')}`
    :'You have no score in this period yet. Attempt a quiz to get ranked.';
}
/* Home shows only the top 3 plus your rank; the full top 20 opens behind View all */
async function loadGlb(target){
  const list=$(target==='home'?'homeLb':'glbList'),me=$(target==='home'?'homeLbMe':'glbMe');
  if(!initData){list.innerHTML=emptyMsg('Open this page inside Telegram to see the leaderboard.');me.innerHTML='';return}
  list.innerHTML=emptyMsg('Loading…');me.innerHTML='';
  try{const d=await api('global_leaderboard',{period:glbPeriod[target]});list.innerHTML=glbRowsHTML(target==='home'?{...d,top:d.top.slice(0,3)}:d,target==='home');me.innerHTML=glbMeHTML(d)}
  catch(e){list.innerHTML=emptyMsg(e.message)}
}
async function loadResume(){
  const box=$('resumeCard');box.innerHTML='';if(!initData)return;
  try{
    const d=await api('resume_list');
    box.innerHTML=(d.items||[]).map(r=>`<div class="home-card resume"><span class="eyebrow">${r.paused?'PAUSED · TAP TO CONTINUE':'CONTINUE WHERE YOU LEFT'}</span><h3>${esc(r.title)}</h3>
      <p class="muted">${r.answered}/${r.total} answered${r.remaining_seconds!=null?' · '+fmtTime(r.remaining_seconds)+' left':''}</p>
      <button class="btn" data-act="resume" data-id="${esc(r.quiz_id)}" data-code="${esc(r.code)}" data-title="${esc(r.title)}">▶️ Resume quiz</button></div>`).join('');
  }catch(e){}
}
function refreshHome(){loadResume();loadGlb('home')}
actions.glbp=d=>{
  glbPeriod[d.t]=d.p;
  document.querySelectorAll(`[data-act="glbp"][data-t="${d.t}"]`).forEach(b=>b.classList.toggle('on',b.dataset.p===d.p));
  loadGlb(d.t);
};
actions.openurl=d=>openExternal(d.url);
actions.opentg=d=>{if(tg?.openTelegramLink)tg.openTelegramLink(d.url);else openExternal(d.url)};
