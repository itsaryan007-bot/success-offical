/* library.js - LIBRARY button: my quizzes, share, publish (owner only), close / reopen, delete */
const loadLibrary=()=>loadList('mine','mine');

function libraryButtons(q){
  const id=esc(q.id);
  return `${q.is_owner?`<button class="btn sm secondary" data-act="pub" data-id="${id}" data-pub="${q.is_published?0:1}">${q.is_published?'Unpublish':'Publish'}</button>`:'<span class="pill">🔒 Private · link only</span>'}
  <button class="btn sm secondary" data-act="closeq" data-id="${id}" data-close="${q.is_closed?0:1}">${q.is_closed?'🔓 Reopen':'🔒 Close'}</button>
  <button class="btn sm secondary" data-act="delq" data-id="${id}">🗑 Delete</button>
  <button class="btn sm secondary" data-act="copy" data-code="${esc(q.code)}">Code: ${esc(q.code)}</button>`;
}

/* ---------- share sheet (Telegram, WhatsApp, copy) ---------- */
const shareText=q=>`🎯 ${q.title}\n${q.question_count??''} questions\n\n▶️ Play on Telegram:\n${linkBot(q.code)}\n\n👥 Use in a group:\n${linkGroup(q.code)}`;
function openExternal(u){if(tg?.openLink)tg.openLink(u);else window.open(u,'_blank')}
function openShare(q){
  quizMap[q.id]=q;
  $('palette').innerHTML=`<div><h2>📤 Share quiz</h2><p class="muted sm">${esc(q.title)}</p>
  <button class="btn" data-act="shtg" data-id="${esc(q.id)}" style="width:100%">Share on Telegram</button>
  <button class="btn" data-act="shwa" data-id="${esc(q.id)}" style="width:100%;background:#25d366">Share on WhatsApp</button>
  <button class="btn secondary" data-act="copylink" data-url="${esc(linkBot(q.code))}" style="width:100%">Copy bot link</button>
  <button class="btn secondary" data-act="copylink" data-url="${esc(linkGroup(q.code))}" style="width:100%">Copy group link</button>
  <button class="btn secondary" data-act="closepal" style="width:100%">Close</button></div>`;
  $('palette').hidden=false;
}

actions.share=d=>{const q=quizMap[d.id];if(q)openShare(q)};
actions.shtg=d=>{
  const q=quizMap[d.id];if(!q)return;
  const u='https://t.me/share/url?url='+encodeURIComponent(linkBot(q.code))+'&text='+encodeURIComponent(`🎯 ${q.title}\n${q.question_count??''} questions\n\n👥 Use in a group:\n${linkGroup(q.code)}`);
  if(tg?.openTelegramLink)tg.openTelegramLink(u);else openExternal(u);
};
actions.shwa=d=>{const q=quizMap[d.id];if(q)openExternal('https://wa.me/?text='+encodeURIComponent(shareText(q)))};
actions.pub=async d=>{try{await api('publish',{quiz_id:d.id,publish:d.pub==='1'});loadLibrary()}catch(err){notify(err.message)}};
actions.closeq=async d=>{try{await api('close',{quiz_id:d.id,close:d.close==='1'});loadLibrary()}catch(err){notify(err.message)}};
actions.delq=async d=>{
  if(!await ask('Delete this quiz and all its results? This cannot be undone.'))return;
  try{await api('delete',{quiz_id:d.id});delete quizMap[d.id];loadLibrary()}catch(err){notify(err.message)}
};
actions.copylink=d=>{navigator.clipboard?.writeText(d.url).then(()=>notify('Link copied:\n'+d.url)).catch(()=>notify(d.url))};
actions.copy=d=>{navigator.clipboard?.writeText(d.code).then(()=>notify('Quiz code copied: '+d.code)).catch(()=>notify('Quiz code: '+d.code))};
