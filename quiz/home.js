/* home.js - HOME button: profile, welcome card, counters, splash screen */
const displayName=user?([user.first_name,user.last_name].filter(Boolean).join(' ')||'Learner'):'Guest Learner';
$('profileName').textContent=displayName;$('welcomeName').textContent=displayName;$('userInitial').textContent=(displayName[0]||'U').toUpperCase();
if(user?.photo_url){$('userPhoto').src=user.photo_url;$('userPhoto').hidden=false;$('userInitial').hidden=true;}
const attemptKey='edge_quiz_attempts_'+(user?.id||'guest');$('attemptCount').textContent=localStorage.getItem(attemptKey)||'0';
function updatePublishedCount(n){$('publishedCount').textContent=String(n??'—')}

/* ---------- start ---------- */
let splashTimer=setInterval(()=>{const p=$('loadProgress');if(p)p.style.width=Math.min(88,(parseInt(p.style.width)||8)+7)+'%';},180);
function finishSplash(){if(window._splashFinished)return;window._splashFinished=true;clearInterval(splashTimer);$('loadProgress').style.width='100%';$('loadLabel').textContent='Ready';setTimeout(()=>$('splash').classList.add('done'),350);}
