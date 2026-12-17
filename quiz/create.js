/* create.js - CREATE button: quiz details, Excel import, create + publish */
/* ---------- create quiz (Excel import) ---------- */
let questions=[],lastCreated=null;
const aliases={"question (english)":"question_en","question":"question_en","question (hindi)":"question_hi","option a":"option_a","option b":"option_b","option c":"option_c","option d":"option_d","correct answer":"correct_answer","explanation (english)":"explanation_en","explanation english":"explanation_en","explanation (hindi)":"explanation_hi","explanation hindi":"explanation_hi","question image url":"question_image_url","option a image url":"option_a_image_url","option b image url":"option_b_image_url","option c image url":"option_c_image_url","option d image url":"option_d_image_url","subject":"subject","chapter":"chapter","difficulty":"difficulty","marks":"marks","negative marks":"negative_marks","time limit (seconds)":"time_limit_seconds"};
const hasVal=v=>v!==undefined&&v!==null&&String(v).trim()!=='';
const numOr=(v,d)=>hasVal(v)&&Number.isFinite(Number(v))?Number(v):d; // keeps an explicit 0
function normalizeRow(r){
  const o={};for(const[k,v]of Object.entries(r)){const key=String(k).trim().toLowerCase();if(aliases[key])o[aliases[key]]=v}
  const s=k=>String(o[k]??'').trim();
  return{question_en:s('question_en'),question_hi:s('question_hi'),option_a:s('option_a'),option_b:s('option_b'),option_c:s('option_c'),option_d:s('option_d'),
  correct_answer:s('correct_answer').toUpperCase(),explanation_en:s('explanation_en'),explanation_hi:s('explanation_hi'),
  question_image_url:s('question_image_url'),option_a_image_url:s('option_a_image_url'),option_b_image_url:s('option_b_image_url'),option_c_image_url:s('option_c_image_url'),option_d_image_url:s('option_d_image_url'),
  subject:s('subject'),chapter:s('chapter'),difficulty:s('difficulty'),
  marks:numOr(o.marks,numOr($('marks').value,1)),negative_marks:numOr(o.negative_marks,numOr($('negative').value,0)),
  time_limit_seconds:hasVal(o.time_limit_seconds)?Number(o.time_limit_seconds):null};
}
const isBad=q=>!q.option_a||!q.option_b||!q.option_c||!q.option_d||!['A','B','C','D'].includes(q.correct_answer);
$('file').addEventListener('change',async e=>{
  const f=e.target.files[0];if(!f)return;
  try{
    const wb=XLSX.read(await f.arrayBuffer());let rows=[];
    for(const name of wb.SheetNames)rows.push(...XLSX.utils.sheet_to_json(wb.Sheets[name],{defval:''}));
    questions=rows.map(normalizeRow).filter(q=>q.question_en);
    $('importStatus').textContent=`Loaded ${questions.length} questions from ${wb.SheetNames.length} sheet(s). ${questions.filter(isBad).length} rows need correction.`;
    renderPreview();
  }catch(err){$('importStatus').textContent='Could not read file: '+err.message}
});
function renderPreview(){
  $('count').textContent=questions.length+' loaded';
  $('preview').innerHTML=questions.length?questions.slice(0,8).map((q,i)=>`<div class="question"><div class="qtitle">${i+1}. ${esc(q.question_en)}</div><small>A. ${esc(q.option_a)} · B. ${esc(q.option_b)} · C. ${esc(q.option_c)} · D. ${esc(q.option_d)} · Answer: ${esc(q.correct_answer)}</small></div>`).join('')+(questions.length>8?`<p class="muted">And ${questions.length-8} more…</p>`:''):'No valid questions loaded.';
}
$('sample').onclick=()=>{
  const sample=[{"Question (English)":"What is 2 + 2?","Question (Hindi)":"2 + 2 कितना है?","Option A":"3","Option B":"4","Option C":"5","Option D":"6","Correct Answer":"B","Explanation (English)":"Two plus two equals four.","Subject":"Maths","Chapter":"Arithmetic","Difficulty":"Easy","Marks":2,"Negative Marks":0.5}];
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(sample),'Questions');XLSX.writeFile(wb,'EDGE_QUIZES_Template.xlsx');
};
$('create').onclick=async()=>{
  const status=$('status');
  if(!initData){status.textContent='Please open this Mini App from your Telegram bot first.';return}
  if(!$('title').value.trim()){status.textContent='Enter a quiz title.';return}
  if(!questions.length){status.textContent='Import an Excel file with at least one question.';return}
  if(questions.find(isBad)){status.textContent='Some questions have missing options or an invalid Correct Answer. Use A, B, C or D.';return}
  const quiz={title:$('title').value.trim(),duration_seconds:Number(numOr($('duration').value,0))*60,marks_per_question:numOr($('marks').value,1),negative_marks:numOr($('negative').value,0),
    shuffle_questions:$('shuffleQ').checked,shuffle_options:$('shuffleO').checked,show_results:$('results').value==='true'};
  const btn=$('create');btn.disabled=true;status.textContent='Creating quiz…';
  try{
    const j=await api('create',{quiz,questions});
    lastCreated=j;$('result').hidden=false;$('publishNow').disabled=false;$('publishNow').textContent='Publish now';
    $('quizInfo').style.whiteSpace='pre-wrap';
    $('quizInfo').textContent=`${j.title} • ${j.question_count} questions\nCode: ${j.quiz_code}\n\nBot link:\n${linkBot(j.quiz_code)}\n\nGroup link:\n${linkGroup(j.quiz_code)}`;
    status.textContent='Quiz saved successfully.';
  }catch(e){status.textContent='Error: '+e.message+'\nCheck the Edge Function deployment and app configuration.'}
  finally{btn.disabled=false}
};
$('publishNow').onclick=async()=>{
  if(!lastCreated)return;const b=$('publishNow');b.disabled=true;
  try{await api('publish',{quiz_id:lastCreated.id,publish:true});b.textContent='Published ✓'}
  catch(e){notify(e.message);b.disabled=false}
};
