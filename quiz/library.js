/* library.js - LIBRARY button: my quizzes, share, edit, publish into a section (owner), delete */
const loadLibrary=()=>loadList('mine','mine');

function libraryButtons(q){
  const id=esc(q.id);
  const pub=q.is_owner?`<button class="btn sm secondary" data-act="pubsheet" data-id="${id}">${q.is_published?'Section: '+esc(CATS[q.category||'english']):'Publish'}</button>`:'<span class="pill">🔒 Private · link only</span>';
  return `${pub}
  <button class="btn sm secondary" data-act="editq" data-id="${id}">✏️ Edit</button>
  <button class="btn sm secondary" data-act="delq" data-id="${id}">🗑 Delete</button>
  <button class="btn sm secondary" data-act="copy" data-code="${esc(q.code)}">Code: ${esc(q.code)}</button>`;
}

/* ---------- share sheet (Telegram, WhatsApp, copy) ---------- */
const shareText=q=>`🎯 ${q.title}\n${q.question_count??''} questions\n\n▶️ Play on Telegram:\n${linkBot(q.code)}\n\n👥 Use in a group:\n${linkGroup(q.code)}`;
function openExternal(u){if(tg?.openLink)tg.openLink(u);else window.open(u,'_blank')}
function openShare(q){
  quizMap[q.id]=q;
  $('palette').innerHTML=sheetHTML('📤 Share quiz',`<p class="muted sm">${esc(q.title)}</p>
  <button class="btn" data-act="shtg" data-id="${esc(q.id)}" style="width:100%">Share on Telegram</button>
  <button class="btn" data-act="shwa" data-id="${esc(q.id)}" style="width:100%;background:#25d366">Share on WhatsApp</button>
  <button class="btn secondary" data-act="copylink" data-url="${esc(linkBot(q.code))}" style="width:100%">Copy bot link</button>
  <button class="btn secondary" data-act="copylink" data-url="${esc(linkGroup(q.code))}" style="width:100%">Copy group link</button>`);
  $('palette').hidden=false;
}

/* ---------- publish into a section (owner only) ---------- */
function openPublish(q){
  $('palette').innerHTML=sheetHTML(q.is_published?'Change section':'Publish quiz',`<p class="muted sm">${esc(q.title)}<br>Choose where it appears in the QUIZES tab.</p>
  ${Object.keys(CATS).map(c=>`<button class="btn ${q.is_published&&(q.category||'english')===c?'':'secondary'}" data-act="pubto" data-id="${esc(q.id)}" data-c="${c}" style="width:100%">${CATS[c]}${q.is_published&&(q.category||'english')===c?' ✓':''}</button>`).join('')}
  ${q.is_published?`<button class="btn secondary" data-act="unpub" data-id="${esc(q.id)}" style="width:100%">Unpublish (remove from QUIZES)</button>`:''}`);
  $('palette').hidden=false;
}

/* ---------- edit sheet ---------- */
function openEdit(q){
  $('palette').innerHTML=sheetHTML('✏️ Edit quiz',`<label>Title</label><input id="edTitle" value="${esc(q.title)}">
  <label>Time per question (seconds, 10-120)</label><input id="edTime" type="number" min="10" max="120" value="${q.time_per_question||30}">
  ${isOwner?`<label>Total quiz time in the Mini App (minutes, 0 = use time per question)</label><input id="edDur" type="number" min="0" max="360" value="${Math.round((q.duration_seconds||0)/60)}">`:''}
  <label>Results</label><select id="edRes"><option value="1" ${q.show_results?'selected':''}>Show results</option><option value="0" ${q.show_results?'':'selected'}>Hide results</option></select>
  <label><input id="edSQ" type="checkbox" ${q.shuffle_questions?'checked':''} style="width:auto"> Shuffle questions</label>
  <label><input id="edSO" type="checkbox" ${q.shuffle_options?'checked':''} style="width:auto"> Shuffle options</label>
  <label><input id="edOpen" type="checkbox" ${q.is_closed?'':'checked'} style="width:auto"> Open for new attempts (untick to close the quiz)</label>
  <button class="btn" data-act="saveedit" data-id="${esc(q.id)}" style="width:100%">Save changes</button>`);
  $('palette').hidden=false;
}

actions.share=d=>{const q=quizMap[d.id];if(q)openShare(q)};
actions.shtg=d=>{
  const q=quizMap[d.id];if(!q)return;
  const u='https://t.me/share/url?url='+encodeURIComponent(linkBot(q.code))+'&text='+encodeURIComponent(`🎯 ${q.title}\n${q.question_count??''} questions\n\n👥 Use in a group:\n${linkGroup(q.code)}`);
  if(tg?.openTelegramLink)tg.openTelegramLink(u);else openExternal(u);
};
actions.shwa=d=>{const q=quizMap[d.id];if(q)openExternal('https://wa.me/?text='+encodeURIComponent(shareText(q)))};
actions.pubsheet=d=>{const q=quizMap[d.id];if(q)openPublish(q)};
actions.pubto=async d=>{try{await api('publish',{quiz_id:d.id,publish:true,category:d.c});$('palette').hidden=true;loadLibrary()}catch(err){notify(err.message)}};
actions.unpub=async d=>{try{await api('publish',{quiz_id:d.id,publish:false});$('palette').hidden=true;loadLibrary()}catch(err){notify(err.message)}};
actions.editq=d=>{const q=quizMap[d.id];if(q)openEdit(q)};
actions.saveedit=async d=>{
  const body={quiz_id:d.id,title:$('edTitle').value,time_per_question:Number($('edTime').value)||30,show_results:$('edRes').value==='1',
    shuffle_questions:$('edSQ').checked,shuffle_options:$('edSO').checked,is_closed:!$('edOpen').checked};
  if(isOwner)body.duration_minutes=Number($('edDur').value)||0;
  try{await api('edit_quiz',body);$('palette').hidden=true;loadLibrary()}catch(err){notify(err.message)}
};
actions.delq=async d=>{
  if(!await ask('Delete this quiz and all its results? This cannot be undone.'))return;
  try{await api('delete',{quiz_id:d.id});delete quizMap[d.id];loadLibrary()}catch(err){notify(err.message)}
};
actions.copylink=d=>{navigator.clipboard?.writeText(d.url).then(()=>notify('Link copied:\n'+d.url)).catch(()=>notify(d.url))};
actions.copy=d=>{navigator.clipboard?.writeText(d.code).then(()=>notify('Quiz code copied: '+d.code)).catch(()=>notify('Quiz code: '+d.code))};
