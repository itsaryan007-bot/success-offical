// SUCCESS OFFICAL student website — upgraded library UI
(() => {
  "use strict";
  const SUPABASE_URL = "https://zsrybfrnvxzdszxcovxi.supabase.co";
  const SUPABASE_KEY = "sb_publishable_zs76rYXV78qbCFy4E81JXA_bOMJkQEz";
  const $ = (id) => document.getElementById(id);
  const status = $("connectionStatus");
  const setStatus = (text, bad=false) => {
    if (!status) return;
    status.innerHTML = `<i></i> ${text}`;
    status.classList.toggle("error", bad);
  };

  if (!window.supabase || !window.supabase.createClient) {
    setStatus("CONNECTION ISSUE", true);
    console.error("Supabase JS library did not load.");
    return;
  }

  const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  let subjects = [], batches = [], chapters = [], materials = [];
  let selectedSubject = null, selectedBatch = null, selectedChapter = null;
  let activeMaterialList = [], activeMaterialIndex = 0;

  const esc = (v="") => String(v).replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[c]));

  const ENROLL_KEY = "success_offical_enrolled_batches_v1";
  function enrolledIds() {
    try { return JSON.parse(localStorage.getItem(ENROLL_KEY) || "[]"); }
    catch { return []; }
  }
  function isEnrolled(id) { return enrolledIds().includes(id); }
  function enroll(id) {
    const ids = enrolledIds();
    if (!ids.includes(id)) ids.push(id);
    localStorage.setItem(ENROLL_KEY, JSON.stringify(ids));
    renderBatches();
    showPage("learning");
    renderLearning();
  }

  function showPage(page) {
    document.querySelectorAll(".page").forEach(p => p.classList.toggle("active", p.id === `page-${page}`));
    document.querySelectorAll("[data-page]").forEach(b => b.classList.toggle("active", b.dataset.page === page));
    const title = $("topbarTitle");
    if (title) title.textContent = page === "batches" ? "All Batches" : page === "learning" ? "My Learning" : page[0].toUpperCase()+page.slice(1);
    if (page === "learning") renderLearning();
    if (page === "batches") renderSubjects();
  }

  document.querySelectorAll("[data-page]").forEach(el => {
    el.addEventListener("click", () => {
      const page = el.dataset.page;
      if (page) showPage(page);
    });
  });

  // Theme preference; works with the existing dark theme and a light-mode override.
  function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    document.body.dataset.theme = theme;
    localStorage.setItem("success_offical_theme", theme);
    const toggle = $("themeToggle");
    if (toggle) {
      toggle.setAttribute("aria-label", theme === "dark" ? "Switch to light theme" : "Switch to dark theme");
      toggle.textContent = theme === "dark" ? "☀ Light" : "☾ Dark";
    }
  }
  const savedTheme = localStorage.getItem("success_offical_theme") || "dark";
  setTheme(savedTheme);
  let themeToggle = $("themeToggle");
  if (!themeToggle) {
    const topbar = document.querySelector(".topbar");
    if (topbar) {
      themeToggle = document.createElement("button");
      themeToggle.id = "themeToggle";
      themeToggle.className = "theme-toggle";
      topbar.appendChild(themeToggle);
    }
  }
  if (themeToggle) {
    setTheme(savedTheme);
    themeToggle.addEventListener("click", () => setTheme(
      (document.documentElement.dataset.theme || "dark") === "dark" ? "light" : "dark"
    ));
  }

  function subjectCard(s) {
    return `<button class="subject-card" data-subject="${esc(s.id)}">
      <span class="subject-icon">✦</span><span class="subject-card-title">${esc(s.name)}</span>
      <span class="subject-card-arrow">→</span></button>`;
  }

  function renderSubjects(filter="") {
    const q = filter.trim().toLowerCase();
    const subjectMatches = subjects.filter(s => s.name.toLowerCase().includes(q));
    const batchMatches = q ? batches.filter(b => b.is_active !== false && b.name.toLowerCase().includes(q)) : [];
    const subjectHtml = subjectMatches.map(subjectCard).join("");
    const batchHtml = batchMatches.map(b => `<button class="subject-card search-batch-result" data-search-batch="${esc(b.id)}">
      <span class="subject-icon">▦</span><span class="subject-card-title">${esc(b.name)}</span>
      <span class="subject-card-arrow">→</span></button>`).join("");
    const html = (subjectHtml + batchHtml) || `<div class="empty-note">No subjects or batches found.</div>`;
    if ($("homeSubjects")) $("homeSubjects").innerHTML = subjects.slice(0,5).map(subjectCard).join("");
    if ($("allSubjects")) $("allSubjects").innerHTML = html;
    const note = $("libraryNote");
    if (note) note.textContent = "";
    document.querySelectorAll("[data-subject]").forEach(el => el.addEventListener("click", () => {
      selectedSubject = subjects.find(s => s.id === el.dataset.subject);
      renderBatches();
    }));
    document.querySelectorAll("[data-search-batch]").forEach(el => el.addEventListener("click", () => {
      selectedBatch = batches.find(b => b.id === el.dataset.searchBatch);
      selectedSubject = subjects.find(s => s.id === selectedBatch?.subject_id);
      renderChapters();
    }));
  }

  function renderBatches(filter="") {
    const view = $("libraryView");
    if (!view) return;
    const q = filter.trim().toLowerCase();
    const list = batches.filter(b => b.subject_id === selectedSubject?.id && b.is_active !== false && b.name.toLowerCase().includes(q));
    view.innerHTML = `<button class="text-btn" id="backSubjects">← All subjects</button>
      <div class="page-intro"><div class="eyebrow">${esc(selectedSubject?.name || "")}</div><h2>Available <span>Batches</span></h2></div>
      <div class="batch-list">${list.length ? list.map(b => `<article class="batch-card">
        <div class="batch-card-icon">▦</div><div class="batch-card-info"><h3>${esc(b.name)}</h3>
        <p>${esc(b.description || "Complete video lectures and PDF study material")}</p></div>
        <button class="enroll-btn ${isEnrolled(b.id) ? "is-enrolled" : ""}" data-enroll="${esc(b.id)}">${isEnrolled(b.id) ? "Enrolled ✓" : "Enroll"}</button>
        <button class="batch-open-btn" data-batch="${esc(b.id)}" aria-label="Open ${esc(b.name)}">→</button>
      </article>`).join("") : `<div class="empty-note">No batches available in this subject yet.</div>`}</div>`;
    $("backSubjects").onclick = () => {
      view.innerHTML = `<div class="subject-grid batches-grid" id="allSubjects"></div><div class="empty-note" id="libraryNote"></div>`;
      renderSubjects($("subjectSearch")?.value || "");
    };
    view.querySelectorAll("[data-enroll]").forEach(el => el.addEventListener("click", () => enroll(el.dataset.enroll)));
    view.querySelectorAll("[data-batch]").forEach(el => el.addEventListener("click", () => {
      selectedBatch = batches.find(b => b.id === el.dataset.batch);
      renderChapters();
    }));
  }

  function renderLearning() {
    const page = $("page-learning");
    if (!page) return;
    let target = $("learningView");
    if (!target) {
      target = document.createElement("div");
      target.id = "learningView";
      target.className = "learning-view";
      page.appendChild(target);
    }
    const ids = enrolledIds();
    const list = batches.filter(b => ids.includes(b.id));
    target.innerHTML = `<div class="page-intro"><div class="eyebrow">YOUR LIBRARY</div><h2>My <span>Learning</span></h2></div>
      <div class="batch-list">${list.length ? list.map(b => `<article class="batch-card">
        <div class="batch-card-icon">▦</div><div class="batch-card-info"><h3>${esc(b.name)}</h3>
        <p>${esc(subjects.find(s => s.id === b.subject_id)?.name || "Course")}</p></div>
        <button class="batch-open-btn" data-learning-batch="${esc(b.id)}">Continue →</button>
      </article>`).join("") : `<div class="empty-note">You haven't enrolled in any batches yet. Go to All Batches and tap Enroll.</div>`}</div>`;
    target.querySelectorAll("[data-learning-batch]").forEach(el => el.addEventListener("click", () => {
      selectedBatch = batches.find(b => b.id === el.dataset.learningBatch);
      selectedSubject = subjects.find(s => s.id === selectedBatch?.subject_id);
      showPage("batches");
      renderChapters();
    }));
  }

  function renderChapters() {
    const view = $("libraryView");
    const list = chapters.filter(c => c.batch_id === selectedBatch?.id);
    view.innerHTML = `<button class="text-btn" id="backBatches">← All batches</button>
      <div class="page-intro"><div class="eyebrow">${esc(selectedSubject?.name || "")}</div><h2>${esc(selectedBatch?.name || "")}</h2></div>
      <div class="chapter-list">${list.length ? list.map((c,i) => `<button class="chapter-row" data-chapter="${esc(c.id)}">
        <span class="chapter-number">${String(i+1).padStart(2,"0")}</span><span>${esc(c.name)}</span><span class="chapter-arrow">→</span>
      </button>`).join("") : `<div class="empty-note">No chapters available yet.</div>`}</div>`;
    $("backBatches").onclick = renderBatches;
    view.querySelectorAll("[data-chapter]").forEach(el => el.addEventListener("click", () => {
      selectedChapter = chapters.find(c => c.id === el.dataset.chapter);
      renderMaterials("video");
    }));
  }

  function youtubeEmbed(url, autoplay=false) {
    try {
      const u = new URL(url);
      let id = u.searchParams.get("v");
      if (u.hostname.includes("youtu.be")) id = u.pathname.slice(1);
      if (u.pathname.includes("/shorts/")) id = u.pathname.split("/shorts/")[1].split("/")[0];
      if (u.pathname.includes("/embed/")) id = u.pathname.split("/embed/")[1].split("/")[0];
      return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}${autoplay ? "?autoplay=1" : ""}` : null;
    } catch { return null; }
  }

  function formatDuration(seconds) {
    const n = Number(seconds);
    if (!Number.isFinite(n) || n <= 0) return "Duration not set";
    const h = Math.floor(n/3600), m = Math.floor((n%3600)/60), s = Math.floor(n%60);
    return h ? `${h}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}` : `${m}:${String(s).padStart(2,"0")}`;
  }

  function renderMaterials(tab="video") {
    const view = $("libraryView");
    const all = materials.filter(m => m.chapter_id === selectedChapter?.id);
    const list = all.filter(m => m.material_type === tab);
    view.innerHTML = `<button class="text-btn" id="backChapters">← All chapters</button>
      <div class="page-intro"><div class="eyebrow">${esc(selectedBatch?.name || "")}</div><h2>${esc(selectedChapter?.name || "")}</h2></div>
      <div class="material-tabs"><button class="${tab==="video"?"active":""}" data-tab="video">▶ Video</button><button class="${tab==="pdf"?"active":""}" data-tab="pdf">▤ PDF</button></div>
      <div class="material-list">${list.length ? list.map((m,i) => `<article class="material-card">
        <div class="lecture-thumb">${tab==="video"?"▶":"PDF"}</div>
        <div class="lecture-info"><div class="lecture-number">${tab==="video"?"LECTURE":"DOCUMENT"} ${String(i+1).padStart(2,"0")}</div>
        <h3>${esc(m.title)}</h3><div class="lecture-duration">${tab==="video"?formatDuration(m.duration_seconds):"PDF Study Material"}</div></div>
        <div class="lecture-actions">${tab==="video"
          ? `<button class="primary-action" data-play="${i}">▶ Play</button>`
          : `<button class="primary-action" data-view-pdf="${i}">View PDF</button><a class="secondary-action" href="${esc(m.media_url||"")}" download>Download PDF</a>`}
        </div></article>`).join("") : `<div class="empty-note">No ${tab==="video"?"videos":"PDFs"} in this chapter yet.</div>`}</div>`;
    $("backChapters").onclick = renderChapters;
    view.querySelectorAll("[data-tab]").forEach(el => el.addEventListener("click", () => renderMaterials(el.dataset.tab)));
    view.querySelectorAll("[data-play]").forEach(el => el.addEventListener("click", () => {
      activeMaterialList = list;
      activeMaterialIndex = Number(el.dataset.play);
      renderVideoPlayer();
    }));
    view.querySelectorAll("[data-view-pdf]").forEach(el => el.addEventListener("click", () => {
      const m = list[Number(el.dataset.viewPdf)];
      renderPdfViewer(m);
    }));
  }

  function renderVideoPlayer() {
    const view = $("libraryView"), m = activeMaterialList[activeMaterialIndex];
    if (!m) return;
    const yt = youtubeEmbed(m.media_url || "", true);
    const source = esc(m.media_url || "");
    view.innerHTML = `<button class="text-btn" id="backLectures">← Back to lectures</button>
      <div class="player-heading"><div class="eyebrow">${esc(selectedChapter?.name||"")}</div><h2>${esc(m.title)}</h2><p>Lecture ${activeMaterialIndex+1} · ${formatDuration(m.duration_seconds)}</p></div>
      <div class="main-player">${yt
        ? `<iframe src="${yt}" title="${esc(m.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`
        : `<video controls autoplay playsinline preload="auto" controlsList="nodownload noplaybackrate" disablePictureInPicture src="${source}"></video>`}</div>
      <div class="player-navigation"><button id="previousLecture" ${activeMaterialIndex===0?"disabled":""}>← Previous</button><button id="nextLecture" ${activeMaterialIndex>=activeMaterialList.length-1?"disabled":""}>Next lecture →</button></div>`;
    $("backLectures").onclick = () => renderMaterials("video");
    $("previousLecture").onclick = () => { if (activeMaterialIndex>0) { activeMaterialIndex--; renderVideoPlayer(); } };
    $("nextLecture").onclick = () => { if (activeMaterialIndex<activeMaterialList.length-1) { activeMaterialIndex++; renderVideoPlayer(); } };
  }

  function renderPdfViewer(m) {
    const view = $("libraryView"), url = m.media_url || "";
    view.innerHTML = `<button class="text-btn" id="backPdfList">← Back to PDFs</button>
      <div class="player-heading"><div class="eyebrow">${esc(selectedChapter?.name||"")}</div><h2>${esc(m.title)}</h2></div>
      <div class="pdf-toolbar"><a class="primary-action" href="${esc(url)}" target="_blank" rel="noopener">Open PDF</a><a class="secondary-action" href="${esc(url)}" download>Download PDF</a></div>
      <iframe class="pdf-frame pdf-viewer-large" src="${esc(url)}#toolbar=0&navpanes=0" title="${esc(m.title)}"></iframe>`;
    $("backPdfList").onclick = () => renderMaterials("pdf");
  }

  async function loadLibrary() {
    try {
      const [s,b,c,m] = await Promise.all([
        db.from("subjects").select("id,name,slug,sort_order,is_active").eq("is_active", true).order("sort_order"),
        db.from("batches").select("id,subject_id,name,description,is_active,created_at").eq("is_active", true).order("created_at"),
        db.from("chapters").select("id,batch_id,name,sort_order").order("sort_order"),
        db.from("materials").select("id,chapter_id,title,material_type,media_url,duration_seconds,sort_order").order("sort_order")
      ]);
      const error = s.error || b.error || c.error || m.error;
      if (error) throw error;
      subjects=s.data||[]; batches=b.data||[]; chapters=c.data||[]; materials=m.data||[];
      renderSubjects();
      renderLearning();
      setStatus("LIVE LIBRARY");
    } catch (err) {
      console.error("Library load failed:", err);
      setStatus("CONNECTION ISSUE", true);
      if ($("libraryNote")) $("libraryNote").textContent = "Unable to load the library. Please refresh and try again.";
      if ($("homeSubjects")) $("homeSubjects").innerHTML = `<div class="empty-note">Library is temporarily unavailable.</div>`;
    }
  }

  if ($("subjectSearch")) $("subjectSearch").addEventListener("input", e => {
    const activeLibrary = $("libraryView");
    if (activeLibrary && selectedSubject && activeLibrary.querySelector("#backSubjects")) renderBatches(e.target.value);
    else renderSubjects(e.target.value);
  });
  loadLibrary();
})();
