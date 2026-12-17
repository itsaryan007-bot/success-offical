/* more.js - MORE button: theme switch and the More panel */
/* ---------- app shell controls ---------- */
function applyTheme(mode){document.documentElement.classList.toggle('light',mode==='light');document.body.classList.toggle('light',mode==='light');localStorage.setItem('edge_quiz_theme',mode);$('themeToggle').innerHTML=mode==='light'?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.5 8.5 0 1 0 20.5 14.2Z"/></svg>':'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>'}
applyTheme(localStorage.getItem('edge_quiz_theme')||'dark');
$('themeToggle').addEventListener('click',()=>applyTheme(document.documentElement.classList.contains('light')?'dark':'light'));
$('moreTheme').addEventListener('click',()=>{applyTheme(document.documentElement.classList.contains('light')?'dark':'light');$('morePanel').hidden=true});
$('moreBtn').addEventListener('click',()=>{$('morePanel').hidden=!$('morePanel').hidden});
$('moreClose').addEventListener('click',()=>$('morePanel').hidden=true);
document.querySelectorAll('.bottom-nav [data-tab]').forEach(b=>b.addEventListener('click',()=>$('morePanel').hidden=true));
