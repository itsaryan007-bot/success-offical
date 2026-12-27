/* core.js - shared by every button: settings, helpers, api, navigation, click router, boot */
const API='https://zsrybfrnvxzdszxcovxi.supabase.co/functions/v1/quiz-api2';
const APIKEY='sb_publishable_zs76rYXV78qbCFy4E81JXA_bOMJkQEz';
const tg=window.Telegram?.WebApp; tg?.ready(); tg?.expand();
const initData=tg?.initData||'';
const user=tg?.initDataUnsafe?.user;
const startParam=(tg?.initDataUnsafe?.start_param||new URLSearchParams(location.search).get('code')||'').replace(/^quiz_/i,'');
const BOT='EdgeQuiz_bot';
const CATS={english:'English',ga:'General Awareness',mock:'Mocks'}; // sections of the QUIZES tab
const sheetHTML=(title,body)=>`<div><div class="sheet-head"><h2>${title}</h2><button class="x-btn" data-act="closepal" aria-label="Close">✕</button></div><div class="sheet-body">${body}</div></div>`;
let isOwner=false; // set from the server (whoami); only the owner gets the total-time option
const linkBot=c=>`https://t.me/${BOT}?start=${c}`, linkGroup=c=>`https://t.me/${BOT}?startgroup=${c}`;
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl=u=>/^https?:\/\//i.test(u||'')?u:'';
const img=(u,c='qimg')=>safeUrl(u)?`<img class="${c}" src="${esc(safeUrl(u))}" alt="" loading="lazy">`:'';
const fmtTime=s=>{s=Math.max(0,Math.round(s||0));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')};
const fmtNum=n=>Number(n).toFixed(2).replace(/\.?0+$/,'');
const notify=m=>tg?.showAlert?tg.showAlert(m):alert(m);
const ask=m=>new Promise(res=>{if(tg?.showConfirm)tg.showConfirm(m,res);else res(confirm(m))});
const LET=['A','B','C','D'];
let lang='en', curView='home', curTab='quizzes', cur={}, quizMap={};

async function api(action,data={}){
  const r=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json',apikey:APIKEY},body:JSON.stringify({action,initData,...data})});
  const j=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(j.error||'Request failed');
  return j;
}
function show(v){curView=v;document.querySelectorAll('.view').forEach(x=>x.hidden=x.id!=='v-'+v);$('palette').hidden=true;window.scrollTo(0,0)}

/* ---------- home: lists ---------- */
function tab(t){
  if(t==='home'){curTab='home';show('home');$('dashboard').hidden=false;['quizzes','mine','create'].forEach(n=>$('t-'+n).hidden=true);setActiveNav('home');if(typeof refreshHome==='function')refreshHome();return;}
  $('dashboard').hidden=true;curTab=t;show('home');const section=t==='mine'?'mine':t;
  document.querySelectorAll('.tabs button').forEach(b=>b.classList.toggle('on',b.dataset.tab===section));
  ['quizzes','mine','create'].forEach(n=>$('t-'+n).hidden=n!==section);setActiveNav(t);
  if(t==='quizzes')loadQuizzes();if(t==='mine')loadLibrary();
}
function setActiveNav(t){document.querySelectorAll('.bottom-nav [data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===t));const m=$('moreBtn');if(m)m.classList.toggle('active',t==='more');}

/* ---------- click router: each file registers its own actions ---------- */
const actions={};
document.addEventListener('click',async e=>{
  const t=e.target.closest('[data-tab],[data-act]');if(!t)return;
  if(t.dataset.tab){tab(t.dataset.tab);return}
  const fn=actions[t.dataset.act];if(fn)await fn(t.dataset,t);
});
actions.home=()=>{cur.timer&&clearInterval(cur.timer);tab(curTab==='mine'?'mine':'quizzes')};

/* ---------- boot (called once after every file has loaded) ---------- */
async function boot(){let deep=null;if(initData&&startParam){try{deep=(await api('list',{code:startParam})).quizzes[0]||null}catch(e){}}
tab('home');if(initData){try{isOwner=!!(await api('whoami')).is_owner;$('durWrap').hidden=!isOwner;$('mockGen').hidden=!isOwner}catch(e){}try{const d=await api('list');updatePublishedCount(d.quizzes?.length||0)}catch(e){}}finishSplash();
const resultId=new URLSearchParams(location.search).get('result'); // "Review in Mini App" button of the bot
if(resultId&&initData){try{cur={};renderResult(await api('result',{attempt_id:resultId}));return}catch(e){notify(e.message)}}
if(deep){quizMap[deep.id]=deep;showIntro(deep)}
else{const goTab=new URLSearchParams(location.search).get('tab');if(['quizzes','mine','create'].includes(goTab))tab(goTab)} // bot buttons like /create open a tab directly
}
