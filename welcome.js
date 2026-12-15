/** The first decision runs without the research tools, checkpoint loader or worker. */
import { mountFirstLesson } from "./first-lesson.js?v=7034fe93f325";
import { readDraft, resumeLink } from "./drafts.mjs?v=7034fe93f325";

export function catalogEntries() {
  return [...document.querySelectorAll(".catalog-item")].map((item) => {
    const route =
      item.dataset.route || item.dataset.openMission || item.hash.slice(1);
    return { item, route, draft: readDraft(route) };
  });
}

export function openFirstLesson() {
  const panel = document.getElementById("welcome");
  panel.hidden = false;
  document.body.classList.add("learning-first");
  document.title = "Первый опыт · RL Лаборатория";
  if (!panel.dataset.mounted) {
    mountFirstLesson(panel);
    panel.dataset.mounted = "true";
  }
  const rail = document.getElementById("next-missions");
  rail.hidden = false;
  rail.replaceChildren();
  for (const { item, route, draft } of catalogEntries()) {
    const link = document.createElement("a");
    link.setAttribute("href", draft ? resumeLink(route, draft) : "#" + route);
    const title = document.createElement("span");
    title.textContent = item.querySelector("h2").textContent;
    if (draft) {
      const note = document.createElement("small");
      note.textContent = "Продолжить";
      title.append(note);
    }
    link.append(item.querySelector("img").cloneNode(), title);
    rail.append(link);
  }
}
