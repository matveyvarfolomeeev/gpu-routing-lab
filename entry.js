import { openFirstLesson } from "./welcome.js?v=777192ed4f1b";

let loading = false;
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
    await import("./app.js?v=777192ed4f1b");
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
