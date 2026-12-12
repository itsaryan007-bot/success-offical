const subjects = [
  {name:"English", icon:"Aa", detail:"Language & grammar", description:"Build vocabulary, grammar and comprehension skills."},
  {name:"GK", icon:"✦", detail:"General knowledge", description:"Explore static GK and general awareness materials."},
  {name:"Maths", icon:"∑", detail:"Quantitative aptitude", description:"Strengthen concepts with lessons and practice."},
  {name:"Reasoning", icon:"◇", detail:"Logical reasoning", description:"Develop analytical and problem-solving skills."},
  {name:"Computer", icon:"⌘", detail:"Computer knowledge", description:"Learn computer fundamentals and important topics."}
];

const icons = name => name === "English" ? "Aa" : name === "GK" ? "✦" : name === "Maths" ? "∑" : name === "Reasoning" ? "◇" : "⌘";

function subjectCard(subject) {
  return `<button class="subject-card" data-subject="${subject.name}" type="button" aria-label="Open ${subject.name}">
    <span class="subject-icon">${icons(subject.name)}</span>
    <strong>${subject.name}</strong>
    <small>${subject.detail}</small>
    <span class="subject-arrow">↗</span>
  </button>`;
}

document.getElementById("homeSubjects").innerHTML = subjects.map(subjectCard).join("");
document.getElementById("allSubjects").innerHTML = subjects.map(subjectCard).join("");

function showPage(page) {
  const valid = ["home", "batches", "learning", "profile"].includes(page) ? page : "home";
  document.querySelectorAll(".page").forEach(el => el.classList.toggle("active", el.id === `page-${valid}`));
  document.querySelectorAll("[data-page]").forEach(el => el.classList.toggle("active", el.dataset.page === valid));
  const titles = {home:"Home", batches:"All Batches", learning:"My Learning", profile:"Profile"};
  document.getElementById("topbarTitle").textContent = titles[valid];
  window.scrollTo({top:0, behavior:"smooth"});
}

document.addEventListener("click", event => {
  const pageButton = event.target.closest("[data-page]");
  if (pageButton) showPage(pageButton.dataset.page);
  const subjectButton = event.target.closest("[data-subject]");
  if (subjectButton) {
    const subject = subjectButton.dataset.subject;
    alert(`${subject}\\n\\nNo batches have been added yet. Telegram batch integration will be connected in a later phase.`);
  }
});

document.getElementById("subjectSearch").addEventListener("input", event => {
  const query = event.target.value.trim().toLowerCase();
  document.querySelectorAll("#allSubjects .subject-card").forEach(card => {
    card.style.display = card.dataset.subject.toLowerCase().includes(query) ? "" : "none";
  });
});
