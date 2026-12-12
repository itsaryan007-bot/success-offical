// SUCCESS OFFICAL student website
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

  // ---------- Theme (runs first so it works even if Supabase fails) ----------
  function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    document.body.dataset.theme = theme;
    try { localStorage.setItem("success_offical_theme", theme); } catch {}
    const meta = $("themeColorMeta");
    if (meta) meta.setAttribute("content", theme === "dark" ? "#090d16" : "#ffffff");
    const toggle = $("themeToggle");
    if (toggle) toggle.setAttribute("aria-label", theme === "dark" ? "Switch to light theme" : "Switch to dark theme");
  }
  let savedTheme = "dark";
  try { savedTheme = localStorage.getItem("success_offical_theme") || "dark"; } catch {}
  setTheme(savedTheme === "light" ? "light" : "dark");
  const themeToggle = $("themeToggle");
  if (themeToggle) themeToggle.addEventListener("click", () =>
    setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));

  if (!window.supabase || !window.supabase.createClient) {
    setStatus("CONNECTION ISSUE", true);
    console.error("Supabase JS library did not load.");
    return;
  }

  const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  let subjects = [], batches = [], chapters = [], materials = [];
  let selectedSubject = null, selectedBatch = null, selectedChapter = null;
  let activeMaterialList = [], activeMaterialIndex = 0;
  let pdfToken = 0;

  const esc = (v="") => String(v).replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[c]));

  // ---------- Enrollment ----------
  const ENROLL_KEY = "success_offical_enrolled_batches_v1";
  function enrolledIds() {
    try { return JSON.parse(localStorage.getItem(ENROLL_KEY) || "[]"); }
    catch { return []; }
  }
  function isEnrolled(id) { return enrolledIds().includes(id); }
  function enroll(id) {
    const ids = enrolledIds();
    if (!ids.includes(id)) ids.push(id);
    try { localStorage.setItem(ENROLL_KEY, JSON.stringify(ids)); } catch {}
    showPage("learning");
  }

  // ---------- Navigation ----------
  const filterRow = () => $("filterRow");
  const searchInput = () => $("subjectSearch");
  function setFilter(visible, placeholder) {
    if (filterRow()) filterRow().hidden = !visible;
    if (searchInput() && placeholder) searchInput().placeholder = placeholder;
  }

  function showPage(page) {
    pdfToken++;
    document.querySelectorAll(".page").forEach(p => p.classList.toggle("active", p.id === `page-${page}`));
    document.querySelectorAll(".nav-item,.mobile-nav-item").forEach(b => b.classList.toggle("active", b.dataset.page === page));
    const title = $("topbarTitle");
    if (title) title.textContent = page === "batches" ? "All Batches" : page === "learning" ? "My Learning" : page[0].toUpperCase()+page.slice(1);
    if (page === "learning") renderLearning();
    window.scrollTo({ top: 0 });
  }

  function resetLibrary() {
    const view = $("libraryView");
    if (!view) return;
    pdfToken++;
    selectedSubject = selectedBatch = selectedChapter = null;
    view.innerHTML = `<div class="subject-grid batches-grid" id="allSubjects"></div><div class="empty-note" id="libraryNote"></div>`;
    if (searchInput()) searchInput().value = "";
    setFilter(true, "Search subjects...");
    renderSubjects();
  }

  document.querySelectorAll("[data-page]").forEach(el => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      const page = el.dataset.page;
      if (!page) return;
      if (page === "batches") resetLibrary();
      showPage(page);
    });
  });

  // ---------- Subjects ----------
  const SUBJECT_ICONS = { english:"Aa", gk:"GK", maths:"∑", math:"∑", reasoning:"◈", computer:"</>" };
  function subjectGlyph(name="") {
    const key = name.toLowerCase().replace(/[^a-z]/g, "");
    for (const k in SUBJECT_ICONS) if (key.includes(k)) return SUBJECT_ICONS[k];
    return (name.trim()[0] || "•").toUpperCase();
  }
  function batchCount(subjectId) {
    return batches.filter(b => b.subject_id === subjectId && b.is_active !== false).length;
  }
  function subjectCard(s) {
    const n = batchCount(s.id);
    return `<button class="subject-card" data-subject="${esc(s.id)}">
      <span class="subject-icon">${esc(subjectGlyph(s.name))}</span>
      <span class="subject-card-title">${esc(s.name)}</span>
      <span class="subject-card-meta">${n} ${n === 1 ? "batch" : "batches"}</span>
      <span class="subject-card-arrow">→</span></button>`;
  }

  function openSubject(id) {
    selectedSubject = subjects.find(s => s.id === id);
    if (searchInput()) searchInput().value = "";
    showPage("batches");
    renderBatches();
  }

  function renderSubjects(filter="") {
    const q = filter.trim().toLowerCase();
    const subjectMatches = subjects.filter(s => s.name.toLowerCase().includes(q));
    const batchMatches = q ? batches.filter(b => b.is_active !== false && b.name.toLowerCase().includes(q)) : [];
    const html = subjectMatches.map(subjectCard).join("") + batchMatches.map(b => `<button class="subject-card search-batch-result" data-search-batch="${esc(b.id)}">
      <span class="subject-icon">▦</span><span class="subject-card-title">${esc(b.name)}</span>
      <span class="subject-card-arrow">→</span></button>`).join("");
    if ($("homeSubjects")) $("homeSubjects").innerHTML = subjects.slice(0,5).map(subjectCard).join("");
    if ($("allSubjects")) $("allSubjects").innerHTML = html || `<div class="empty-note">No subjects or batches found.</div>`;
    const note = $("libraryNote");
    if (note) note.textContent = "";
    document.querySelectorAll("[data-subject]").forEach(el => el.addEventListener("click", () => openSubject(el.dataset.subject)));
    document.querySelectorAll("[data-search-batch]").forEach(el => el.addEventListener("click", () => {
      selectedBatch = batches.find(b => b.id === el.dataset.searchBatch);
      selectedSubject = subjects.find(s => s.id === selectedBatch?.subject_id);
      renderChapters();
    }));
  }

  // ---------- Batches ----------
  function batchCard(b, { learning=false } = {}) {
    const sub = learning ? (subjects.find(s => s.id === b.subject_id)?.name || "Course") : (b.description || "Complete video lectures and PDF study material");
    const actions = learning
      ? `<button class="primary-action" data-learning-batch="${esc(b.id)}">Continue <span class="btn-arrow">→</span></button>`
      : `<button class="enroll-btn ${isEnrolled(b.id) ? "is-enrolled" : ""}" data-enroll="${esc(b.id)}">${isEnrolled(b.id) ? "Enrolled ✓" : "Enroll"}</button>
         <button class="batch-open-btn" data-batch="${esc(b.id)}" aria-label="Open ${esc(b.name)}">→</button>`;
    return `<article class="batch-card">
      <div class="batch-card-icon"><svg class="ico"><use href="#i-grid"/></svg></div>
      <div class="batch-card-info"><h3>${esc(b.name)}</h3><p>${esc(sub)}</p></div>
      <div class="batch-card-actions">${actions}</div></article>`;
  }

  function renderBatches(filter="") {
    const view = $("libraryView");
    if (!view || !selectedSubject) return;
    pdfToken++;
    setFilter(true, "Search batches...");
    const q = (typeof filter === "string" ? filter : "").trim().toLowerCase();
    const list = batches.filter(b => b.subject_id === selectedSubject.id && b.is_active !== false && b.name.toLowerCase().includes(q));
    view.innerHTML = `<button class="text-btn" id="backSubjects">← All subjects</button>
      <div class="page-intro"><div class="eyebrow">${esc(selectedSubject.name)}</div><h2>Available <span>Batches</span></h2></div>
      <div class="batch-list">${list.length ? list.map(b => batchCard(b)).join("") : `<div class="empty-note">No batches found.</div>`}</div>`;
    $("backSubjects").onclick = resetLibrary;
    view.querySelectorAll("[data-enroll]").forEach(el => el.addEventListener("click", () => enroll(el.dataset.enroll)));
    view.querySelectorAll("[data-batch]").forEach(el => el.addEventListener("click", () => {
      selectedBatch = batches.find(b => b.id === el.dataset.batch);
      renderChapters();
    }));
  }

  // ---------- My Learning (only enrolled batches) ----------
  function renderLearning() {
    const target = $("learningView");
    if (!target) return;
    const ids = enrolledIds();
    const list = batches.filter(b => ids.includes(b.id));
    target.innerHTML = `<div class="page-intro compact"><h1>My <span>Learning</span></h1></div>
      <div class="batch-list">${list.length
        ? list.map(b => batchCard(b, { learning:true })).join("")
        : `<div class="learning-empty">No enrolled batches yet.<br>Open All Batches and tap Enroll.</div>`}</div>`;
    target.querySelectorAll("[data-learning-batch]").forEach(el => el.addEventListener("click", () => {
      selectedBatch = batches.find(b => b.id === el.dataset.learningBatch);
      selectedSubject = subjects.find(s => s.id === selectedBatch?.subject_id);
      showPage("batches");
      renderChapters();
    }));
  }

  // ---------- Chapters ----------
  function renderChapters() {
    const view = $("libraryView");
    if (!view || !selectedBatch) return;
    pdfToken++;
    setFilter(false);
    const list = chapters.filter(c => c.batch_id === selectedBatch.id);
    view.innerHTML = `<button class="text-btn" id="backBatches">← All batches</button>
      <div class="page-intro"><div class="eyebrow">${esc(selectedSubject?.name || "")}</div><h2>${esc(selectedBatch.name || "")}</h2></div>
      <div class="chapter-list">${list.length ? list.map((c,i) => `<button class="chapter-row" data-chapter="${esc(c.id)}">
        <span class="chapter-number">${String(i+1).padStart(2,"0")}</span><span>${esc(c.name)}</span><span class="chapter-arrow">→</span>
      </button>`).join("") : `<div class="empty-note">No chapters available yet.</div>`}</div>`;
    $("backBatches").onclick = () => {
      if (selectedSubject) { if (searchInput()) searchInput().value = ""; renderBatches(); }
      else resetLibrary();
    };
    view.querySelectorAll("[data-chapter]").forEach(el => el.addEventListener("click", () => {
      selectedChapter = chapters.find(c => c.id === el.dataset.chapter);
      renderMaterials("video");
    }));
  }

  // ---------- Helpers ----------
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

  // ---------- Materials ----------
  function renderMaterials(tab="video") {
    const view = $("libraryView");
    pdfToken++;
    setFilter(false);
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
          : `<button class="primary-action" data-view-pdf="${i}">View PDF</button><button class="secondary-action" data-download="${i}">↓ Download</button>`}
        </div></article>`).join("") : `<div class="empty-note">No ${tab==="video"?"videos":"PDFs"} in this chapter yet.</div>`}</div>`;
    $("backChapters").onclick = () => renderChapters();
    view.querySelectorAll("[data-tab]").forEach(el => el.addEventListener("click", () => renderMaterials(el.dataset.tab)));
    view.querySelectorAll("[data-play]").forEach(el => el.addEventListener("click", () => {
      activeMaterialList = list;
      activeMaterialIndex = Number(el.dataset.play);
      renderVideoPlayer();
    }));
    view.querySelectorAll("[data-view-pdf]").forEach(el => el.addEventListener("click", () => renderPdfViewer(list[Number(el.dataset.viewPdf)])));
    view.querySelectorAll("[data-download]").forEach(el => el.addEventListener("click", () => downloadPdf(list[Number(el.dataset.download)], el)));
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

  // ---------- PDF: render inside the page (no auto-download) ----------
  const PDFJS_VER = "3.11.174";
  const PDFJS_SRC = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VER}/pdf.min.js`;
  const PDFJS_WORKER = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VER}/pdf.worker.min.js`;
  let pdfjsPromise = null;
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!pdfjsPromise) pdfjsPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = PDFJS_SRC;
      s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; resolve(window.pdfjsLib); };
      s.onerror = () => { pdfjsPromise = null; reject(new Error("PDF engine failed to load")); };
      document.head.appendChild(s);
    });
    return pdfjsPromise;
  }

  async function drawPdf(url, box, token, pagesLabel) {
    const lib = await loadPdfJs();
    const pdf = await lib.getDocument({ url }).promise;
    if (token !== pdfToken) return;
    box.innerHTML = "";
    if (pagesLabel) pagesLabel.textContent = `${pdf.numPages} page${pdf.numPages === 1 ? "" : "s"}`;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (let n = 1; n <= pdf.numPages; n++) {
      if (token !== pdfToken) return;
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const cssScale = Math.max(0.5, (box.clientWidth - 20) / base.width);
      const vp = page.getViewport({ scale: cssScale * dpr });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      box.appendChild(canvas);
      await page.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
    }
  }

  function renderPdfViewer(m) {
    const view = $("libraryView"), url = m.media_url || "";
    const token = ++pdfToken;
    setFilter(false);
    view.innerHTML = `<button class="text-btn" id="backPdfList">← Back to PDFs</button>
      <div class="player-heading"><div class="eyebrow">${esc(selectedChapter?.name||"")}</div><h2>${esc(m.title)}</h2></div>
      <div class="pdf-toolbar"><button class="secondary-action" id="pdfDownload">↓ Download PDF</button><span class="pdf-pages" id="pdfPages"></span></div>
      <div class="pdf-reader" id="pdfReader"><div class="pdf-status">Loading PDF…</div></div>`;
    $("backPdfList").onclick = () => renderMaterials("pdf");
    $("pdfDownload").onclick = (e) => downloadPdf(m, e.currentTarget);
    const box = $("pdfReader");
    drawPdf(url, box, token, $("pdfPages")).catch(err => {
      if (token !== pdfToken) return;
      console.error("PDF render failed:", err);
      // Fallback: Google's embedded viewer (shows the file instead of downloading it)
      box.innerHTML = `<iframe class="pdf-fallback" title="${esc(m.title)}" src="https://docs.google.com/viewer?embedded=true&url=${encodeURIComponent(url)}"></iframe>`;
    });
  }

  async function downloadPdf(m, btn) {
    const url = m?.media_url || "";
    if (!url) return;
    const label = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "Downloading…"; }
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const blob = new Blob([await res.blob()], { type: "application/pdf" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = (String(m.title || "document").replace(/[\\/:*?"<>|]+/g, "").trim() || "document") + ".pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (err) {
      console.error("Download failed:", err);
      window.open(url, "_blank", "noopener");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = label; }
    }
  }

  // ---------- Data ----------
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
      if ($("allSubjects")) renderSubjects(searchInput()?.value || "");
      else renderSubjects();
      renderLearning();
      setStatus("LIVE LIBRARY");
    } catch (err) {
      console.error("Library load failed:", err);
      setStatus("CONNECTION ISSUE", true);
      if ($("libraryNote")) $("libraryNote").textContent = "Unable to load the library. Please refresh and try again.";
      if ($("homeSubjects")) $("homeSubjects").innerHTML = `<div class="empty-note">Library is temporarily unavailable.</div>`;
    }
  }

  if (searchInput()) searchInput().addEventListener("input", e => {
    const view = $("libraryView");
    if (view && selectedSubject && view.querySelector("#backSubjects")) renderBatches(e.target.value);
    else if ($("allSubjects")) renderSubjects(e.target.value);
  });

  renderLearning();
  loadLibrary();
})();
