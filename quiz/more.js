/* more.js - MORE button: full-screen menu (leaderboard, theme, language, links) */
function applyTheme(mode){document.documentElement.classList.toggle('light',mode==='light');document.body.classList.toggle('light',mode==='light');localStorage.setItem('edge_quiz_theme',mode);$('themeToggle').innerHTML=mode==='light'?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.5 8.5 0 1 0 20.5 14.2Z"/></svg>':'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>';markSeg()}
applyTheme(localStorage.getItem('edge_quiz_theme')||'dark');
$('themeToggle').addEventListener('click',()=>applyTheme(document.documentElement.classList.contains('light')?'dark':'light'));
lang=localStorage.getItem('edge_quiz_lang')||'en';

function markSeg(){
  const mode=document.documentElement.classList.contains('light')?'light':'dark';
  document.querySelectorAll('[data-act="theme"]').forEach(b=>b.classList.toggle('on',b.dataset.m===mode));
  document.querySelectorAll('[data-act="setlang"]').forEach(b=>b.classList.toggle('on',b.dataset.l===lang));
}
function showMore(){curTab='more';show('more');setActiveNav('more');markSeg()}
function showGlbFull(){
  curTab='more';show('glb');setActiveNav('more');
  glbPeriod.full=glbPeriod.home; // opens on the period (Overall / 7 days / Today) selected on Home
  document.querySelectorAll('[data-act="glbp"][data-t="full"]').forEach(b=>b.classList.toggle('on',b.dataset.p===glbPeriod.full));
  loadGlb('full');
}
$('moreBtn').addEventListener('click',showMore);
actions.showmore=showMore;
actions.backmore=showMore;
actions.glbfull=showGlbFull;
actions.theme=d=>applyTheme(d.m);
actions.setlang=d=>{lang=d.l;localStorage.setItem('edge_quiz_lang',lang);markSeg()};
markSeg();
