// SUCCESS OFFICAL — Supabase-connected learner website
// Public publishable key is safe to use in the browser when Row Level Security is enabled.
const SUPABASE_URL = "https://zsrybfrnvxzdszxcovxi.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_zs76rYXV78qbCFy4E81JXA_bOMJkQEz";

const { createClient } = supabase;
const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const subjectMeta = {
  English: { icon: "Aa", detail: "Language & grammar" },
  GK: { icon: "✦", detail: "General knowledge" },
  Maths: { icon: "∑", detail: "Quantitative aptitude" },
  Reasoning: { icon: "◇", detail: "Logical reasoning" },
  Computer: { icon: "⌘", detail: "Computer knowledge" }
};
const fallbackSubjects = Object.keys(subjectMeta);
let subjects = [];
let currentSubject = null;
let currentBatch = null;
let currentChapter = null;
let lastMaterial = null;
const $ = (id) => document.getElementById(id);
const esc = (value = "") => String(value).replace(/[&<>"']/g, c => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
}[c]));

function setStatus(text, bad = false) {
  const el = $("connectionStatus");
  if (!el) return;
  el.innerHTML = `<i></i> ${esc(text)}`;
  el.style.color = bad ? "#ffadad" : "";
}
function iconFor(name) {
  return subjectMeta[name]?.icon || "▦";
}
function subjectCard(subject) {
  const name = subject.name || "Subject";
  const detail = subjectMeta[name]?.detail || "Study materials";
  return `<button class="subject-card" data-subject-id="${esc(subject.id)}" data-subject-name="${esc(name)}" type="button">
    <span class="subject-icon">${iconFor(name)}</span><strong>${esc(name)}</strong>
    <small>${esc(detail)}</small><span class="subject-arrow">↗</span>
  </button>`;
}
function showPage(page) {
  const valid = ["home", "batches", "learning", "profile"].includes(page) ? page : "home";
  document.querySelectorAll(".page").forEach(el => el.classList.toggle("active", el.id === `page-${valid}`));
  document.querySelectorAll("[data-page]").forEach(el => el.classList.toggle("active", el.dataset.page === valid));
  const titles = {home:"Home", batches:"All Batches", learning:"My Learning", profile:"Profile"};
  $("topbarTitle").textContent = titles[valid];
  window.scrollTo({top:0, behavior:"smooth"});
}
function renderSubjects() {
  $("homeSubjects").innerHTML = subjects.map(subjectCard).join("");
  if ($("allSubjects")) $("allSubjects").innerHTML = subjects.map(subjectCard).join("");
  if ($("libraryNote")) {
    $("libraryNote").textContent = subjects.length
      ? "Select a subject to view its available batches."
      : "No active subjects are available yet.";
  }
  const count = document.querySelector(".count-label");
  if (count) count.textContent = `${String(subjects.length).padStart(2,"0")} SUBJECTS`;
}
function renderLibraryHome() {
  $("libraryView").innerHTML = `<div class="subject-grid batches-grid" id="allSubjects"></div>
    <div class="empty-note" id="libraryNote">Select a subject to view its available batches.</div>`;
  renderSubjects();
}
async function loadSubjects() {
  try {
    const { data, error } = await db.from("subjects")
      .select("id,name,slug,sort_order,is_active")
      .eq("is_active", true).order("sort_order", { ascending: true });
    if (error) throw error;
    subjects = data || [];
    renderSubjects();
    setStatus("LIVE LIBRARY");
  } catch (error) {
    console.error("Subjects load error:", error);
    setStatus("CONNECTION ISSUE", true);
    $("libraryNote").textContent = "Could not load the library. Please refresh the page and try again.";
    $("homeSubjects").innerHTML = fallbackSubjects.map(name =>
      `<div class="subject-card"><span class="subject-icon">${iconFor(name)}</span><strong>${name}</strong><small>${subjectMeta[name].detail}</small></div>`
    ).join("");
  }
}
function libraryHeader(title, subtitle, backLabel, backAction) {
  return `<div class="library-header">
    <button class="back-btn" id="libraryBack">← ${esc(backLabel)}</button>
    <div class="eyebrow">YOUR STUDY LIBRARY</div>
    <h2>${esc(title)}</h2><p>${esc(subtitle)}</p>
  </div><div id="libraryItems"></div>`;
}
function showLibraryMarkup(markup, backAction) {
  $("libraryView").innerHTML = markup;
  $("libraryBack")?.addEventListener("click", backAction);
}
function itemCard(title, subtitle, id, kind, icon = "▦") {
  return `<button class="library-item" data-${kind}-id="${esc(id)}">
    <span class="library-item-icon">${icon}</span>
    <span class="library-item-copy"><strong>${esc(title)}</strong><small>${esc(subtitle || "")}</small></span>
    <span class="library-item-arrow">›</span>
  </button>`;
}
function showEmpty(message) {
  $("libraryItems").innerHTML = `<div class="library-empty">${esc(message)}</div>`;
}
async function openSubject(id, name) {
  currentSubject = { id, name };
  showPage("batches");
  showLibraryMarkup(libraryHeader(name, "Choose a batch to continue learning.", "All subjects", () => {
    renderLibraryHome();
  }));
  $("libraryItems").innerHTML = `<div class="library-empty">Loading batches...</div>`;
  try {
    const { data, error } = await db.from("batches")
      .select("id,name,description,thumbnail_url")
      .eq("subject_id", id).eq("is_active", true).order("created_at", {ascending:false});
    if (error) throw error;
    if (!data?.length) return showEmpty("No batches have been added to this subject yet.");
    $("libraryItems").innerHTML = data.map(b => itemCard(b.name, b.description || "Open batch", b.id, "batch", "▣")).join("");
  } catch (e) { console.error(e); showEmpty("Unable to load batches. Please try again."); }
}
async function openBatch(id, name) {
  currentBatch = { id, name };
  showLibraryMarkup(libraryHeader(name, "Select a chapter to view its lessons and PDFs.", currentSubject.name, () => openSubject(currentSubject.id, currentSubject.name)));
  $("libraryItems").innerHTML = `<div class="library-empty">Loading chapters...</div>`;
  try {
    const { data, error } = await db.from("chapters")
      .select("id,name,sort_order").eq("batch_id", id).order("sort_order", {ascending:true});
    if (error) throw error;
    if (!data?.length) return showEmpty("No chapters have been added to this batch yet.");
    $("libraryItems").innerHTML = data.map(c => itemCard(c.name, "View lessons & study material", c.id, "chapter", "▤")).join("");
  } catch (e) { console.error(e); showEmpty("Unable to load chapters. Please try again."); }
}
async function openChapter(id, name) {
  currentChapter = { id, name };
  showLibraryMarkup(libraryHeader(name, "Choose a video lesson or PDF.", currentBatch.name, () => openBatch(currentBatch.id, currentBatch.name)));
  $("libraryItems").innerHTML = `<div class="library-empty">Loading study materials...</div>`;
  try {
    const { data, error } = await db.from("materials")
      .select("id,title,material_type,media_url,duration_seconds,sort_order")
      .eq("chapter_id", id).order("sort_order", {ascending:true});
    if (error) throw error;
    if (!data?.length) return showEmpty("No videos or PDFs have been added to this chapter yet.");
    $("libraryItems").innerHTML = data.map(m => itemCard(m.title, m.material_type === "pdf" ? "PDF study material" : "Video lesson", m.id, "material", m.material_type === "pdf" ? "PDF" : "▶")).join("");
    window._materials = data;
  } catch (e) { console.error(e); showEmpty("Unable to load materials. Please try again."); }
}

// Convert common YouTube URL formats (watch, shorts, youtu.be) into an embeddable player URL.
function getYouTubeEmbedUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./, "").replace(/^m\./, "");
    let videoId = "";
    if (host === "youtu.be") {
      videoId = parsed.pathname.split("/").filter(Boolean)[0] || "";
    } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      if (parsed.pathname === "/watch") videoId = parsed.searchParams.get("v") || "";
      else {
        const parts = parsed.pathname.split("/").filter(Boolean);
        if (["shorts", "embed", "live"].includes(parts[0])) videoId = parts[1] || "";
      }
    }
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;
    return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`;
  } catch (_) {
    return null;
  }
}

function openMaterial(id) {
  const m = (window._materials || []).find(x => x.id === id);
  if (!m) return;
  lastMaterial = m;
  const url = m.media_url;
  if (!url) {
    alert("This item has been added, but its media link is not connected yet. Telegram streaming will be connected in the backend phase.");
    return;
  }
  let viewer;
  if (m.material_type === "pdf") {
    viewer = `<iframe class="pdf-frame" src="${esc(url)}#toolbar=0&navpanes=0" title="${esc(m.title)}"></iframe>`;
  } else {
    const youtubeEmbed = getYouTubeEmbedUrl(url);
    viewer = youtubeEmbed
      ? `<iframe class="video-player youtube-player" src="${esc(youtubeEmbed)}" title="${esc(m.title)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`
      : `<video class="video-player" src="${esc(url)}" controls controlsList="nodownload noplaybackrate" disablePictureInPicture playsinline></video>`;
  }
  showLibraryMarkup(`<div class="library-header">
    <button class="back-btn" id="libraryBack">← Back to chapter</button>
    <div class="eyebrow">${m.material_type === "pdf" ? "PDF MATERIAL" : "VIDEO LESSON"}</div>
    <h2>${esc(m.title)}</h2><p>${esc(currentChapter?.name || "")}</p>
  </div><div class="media-viewer">${viewer}</div>`, () => openChapter(currentChapter.id, currentChapter.name));
}
document.addEventListener("click", event => {
  const pageButton = event.target.closest("[data-page]");
  if (pageButton) showPage(pageButton.dataset.page);

  const subjectButton = event.target.closest("[data-subject-id]");
  if (subjectButton) openSubject(subjectButton.dataset.subjectId, subjectButton.dataset.subjectName);
  const batchButton = event.target.closest("[data-batch-id]");
  if (batchButton) {
    const id = batchButton.dataset.batchId;
    const name = batchButton.querySelector("strong").textContent;
    openBatch(id, name);
  }
  const chapterButton = event.target.closest("[data-chapter-id]");
  if (chapterButton) {
    const id = chapterButton.dataset.chapterId;
    const name = chapterButton.querySelector("strong").textContent;
    openChapter(id, name);
  }
  const materialButton = event.target.closest("[data-material-id]");
  if (materialButton) openMaterial(materialButton.dataset.materialId);
});
$("subjectSearch").addEventListener("input", event => {
  const q = event.target.value.trim().toLowerCase();
  document.querySelectorAll("#allSubjects .subject-card").forEach(card => {
    card.style.display = card.dataset.subjectName.toLowerCase().includes(q) ? "" : "none";
  });
});
$("libraryView").addEventListener("click", event => {
  const b = event.target.closest("[data-batch-id]");
  if (b) return;
  const c = event.target.closest("[data-chapter-id]");
  if (c) return;
  const m = event.target.closest("[data-material-id]");
  if (m) return;
});

loadSubjects();
