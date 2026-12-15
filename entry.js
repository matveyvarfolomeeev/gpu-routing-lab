import { openFirstLesson } from "./welcome.js?v=f6eaa61482c8";
import { installControls } from "./ui.js?v=f6eaa61482c8";

installControls();

let loading = false;
// Keep the lesson in this document when the entry URL carries tracking parameters.
function followFragment(event) {
  const link = event.target.closest?.("a");
  if (
    !link ||
    link.target === "_blank" ||
    event.defaultPrevented ||
    event.button !== 0 ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  const target = link.dataset.openMission
    ? "#" + link.dataset.openMission
    : link.getAttribute("href");
  if (target?.startsWith("#")) {
    event.preventDefault();
    location.hash = target;
  }
}
document.addEventListener("click", followFragment);
function introRoute() {
  const hash = location.hash;
  return (
    hash === "#home" ||
    hash === "#start" ||
    (!hash && !document.documentElement.dataset.entry)
  );
}

async function start() {
  if (introRoute()) {
    document.getElementById("opening-status").hidden = true;
    openFirstLesson();
    return;
  }
  if (loading) return;
  loading = true;
  const panel = document.getElementById("welcome");
  const status = document.getElementById("opening-status");
  panel.hidden = true;
  document.getElementById("next-missions").hidden = true;
  status.hidden = false;
  status.textContent = "Открываем практикум…";
  try {
    await Promise.all(
      [...document.querySelectorAll("link[data-workspace-css]")].map((link) => {
        if (link.sheet) return Promise.resolve();
        return new Promise((resolve, reject) => {
          link.onload = resolve;
          link.onerror = () => reject(Error("Не удалось загрузить оформление"));
          link.rel = "stylesheet";
        });
      }),
    );
    await import("./app.js?v=f6eaa61482c8");
    document.removeEventListener("click", followFragment);
    window.removeEventListener("hashchange", start);
    status.hidden = true;
  } catch {
    loading = false;
    if (introRoute()) {
      status.hidden = true;
      openFirstLesson();
      return;
    }
    panel.hidden = true;
    status.textContent = "Не удалось открыть практикум. ";
    const retry = document.createElement("button");
    retry.textContent = "Обновить страницу";
    retry.onclick = () => location.reload();
    status.append(retry);
  }
}
window.addEventListener("hashchange", start);
start();
