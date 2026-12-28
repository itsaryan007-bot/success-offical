/* quizzes.js - QUIZES button: published list, instructions, attempt, result, review, leaderboard */
let quizCat='english',lastQuizzes=[];
async function loadQuizzes(){ // QUIZES tab: two sections, English and General Awareness
  const box=$('t-quizzes');
  if(!initData){box.innerHTML='<div class="card">Open this page inside Telegram from @EdgeQuiz_bot to continue.</div>';finishSplash();return}
  box.innerHTML='<div class="card muted">Loading…</div>';
  try{const d=await api('list');lastQuizzes=d.quizzes;updatePublishedCount(d.quizzes.length);renderQuizzes()}
  catch(e){box.innerHTML=`<div class="card">Could not load quizzes: ${esc(e.message)}</div>`}finally{finishSplash()}
}
let quizPath=''; // folder we are inside, e.g. "Vocabulary/Idioms" (folders can hold folders)
const segs=f=>f?String(f).split('/').filter(Boolean):[];
function renderQuizzes(){ // section -> folder -> folder -> quizzes, like a file manager
  const catOf=x=>CATS[x.category]?x.category:'english',inCat=c=>lastQuizzes.filter(x=>catOf(x)===c),items=inCat(quizCat),here=segs(quizPath);
  const under=items.filter(x=>{const s=segs(x.folder);return here.every((p,i)=>s[i]===p)});
  const direct=under.filter(x=>segs(x.folder).length===here.length),kids={};
  under.forEach(x=>{const s=segs(x.folder);if(s.length>here.length){const n=s[here.length];kids[n]=(kids[n]||0)+1}});
  const names=Object.keys(kids).sort((a,b)=>a.localeCompare(b));
  let html=`<div class="lb-tabs">${Object.keys(CATS).map(c=>`<button class="${c===quizCat?'on':''}" data-act="qcat" data-c="${c}">${CATS[c]} (${inCat(c).length})</button>`).join('')}</div>`;
  if(here.length)html+=`<div class="crumbs"><button class="crumb" data-act="fpath" data-p="">${CATS[quizCat]}</button>${here.map((n,i)=>`<i>›</i><button class="crumb" data-act="fpath" data-p="${esc(here.slice(0,i+1).join('/'))}">${esc(n)}</button>`).join('')}</div>`;
  html+=names.map(n=>`<button class="folder-head" data-act="fpath" data-p="${esc([...here,n].join('/'))}"><span>📁 ${esc(n)}</span><i>${kids[n]} ›</i></button>`).join('');
  html+=direct.map(x=>card(x,false)).join('');
  if(!names.length&&!direct.length)html+=`<div class="card muted">No quizzes ${here.length?'in this folder':'in '+CATS[quizCat]} yet.</div>`;
  $('t-quizzes').innerHTML=html;
}
actions.fpath=d=>{quizPath=d.p;renderQuizzes()};
actions.qcat=d=>{quizCat=d.c;quizPath='';renderQuizzes()};

async function loadList(el,action){
  const box=$('t-'+el);
  if(!initData){box.innerHTML='<div class="card">Open this page inside Telegram from @EdgeQuiz_bot to continue.</div>';finishSplash();return}
  box.innerHTML='<div class="card muted">Loading…</div>';
  try{
    const d=await api(action);if(el==='quizzes')updatePublishedCount(d.quizzes.length);
    box.innerHTML=d.quizzes.length?d.quizzes.map(q=>card(q,el==='mine')).join(''):
      `<div class="card muted">${el==='mine'?'You have not created any quiz yet. Use the Create tab.':'No published quizzes yet.'}</div>`;
  }catch(e){box.innerHTML=`<div class="card">Could not load quizzes: ${esc(e.message)}</div>`}finally{finishSplash()}
}
function card(q,mine){
  quizMap[q.id]=q;
  const dur=q.duration_seconds>0?Math.round(q.duration_seconds/60)+' min':'No overall timer';
  const id=esc(q.id);
  return `<div class="card"><div class="qhead"><b>${esc(q.title)}</b>${q.kind==='mock'&&!mine?'<span class="pill ok">🧪 Mock</span>':q.is_closed?'<span class="pill wrong">🔒 Closed</span>':mine?`<span class="pill ${q.is_published?'ok':''}">${q.is_published?'Published':(q.is_owner?'Draft':'Private')}</span>`:''}</div>
  <p class="muted">${q.question_count} questions · ${dur}${q.best_score!=null?` · Best score ${fmtNum(q.best_score)}`:''}</p>
  ${q.in_progress?`<button class="btn sm" data-act="resume" data-id="${id}" data-code="${esc(q.code)}" data-title="${esc(q.title)}">${q.in_progress.paused?'⏸ Paused · Resume':'▶️ Resume'} · ${q.in_progress.answered}/${q.question_count}${q.in_progress.remaining_seconds!=null?' · '+fmtTime(q.in_progress.remaining_seconds)+' left':''}</button>`:`<button class="btn sm" data-act="intro" data-id="${id}" ${q.is_closed&&!q.can_manage?'disabled':''}>${q.attempts?'Retake':'Start'}</button>`}
  ${q.last_attempt_id?`<button class="btn sm secondary" data-act="last" data-att="${esc(q.last_attempt_id)}">Last result</button>`:''}
  <button class="btn sm secondary" data-act="lb" data-id="${id}">Leaderboard</button>
  <button class="btn sm secondary" data-act="share" data-id="${id}">📤 Share</button>
  ${mine&&q.can_manage?libraryButtons(q):''}</div>`;
}

/* ---------- intro ---------- */
function showIntro(q){
  cur={quiz:q};
  const dur=q.duration_seconds>0?Math.round(q.duration_seconds/60)+' min':'No limit';
  $('v-intro').innerHTML=`<div class="card"><h2>${esc(q.title)}</h2>
  <div class="stats"><div><b>${q.question_count}</b><span>Questions</span></div><div><b>${dur}</b><span>Time</span></div>
  <div><b>+${fmtNum(q.marks_per_question)} / −${fmtNum(q.negative_marks)}</b><span>Marking</span></div></div>
  <ul class="rules"><li>Each question has one correct answer. Tap an option again to clear it.</li>
  <li>Unanswered questions score 0. Marks per question can vary.</li>
  <li>Answers are saved as you go. If you leave, you can resume the same attempt.</li>
  ${q.duration_seconds>0?'<li>The quiz submits automatically when time ends.</li>':'<li>Some quizzes use a time limit per question and move on automatically.</li>'}
  <li>You can retake the quiz. Your best attempt counts on the leaderboard.</li></ul>
  ${q.is_closed&&!q.can_manage?'<p class="muted">🔒 This quiz is closed.</p>':'<button class="btn" id="goBtn" data-act="go">Start quiz</button>'}
  <button class="btn secondary" data-act="home">Back</button></div>`;
  show('intro');
}
async function startQuiz(){
  const b=$('goBtn');b.disabled=true;b.textContent='Starting…';
  try{begin(await api('start',{quiz_id:cur.quiz.id,code:cur.quiz.code}));localStorage.setItem(attemptKey,String(Number(localStorage.getItem(attemptKey)||0)+1));$('attemptCount').textContent=localStorage.getItem(attemptKey)}
  catch(e){notify(e.message);b.disabled=false;b.textContent='Start quiz'}
}

/* ---------- attempt ---------- */
function begin(d){
  Object.assign(cur,{att:d.attempt_id,title:d.title,qs:d.questions,ans:d.answers||{},mode:d.mode,idx:0,busy:false,done:false});
  cur.endAt=d.remaining_seconds==null?null:Date.now()+d.remaining_seconds*1000;
  if(cur.mode==='perq'||d.resumed){const i=cur.qs.findIndex(q=>!cur.ans[q.id]);cur.idx=i<0?(d.resumed?cur.qs.length-1:0):i} // resume: continue at the first unanswered question
  clearInterval(cur.timer);enterQ();show('attempt');
  cur.timer=setInterval(tick,500);tick();
}
function enterQ(){
  const q=cur.qs[cur.idx];
  cur.qEnd=(cur.mode==='perq'&&q.time_limit_seconds)?Date.now()+q.time_limit_seconds*1000:null;
  renderQ();
}
function renderQ(){
  const q=cur.qs[cur.idx],sel=cur.ans[q.id],total=cur.qs.length,answered=Object.keys(cur.ans).length;
  const text=(lang==='hi'&&q.question_hi)?q.question_hi:q.question_en;
  const last=cur.idx===total-1,perq=cur.mode==='perq';
  $('v-attempt').innerHTML=`<div class="bar">
  <div class="barrow"><b>${esc(cur.title)}</b><span class="chips"><button class="chip" data-act="pause">⏸ Pause</button><button class="chip" data-act="lang">${lang==='en'?'हिंदी':'English'}</button></span></div>
  <div class="barrow"><span>Question ${cur.idx+1} of ${total} · ${answered} answered</span><span id="timer" class="timer"></span></div>
  <div class="prog"><i style="width:${(cur.idx+1)/total*100}%"></i></div></div>
  <div class="card">
  <div>${q.subject?`<span class="pill">${esc(q.subject)}</span>`:''}${q.chapter?`<span class="pill">${esc(q.chapter)}</span>`:''}${q.difficulty?`<span class="pill">${esc(q.difficulty)}</span>`:''}<span class="pill">+${fmtNum(q.marks)} / −${fmtNum(q.negative)}</span></div>
  <div class="qtext">${esc(text)}</div>${img(q.question_image_url)}
  ${q.options.map((o,i)=>`<button class="opt ${sel===o.key?'sel':''}" data-act="pick" data-key="${o.key}"><span class="k">${LET[i]}</span><span>${esc(o.text)}${img(o.image,'oimg')}</span></button>`).join('')}
  </div>
  <div class="nav">
  ${perq?'':`<button class="btn secondary" data-act="prev" ${cur.idx===0?'disabled':''}>Previous</button><button class="btn secondary" data-act="palette">Questions</button>`}
  ${perq?(last?'<button class="btn" data-act="submit">Finish</button>':'<button class="btn" data-act="next">Next</button>'):(last?'':'<button class="btn" data-act="next">Next</button>')}
  </div>
  ${perq?'':'<div class="nav" style="margin-top:8px"><button class="btn secondary" data-act="submit">Submit quiz</button></div>'}`;
  tick();
}
function tick(){
  if(!cur.att||cur.done||cur.busy)return;
  let left=null;
  if(cur.mode==='overall')left=Math.ceil((cur.endAt-Date.now())/1000);
  else if(cur.mode==='perq'&&cur.qEnd)left=Math.ceil((cur.qEnd-Date.now())/1000);
  const t=$('timer');
  if(t&&left!==null){t.textContent='⏱ '+fmtTime(left);t.classList.toggle('low',left<=30)}
  if(left!==null&&left<=0){cur.mode==='overall'?submit(true):advance()}
}
function advance(){if(cur.idx<cur.qs.length-1){cur.idx++;enterQ()}else submit(true)}
function pick(key){
  const q=cur.qs[cur.idx];
  if(cur.ans[q.id]===key){delete cur.ans[q.id];key=null}else cur.ans[q.id]=key;
  renderQ();
  api('answer',{attempt_id:cur.att,question_id:q.id,selected:key}).then(r=>{if(r.expired&&!cur.done)submit(true)}).catch(()=>{});
}
function openPalette(){
  $('palette').innerHTML=sheetHTML('Questions',`<p class="muted sm">Highlighted = answered. Outlined = current.</p>
  <div class="grid">${cur.qs.map((q,i)=>`<button data-act="goto" data-i="${i}" class="${cur.ans[q.id]?'done':''} ${i===cur.idx?'now':''}">${i+1}</button>`).join('')}</div>`);
  $('palette').hidden=false;
}
async function submit(auto){
  if(cur.busy||cur.done)return;
  if(!auto){
    const un=cur.qs.length-Object.keys(cur.ans).length;
    if(!await ask(un?`${un} question(s) are unanswered. Submit now?`:'Submit your answers?'))return;
    if(cur.busy||cur.done)return;
  }
  cur.busy=true;clearInterval(cur.timer);$('palette').hidden=true;
  $('v-attempt').innerHTML='<div class="card center">Submitting your answers…</div>';
  try{const r=await api('submit',{attempt_id:cur.att,answers:cur.ans});cur.done=true;renderResult(r)}
  catch(e){
    cur.busy=false;
    $('v-attempt').innerHTML=`<div class="card center"><h2>Could not submit</h2><p class="muted">${esc(e.message)}</p><button class="btn" data-act="retry">Try again</button></div>`;
  }
}

/* ---------- result + review ---------- */
function renderResult(r){
  cur.res=r;cur.shown=0;const el=$('v-result');
  if(r.hidden){
    el.innerHTML=`<div class="card center"><h2>Submitted ✓</h2><p class="muted">The quiz creator has hidden results for this quiz.</p><button class="btn" data-act="home">Back to quizzes</button></div>`;
    show('result');return;
  }
  el.innerHTML=`<div class="card center"><div class="muted">${esc(r.title)}</div>
  <div class="big">${fmtNum(r.score)}<small> / ${fmtNum(r.total_marks)}</small></div>
  <p class="muted">${r.rank?`Rank #${r.rank} of ${r.participants} · `:''}Time taken ${fmtTime(r.time_taken_seconds)}</p>
  <div class="stats"><div class="g"><b>${r.correct}</b><span>Correct</span></div><div class="r"><b>${r.wrong}</b><span>Wrong</span></div><div><b>${r.unanswered}</b><span>Unanswered</span></div></div>
  <button class="btn" data-act="lb" data-id="${esc(r.quiz_id)}">Leaderboard</button>
  <button class="btn secondary" data-act="home">Back to quizzes</button></div>
  <div class="barrow" style="padding:0 4px"><b>Review answers</b><button class="chip" data-act="lang">${lang==='en'?'हिंदी':'English'}</button></div>
  <div id="review"></div><div id="more" class="center"></div>`;
  show('result');moreReview();
}
function reviewItem(x){
  const text=(lang==='hi'&&x.question_hi)?x.question_hi:x.question_en;
  const ex=(lang==='hi'&&x.explanation_hi)?x.explanation_hi:x.explanation_en;
  const label={correct:'Correct',wrong:'Wrong',unanswered:'Skipped'}[x.status];
  return `<div class="card rv ${x.status}"><div class="rvh"><b>Q${x.n}</b><span class="pill ${x.status}">${label}</span><span class="muted">${x.marks>0?'+':''}${fmtNum(x.marks)}</span></div>
  <div class="qtext">${esc(text)}</div>${img(x.question_image_url)}
  ${x.options.map((o,i)=>{const right=o.key===x.correct,bad=o.key===x.selected&&!right;
    return `<div class="ro ${right?'right':''} ${bad?'wrong':''}"><span class="k">${LET[i]}</span><span>${esc(o.text)}${img(o.image,'oimg')}${right?' ✓':''}${bad?' ✗ your answer':''}</span></div>`}).join('')}
  ${ex?`<div class="exp">💡 ${esc(ex)}</div>`:''}</div>`;
}
function moreReview(){
  const rv=cur.res.review,n=cur.shown;
  $('review').insertAdjacentHTML('beforeend',rv.slice(n,n+20).map(reviewItem).join(''));
  cur.shown=Math.min(rv.length,n+20);
  $('more').innerHTML=cur.shown<rv.length?`<button class="btn secondary" data-act="more">Show more (${rv.length-cur.shown} left)</button>`:'';
}
function rerenderReview(){$('review').innerHTML='';const s=cur.shown;cur.shown=0;while(cur.shown<s)moreReview()}

/* ---------- leaderboard ---------- */
async function showLb(id){
  $('v-lb').innerHTML='<div class="card muted">Loading leaderboard…</div>';show('lb');
  try{
    const d=await api('leaderboard',{quiz_id:id,code:quizMap[id]?.code});
    $('v-lb').innerHTML=`<div class="card"><h2>🏆 ${esc(d.title)}</h2>${d.hidden?'<p class="muted">The creator has hidden results and the leaderboard for this quiz.</p>':
      d.top.length?`<p class="muted">${d.participants} learner(s)${d.my_rank?` · You are #${d.my_rank}`:''}. Best attempt per learner.</p>
      <div class="lb-list" style="max-height:none">${d.top.map(r=>lbRow(r,false)).join('')}</div>`:
      '<p class="muted">No submitted attempts yet. Be the first!</p>'}
    <button class="btn secondary" data-act="home">Back</button></div>`;
  }catch(e){$('v-lb').innerHTML=`<div class="card">${esc(e.message)}<br><button class="btn secondary" data-act="home">Back</button></div>`}
}

actions.intro=d=>showIntro(quizMap[d.id]);
actions.go=()=>startQuiz();
actions.lb=d=>showLb(d.id);
actions.last=async d=>{try{cur={};renderResult(await api('result',{attempt_id:d.att}))}catch(err){notify(err.message)}};
actions.lang=()=>{lang=lang==='en'?'hi':'en';if(curView==='attempt'&&cur.qs&&!cur.busy)renderQ();else if(curView==='result'&&cur.res&&!cur.res.hidden)renderResult2()};
actions.pick=d=>pick(d.key);
actions.prev=()=>{if(cur.idx>0){cur.idx--;enterQ()}};
actions.next=()=>{if(cur.idx<cur.qs.length-1){cur.idx++;enterQ()}};
actions.palette=()=>openPalette();
actions.goto=d=>{cur.idx=+d.i;$('palette').hidden=true;enterQ()};
actions.closepal=()=>{$('palette').hidden=true};
actions.submit=()=>submit(false);
actions.retry=()=>submit(true);
actions.more=()=>moreReview();
function renderResult2(){const s=cur.shown;renderResult(cur.res);while(cur.shown<s)moreReview()}

/* resume an unfinished attempt (Library / Quizzes list / Home card) */
async function resumeQuiz(info){
  cur={quiz:info};
  try{begin(await api('start',{quiz_id:info.id,code:info.code}))}
  catch(e){notify(e.message)}
}
actions.resume=d=>resumeQuiz({id:d.id,code:d.code,title:d.title});

/* pause: the clock is frozen on the server and the quiz can be continued from the Mini App or the bot (/resume) */
async function pauseQuiz(){
  if(cur.busy||cur.done)return;
  cur.busy=true;clearInterval(cur.timer);$('palette').hidden=true;
  try{await api('pause',{attempt_id:cur.att,answers:cur.ans})}
  catch(e){cur.busy=false;cur.timer=setInterval(tick,500);notify('Could not pause: '+e.message);return}
  cur.done=true;
  $('v-attempt').innerHTML=`<div class="card center"><h2>⏸ Quiz paused</h2><p class="muted">Your time is stopped. Continue any time from here, the Quizzes list, Home, or the bot with /resume.</p>
  <button class="btn" data-act="resumeq">▶️ Resume now</button><button class="btn secondary" data-act="home">Back to quizzes</button></div>`;
}
actions.pause=()=>pauseQuiz();
actions.resumeq=()=>{const i=cur.quiz;if(i)resumeQuiz(i);else tab('quizzes')};
