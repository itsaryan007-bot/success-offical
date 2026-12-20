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
  marks:2,negative_marks:0.5,time_limit_seconds:null}; // marking is fixed (+2 / -0.5); time is set per quiz
}
const isBad=q=>!q.option_a||!q.option_b||!q.option_c||!q.option_d||!['A','B','C','D'].includes(q.correct_answer);
/* ---------- TXT import ---------- */
function parseTxt(text){
  const out=[];
  for(const block of text.replace(/\r/g,'').split(/\n\s*\n/)){
    if(!block.trim())continue;
    const o={q:[],hi:[],exp:[],expHi:[],opt:{},ans:'',meta:{}};let last='q',m;
    for(let line of block.split('\n')){
      line=line.trim();if(!line)continue;
      if(m=line.match(/^(?:exp[\s_]*hi|explanation[\s_]*hi)\s*[:\-]\s*(.*)$/i)){o.expHi.push(m[1]);last='expHi';continue}
      if(m=line.match(/^(?:exp|explanation)\s*[:\-]\s*(.*)$/i)){o.exp.push(m[1]);last='exp';continue}
      if(m=line.match(/^(?:ans|answer)\s*[:\-]\s*(.+)$/i)){o.ans=m[1].trim();last='';continue}
      if(m=line.match(/^(?:hindi|hi)\s*[:\-]\s*(.*)$/i)){o.hi.push(m[1]);last='hi';continue}
      if(m=line.match(/^(subject|chapter|level|difficulty|marks|neg|negative|time|image)\s*[:\-]\s*(.*)$/i)){o.meta[m[1].toLowerCase()]=m[2].trim();last='';continue}
      if(m=line.match(/^\(?([A-Da-d])[\).:]\s*(.+)$/)){o.opt[m[1].toUpperCase()]=m[2].trim();last='';continue}
      if(last==='exp')o.exp.push(line);else if(last==='expHi')o.expHi.push(line);else if(last==='hi')o.hi.push(line);
      else if(last==='q')o.q.push(line.replace(/^(?:Q\s*\d*\s*[:.)]|\d+\s*[.)])\s*/i,''));
    }
    let ans=o.ans.toUpperCase();
    if(/^[1-4]$/.test(ans))ans='ABCD'[+ans-1];
    else if(!/^[A-D]$/.test(ans)){const k=Object.keys(o.opt).find(k=>o.opt[k].toLowerCase()===o.ans.toLowerCase());ans=k||''}
    const g=k=>o.meta[k]||'';
    out.push({question_en:o.q.join(' ').trim(),question_hi:o.hi.join(' ').trim(),option_a:o.opt.A||'',option_b:o.opt.B||'',option_c:o.opt.C||'',option_d:o.opt.D||'',
      correct_answer:ans,explanation_en:o.exp.join('\n').trim(),explanation_hi:o.expHi.join('\n').trim(),
      question_image_url:g('image'),option_a_image_url:'',option_b_image_url:'',option_c_image_url:'',option_d_image_url:'',
      subject:g('subject'),chapter:g('chapter'),difficulty:g('level')||g('difficulty'),
      marks:2,negative_marks:0.5,time_limit_seconds:null});
  }
  return out;
}
$('file').addEventListener('change',async e=>{
  const f=e.target.files[0];if(!f)return;
  try{
    if(/\.txt$/i.test(f.name)){
      questions=parseTxt(await f.text()).filter(q=>q.question_en);
      $('importStatus').textContent=`Loaded ${questions.length} questions from the TXT file. ${questions.filter(isBad).length} need correction (check options A-D and Ans).`;
    }else{
      const wb=XLSX.read(await f.arrayBuffer());let rows=[];
      for(const name of wb.SheetNames)rows.push(...XLSX.utils.sheet_to_json(wb.Sheets[name],{defval:''}));
      questions=rows.map(normalizeRow).filter(q=>q.question_en);
      $('importStatus').textContent=`Loaded ${questions.length} questions from ${wb.SheetNames.length} sheet(s). ${questions.filter(isBad).length} rows need correction.`;
    }
    renderPreview();
  }catch(err){$('importStatus').textContent='Could not read file: '+err.message}
});
/* ---------- templates: built here and sent to your chat with the bot (a file you can open and save from Telegram) ---------- */
const TXT_SAMPLE=`Q: What is 2 + 2?
A) 3
B) 4
C) 5
D) 6
Ans: B
Exp: Two plus two equals four.
Hindi: 2 + 2 कितना है?
Subject: Maths

Q: Capital of India?
A) Mumbai
B) Delhi
C) Chennai
D) Kolkata
Ans: B
Exp: New Delhi is the capital of India.

Q: Which planet is the largest?
A) Mars
B) Jupiter
C) Venus
D) Earth
Ans: B
`;
function xlsxBase64(){
  const rows=[["Question (English)","Question (Hindi)","Option A","Option B","Option C","Option D","Correct Answer","Explanation (English)","Explanation (Hindi)","Subject","Chapter","Difficulty","Question Image URL"],
    ["What is 2 + 2?","2 + 2 कितना है?","3","4","5","6","B","Two plus two equals four.","दो और दो का योग चार होता है।","Maths","Arithmetic","Easy",""],
    ["Capital of India?","भारत की राजधानी क्या है?","Mumbai","Delhi","Chennai","Kolkata","B","New Delhi is the capital of India.","","GK","Polity","Easy",""],
    ["Which planet is the largest?","","Mars","Jupiter","Venus","Earth","B","Jupiter is the largest planet.","","GK","Science","Medium",""]];
  const ws=XLSX.utils.aoa_to_sheet(rows);ws['!cols']=[34,28,16,16,16,16,16,38,30,12,14,12,28].map(w=>({wch:w}));
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Questions');
  return XLSX.write(wb,{bookType:'xlsx',type:'base64'});
}
async function getTemplate(kind){
  try{
    await api('send_template',kind==='txt'?{kind,text:TXT_SAMPLE}:{kind,data:xlsxBase64()});
    notify('Template sent! Open your chat with @EdgeQuiz_bot and tap the file to download it.');
  }catch(e){notify(e.message)}
}
$('sample').onclick=()=>getTemplate('xlsx');
$('sampleTxt').onclick=()=>getTemplate('txt');
$('create').onclick=async()=>{
  const status=$('status');
  if(!initData){status.textContent='Please open this Mini App from your Telegram bot first.';return}
  if(!$('title').value.trim()){status.textContent='Enter a quiz title.';return}
  if(!questions.length){status.textContent='Import an Excel or TXT file with at least one question.';return}
  if(questions.find(isBad)){status.textContent='Some questions have missing options or an invalid Correct Answer. Use A, B, C or D.';return}
  const quiz={title:$('title').value.trim(),duration_seconds:isOwner?Math.max(0,Math.round(Number($('duration').value)||0))*60:0,marks_per_question:2,negative_marks:0.5,
    shuffle_questions:$('shuffleQ').checked,shuffle_options:$('shuffleO').checked,show_results:$('results').value==='true'};
  const secs=Math.min(120,Math.max(10,Math.round(Number($('timePerQ').value)||30)));
  questions.forEach(q=>{q.time_limit_seconds=secs;q.marks=2;q.negative_marks=0.5}); // same time for every question, fixed marking
  const btn=$('create');btn.disabled=true;status.textContent='Creating quiz…';
  try{
    const j=await api('create',{quiz,questions});
    lastCreated=j;$('result').hidden=false;$('publishNow').disabled=false;$('publishNow').textContent='Publish now';
    $('publishNow').hidden=!j.is_owner;
    $('publishNote').textContent=j.is_owner?'Saved as a draft. Publish it to show it in the QUIZES list.':'Saved in your Library. Only the owner can list quizzes in QUIZES, so share your quiz with the links below.';
    quizMap[j.id]={id:j.id,title:j.title,code:j.quiz_code,question_count:j.question_count};$('shareNew').dataset.id=j.id;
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
