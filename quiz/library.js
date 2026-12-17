/* library.js - LIBRARY button: my quizzes, publish / unpublish, bot link + group link */
const loadLibrary=()=>loadList('mine','mine');

function libraryButtons(q){
  const id=esc(q.id);
  return `<button class="btn sm secondary" data-act="pub" data-id="${id}" data-pub="${q.is_published?0:1}">${q.is_published?'Unpublish':'Publish'}</button>
  <button class="btn sm secondary" data-act="copylink" data-url="${esc(linkBot(q.code))}">🔗 Bot link</button>
  <button class="btn sm secondary" data-act="copylink" data-url="${esc(linkGroup(q.code))}">👥 Group link</button>
  <button class="btn sm secondary" data-act="copy" data-code="${esc(q.code)}">Code: ${esc(q.code)}</button>`;
}

actions.pub=async d=>{try{await api('publish',{quiz_id:d.id,publish:d.pub==='1'});loadLibrary()}catch(err){notify(err.message)}};
actions.copylink=d=>{navigator.clipboard?.writeText(d.url).then(()=>notify('Link copied:\n'+d.url)).catch(()=>notify(d.url))};
actions.copy=d=>{navigator.clipboard?.writeText(d.code).then(()=>notify('Quiz code copied: '+d.code)).catch(()=>notify('Quiz code: '+d.code))};
