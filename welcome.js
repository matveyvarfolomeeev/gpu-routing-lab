/** The first decision runs without the research tools, checkpoint loader or worker. */
import { mountFirstLesson } from "./first-lesson.js?v=9bb68806b16e";

export function openFirstLesson() {
  const panel = document.getElementById("welcome");
  panel.hidden = false;
  document.body.classList.add("learning-first");
  document.title = "Первый опыт · RL Лаборатория";
  if (!panel.dataset.mounted) {
    mountFirstLesson(panel);
    panel.dataset.mounted = "true";
  }
}
