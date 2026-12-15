// Shared controls for the three standalone entries. Buttons use the same
// stroke width and viewBox, so labels stay readable at small sizes.
const strokes = {
  adjust:
    "M4 6h7m4 0h5M4 12h2m4 0h10M4 18h10m4 0h2 M15 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M10 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M18 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  book: "M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14",
  target: "M20 12a8 8 0 1 1-8-8m3 8a3 3 0 1 1-3-3m0 3 7-7m-2 2V4l3-2v3h3l-3 2Z",
  x: "m6 6 12 12M6 18 18 6",
  file: "M5 4a1 1 0 0 1 1-1h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1ZM14 3v5h5m-11 5h8m-8 4h6",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
  upload: "M12 15V3m-5 5 5-5 5 5M4 16v4h16v-4",
  redo: "M20 10a8 8 0 1 0-1.6 7M20 4v6h-6",
  shuffle:
    "M3 6h3c5 0 7 12 12 12h3m-3-3 3 3-3 3M3 18h3c2 0 3-2 4-3m4-6c1-1 2-3 4-3h3m-3-3 3 3-3 3",
  arrow: "M3 12h17M14 5l7 7-7 7",
  check: "m5 12 4 4L19 6",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.4",
  series: "M4 19V9m5 10V4m5 15v-7m5 7V7",
  history: "M3 6v5h5M4 10a8 8 0 1 1 1 7m7-10v5l3 2",
  map: "m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3Zm6-3v15m6-12v15",
  play: "M7 4v16l13-8Z",
  help: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9.5 9.5a2.5 2.5 0 1 1 4 2c-1.1.8-1.5 1-1.5 2.3m0 3v.2",
  science:
    "M9 3h6m-5 0v7l-6 9a1.2 1.2 0 0 0 1 2h14a1.2 1.2 0 0 0 1-2l-6-9V3M7 15h10m-9 3h2",
  edit: "m4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1Zm10-10 4 4",
  compare: "M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4",
  undo: "M9 4 3 10l6 6M4 10h10a6 6 0 0 1 6 6v4",
};

export function icon(name) {
  return `<svg class="lab-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${strokes[name]}"/></svg>`;
}

let sequence = 0;
export function choices(name, label, options, value, help = "") {
  return `<fieldset class="lab-choices"><legend>${label}</legend>
    ${help ? `<p>${help}</p>` : ""}
    <div>${options.map(([id, text, disabled]) => `<label><input type="radio" name="${name}" value="${id}" ${value === id ? "checked" : ""} ${disabled ? "disabled" : ""}><span>${text}</span></label>`).join("")}</div></fieldset>`;
}
export function sheet(
  key,
  label,
  content,
  { symbol = "book", title = label, wide = false } = {},
) {
  const id = "sheet-" + ++sequence;
  return `<button type="button" class="lab-tool" data-open-sheet="${key}" aria-haspopup="dialog" aria-controls="${id}">${icon(symbol)}<span>${label}</span></button>
    <dialog class="lab-sheet${wide ? " lab-wide" : ""}" id="${id}" aria-labelledby="${id}-title" data-sheet="${key}">
      <div class="lab-sheet-head"><h2 id="${id}-title">${title}</h2>
      <button class="lab-close" type="button" data-dismiss aria-label="Закрыть" autofocus>${icon("x")}</button></div>
      <div class="lab-body" tabindex="0">${content}</div>
    </dialog>`;
}

export function panelTabs(name, label, items, initial = items[0].id) {
  const id = "panels-" + ++sequence;
  if (!items.some((item) => item.id === initial)) initial = items[0].id;
  return `<div class="lab-views" data-views="${name}"><div class="lab-tabs" role="tablist" aria-label="${label}">
  ${items.map((item) => `<button type="button" role="tab" data-view="${item.id}" id="${id}-tab-${item.id}" aria-controls="${id}-${item.id}" aria-selected="${item.id === initial}" tabindex="${item.id === initial ? 0 : -1}">${item.icon ? icon(item.icon) : ""}${item.label}</button>`).join("")}</div>
  ${items.map((item) => `<div role="tabpanel" data-panel="${item.id}" id="${id}-${item.id}" aria-labelledby="${id}-tab-${item.id}" ${item.id === initial ? "" : "hidden"}>${item.html}</div>`).join("")}</div>`;
}

export function activateTab(button) {
  if (!button?.isConnected) return;
  const nav = button.parentElement;
  for (const tab of nav.querySelectorAll(":scope > [data-view]")) {
    const active = tab === button;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !active;
  }
  nav.dispatchEvent(
    new CustomEvent("lab:view", { bubbles: true, detail: button.dataset.view }),
  );
}

function openSheet(trigger) {
  const dialog = document.getElementById(trigger.getAttribute("aria-controls"));
  if (!dialog?.isConnected || dialog.open) return;
  // A pointer click does not give buttons focus in every browser. The
  // dialog restores the previously focused element when it closes.
  trigger.focus({ preventScroll: true });
  dialog.showModal();
  dialog.querySelector(".lab-body").scrollTop = 0;
  dialog.dispatchEvent(new CustomEvent("lab:open", { bubbles: true }));
}

export function paintRange(el) {
  if (!el.matches?.('input[type="range"]')) return;
  const min = Number(el.min || 0),
    max = Number(el.max || 100);
  el.style.setProperty(
    "--filled",
    (max > min ? (100 * (el.valueAsNumber - min)) / (max - min) : 0) + "%",
  );
}

export function syncRanges(parent) {
  for (const range of parent.querySelectorAll('input[type="range"]'))
    paintRange(range);
}

export function installControls() {
  function dismissSheets() {
    for (const sheet of document.querySelectorAll("dialog.lab-sheet[open]"))
      sheet.close();
  }
  window.addEventListener("popstate", dismissSheets);
  window.addEventListener("hashchange", dismissSheets);
  document.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (button?.hasAttribute("data-open-sheet")) openSheet(button);
    if (button?.hasAttribute("data-dismiss")) button.closest("dialog")?.close();
    if (button?.hasAttribute("data-view")) activateTab(button);
    if (event.target.matches("dialog.lab-sheet")) {
      const r = event.target.getBoundingClientRect();
      if (
        event.clientX < r.left ||
        event.clientX > r.right ||
        event.clientY < r.top ||
        event.clientY > r.bottom
      )
        event.target.close();
    }
  });
  document.addEventListener("keydown", (event) => {
    const tab = event.target.closest("[data-view]");
    if (!tab || event.metaKey || event.altKey || event.ctrlKey) return;
    const tabs = [...tab.parentElement.children];
    const i = tabs.indexOf(tab),
      n = tabs.length;
    const next = {
      ArrowLeft: (i + n - 1) % n,
      ArrowRight: (i + 1) % n,
      Home: 0,
      End: n - 1,
    }[event.key];
    if (!Number.isInteger(next)) return;
    event.preventDefault();
    tabs[next].focus();
    activateTab(tabs[next]);
  });
  document.addEventListener("input", (event) => paintRange(event.target));
  syncRanges(document);
  const observer = new MutationObserver((records) => {
    for (const record of records)
      for (const child of record.addedNodes) {
        if (child.nodeType !== 1) continue;
        if (child.matches("input")) paintRange(child);
        else if (child.childElementCount) syncRanges(child);
      }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  // Static prose in standalone HTML remains readable if the interactive UI fails.
  for (const el of document.querySelectorAll("[data-reading]")) {
    el.outerHTML = sheet(el.dataset.reading, el.dataset.label, el.innerHTML, {
      title: el.dataset.title,
    });
  }
}
