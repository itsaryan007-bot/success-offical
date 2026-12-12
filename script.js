// SUCCESS OFFICAL student website — Supabase public library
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

  const esc = (v="") => String(v).replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[c]));

  function showPage(page) {
    document.querySelectorAll(".page").forEach(p => p.classList.toggle("active", p.id === `page-${page}`));
    document.querySelectorAll("[data-page]").forEach(b => b.classList.toggle("active", b.dataset.page === page));
    const title = $("topbarTitle");
    if (title) title.textContent = page === "batches" ? "All Batches" : page === "learning" ? "My Learning" : page[0].toUpperCase()+page.slice(1);
  }

  document.querySelectorAll("[data-page]").forEach(el => {
    el.addEventListener("click", () => {
      const page = el.dataset.page;
      if (page) showPage(page);
      if (page === "batches") renderSubjects();
    });
  });

  function subjectCard(s) {
    return `<button class="subject-card" data-subject="${esc(s.id)}">
      <span class="subject-icon">✦</span><span class="subject-card-title">${esc(s.name)}</span>
      <span class="subject-card-arrow">→</span></button>`;
  }

  function renderSubjects(filter="") {
    const list = subjects.filter(s => s.name.toLowerCase().includes(filter.toLowerCase()));
    const html = list.length ? list.map(subjectCard).join("") : `<div class="empty-note">No subjects found.</div>`;
    if ($("homeSubjects")) $("homeSubjects").innerHTML = subjects.slice(0,5).map(subjectCard).join("");
    if ($("allSubjects")) $("allSubjects").innerHTML = html;
    const note = $("libraryNote");
    if (note) note.textContent = list.length ? "" : "No subjects available.";
    document.querySelectorAll("[data-subject]").forEach(el => el.addEventListener("click", () => {
      selectedSubject = subjects.find(s => s.id === el.dataset.subject);
      renderBatches();
    }));
  }

  function renderBatches() {
    const view = $("libraryView");
    if (!view) return;
    const list = batches.filter(b => b.subject_id === selectedSubject?.id && b.is_active !== false);
    view.innerHTML = `<button class="text-btn" id="backSubjects">← All subjects</button>
      <div class="page-intro"><div class="eyebrow">${esc(selectedSubject?.name || "")}</div><h2>Available <span>Batches</span></h2></div>
      <div class="subject-grid batches-grid">${list.length ? list.map(b => `<button class="subject-card" data-batch="${esc(b.id)}">
      <span class="subject-icon">▦</span><span class="subject-card-title">${esc(b.name)}</span>
      <span class="subject-card-arrow">→</span></button>`).join("") : `<div class="empty-note">No batches available in this subject yet.</div>`}</div>`;
    $("backSubjects").onclick = () => { view.innerHTML = `<div class="subject-grid batches-grid" id="allSubjects"></div><div class="empty-note" id="libraryNote"></div>`; renderSubjects($("subjectSearch")?.value || ""); };
    view.querySelectorAll("[data-batch]").forEach(el => el.addEventListener("click", () => {
      selectedBatch = batches.find(b => b.id === el.dataset.batch);
      renderChapters();
    }));
  }

  function renderChapters() {
    const view = $("libraryView");
    const list = chapters.filter(c => c.batch_id === selectedBatch?.id);
    view.innerHTML = `<button class="text-btn" id="backBatches">← All batches</button>
      <div class="page-intro"><div class="eyebrow">${esc(selectedSubject?.name || "")}</div><h2>${esc(selectedBatch?.name || "")}</h2></div>
      <div class="subject-grid batches-grid">${list.length ? list.map(c => `<button class="subject-card" data-chapter="${esc(c.id)}"><span class="subject-icon">▤</span><span class="subject-card-title">${esc(c.name)}</span><span class="subject-card-arrow">→</span></button>`).join("") : `<div class="empty-note">No chapters available yet.</div>`}</div>`;
    $("backBatches").onclick = renderBatches;
    view.querySelectorAll("[data-chapter]").forEach(el => el.addEventListener("click", () => {
      selectedChapter = chapters.find(c => c.id === el.dataset.chapter);
      renderMaterials();
    }));
  }

  function youtubeEmbed(url) {
    try {
      const u = new URL(url);
      let id = u.searchParams.get("v");
      if (u.hostname.includes("youtu.be")) id = u.pathname.slice(1);
      if (u.pathname.includes("/shorts/")) id = u.pathname.split("/shorts/")[1].split("/")[0];
      if (u.pathname.includes("/embed/")) id = u.pathname.split("/embed/")[1].split("/")[0];
      return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}` : null;
    } catch { return null; }
  }

  function renderMaterials() {
    const view = $("libraryView");
    const list = materials.filter(m => m.chapter_id === selectedChapter?.id);
    view.innerHTML = `<button class="text-btn" id="backChapters">← All chapters</button>
      <div class="page-intro"><div class="eyebrow">${esc(selectedBatch?.name || "")}</div><h2>${esc(selectedChapter?.name || "")}</h2></div>
      <div class="material-list">${list.length ? list.map(m => {
        const url = esc(m.media_url || "");
        if (m.material_type === "video") {
          const yt = youtubeEmbed(m.media_url || "");
          return `<article class="material-card"><h3>${esc(m.title)}</h3>${yt ? `<div class="video-frame"><iframe src="${yt}" title="${esc(m.title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen loading="lazy"></iframe></div>` : `<video controls playsinline preload="metadata" src="${url}"></video>`}</article>`;
        }
        return `<article class="material-card"><h3>${esc(m.title)}</h3><iframe class="pdf-frame" src="${url}#toolbar=0" title="${esc(m.title)}" loading="lazy"></iframe></article>`;
      }).join("") : `<div class="empty-note">No classes or PDFs in this chapter yet.</div>`}</div>`;
    $("backChapters").onclick = renderChapters;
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
      setStatus("LIVE LIBRARY");
    } catch (err) {
      console.error("Library load failed:", err);
      setStatus("CONNECTION ISSUE", true);
      if ($("libraryNote")) $("libraryNote").textContent = "Unable to load the library. Please refresh and try again.";
      if ($("homeSubjects")) $("homeSubjects").innerHTML = `<div class="empty-note">Library is temporarily unavailable.</div>`;
    }
  }

  if ($("subjectSearch")) $("subjectSearch").addEventListener("input", e => renderSubjects(e.target.value));
  loadLibrary();
})();
