/* library.js - LIBRARY button: my quizzes, share, edit, publish into a section (owner), delete */
const loadLibrary=()=>loadList('mine','mine');

function libraryButtons(q){
  const id=esc(q.id);
  const pub=q.is_owner?`<button class="btn sm secondary" data-act="pubsheet" data-id="${id}">${q.is_published?'Section: '+esc(CATS[q.category||'english'])+(q.folder?' › '+esc(String(q.folder).split('/').join(' › ')):''):'Publish'}</button>`:'<span class="pill">🔒 Private · link only</span>';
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

/* ---------- publish: section, then a folder (folders can hold folders), owner only ---------- */
let pubSt=null;
function foldersOf(cat){ // every folder path used in that section, with its parents (e.g. A, A/B, A/B/C)
  const set=new Set();
  Object.values(quizMap).forEach(x=>{if(x.is_published&&(x.category||'english')===cat&&x.folder){const s=String(x.folder).split('/').filter(Boolean);s.forEach((_,i)=>set.add(s.slice(0,i+1).join('/')))}});
  return [...set].sort((a,b)=>a.localeCompare(b));
}
function openPublish(q,st){
  pubSt=st||{id:q.id,cat:q.is_published?(q.category||'english'):'english',folder:q.is_published?(q.folder||''):''};
  const fl=foldersOf(pubSt.cat);
  $('palette').innerHTML=sheetHTML(q.is_published?'Change section / folder':'Publish quiz',`<p class="muted sm">${esc(q.title)}</p>
  <label>Section</label>
  <div class="lb-tabs">${Object.keys(CATS).map(c=>`<button class="${c===pubSt.cat?'on':''}" data-act="pfcat" data-c="${c}">${CATS[c]}</button>`).join('')}</div>
  <label>Folder (pick where it goes)</label>
  <select id="pfFolder"><option value="">Top level (no folder)</option>${fl.map(f=>`<option value="${esc(f)}" ${pubSt.folder===f?'selected':''}>📁 ${esc(f.split('/').join(' › '))}</option>`).join('')}</select>
  <label>New folder inside it (optional)</label>
  <input id="pfNew" placeholder="e.g. Idioms  or  Vocabulary / Idioms / Set 1" maxlength="100">
  <p class="muted sm" id="pfPath"></p>
  <button class="btn" data-act="pubgo" style="width:100%">${q.is_published?'Save':'Publish'}</button>
  ${q.is_published?`<button class="btn secondary" data-act="unpub" data-id="${esc(q.id)}" style="width:100%">Unpublish (remove from QUIZES)</button>`:''}`);
  $('palette').hidden=false;pubPreview();
}
const pubFolder=()=>{const p=$('pfFolder').value,n=$('pfNew').value.split(/[\/›>]+/).map(x=>x.trim()).filter(Boolean).join('/');return [p,n].filter(Boolean).join('/')}; // "Vocabulary / Idioms / Set 1" makes three levels at once
function pubPreview(){const f=pubFolder();$('pfPath').textContent='It will be saved in: '+CATS[pubSt.cat]+(f?' › '+f.split('/').join(' › '):'')}
document.addEventListener('input',e=>{if(e.target.id==='pfNew')pubPreview()});
document.addEventListener('change',e=>{if(e.target.id==='pfFolder')pubPreview()});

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
actions.pfcat=d=>{const q=quizMap[pubSt.id];if(q)openPublish(q,{id:pubSt.id,cat:d.c,folder:''})};
actions.pubgo=async()=>{
  const folder=pubFolder();
  try{await api('publish',{quiz_id:pubSt.id,publish:true,category:pubSt.cat,folder});$('palette').hidden=true;loadLibrary()}catch(err){notify(err.message)}
};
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
