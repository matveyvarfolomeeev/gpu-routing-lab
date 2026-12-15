import { defaults, draws } from "./decoder-training.mjs?v=f6eaa61482c8";
import { installControls, icon, paintRange } from "./ui.js?v=f6eaa61482c8";

import { anonymousChoices, blindView, testPrompts } from "./studio-blind.mjs?v=f6eaa61482c8";
import {
  alternativeTable,
  ballot,
  chooseToken,
  counterTable,
  drawPreview,
  gradeChoices,
  updateDetail,
  inspectToken,
  prompts,
  results,
  selectedPath,
} from "./studio-view.mjs?v=f6eaa61482c8";
import { downloadStudy } from "./study-export.js?v=f6eaa61482c8";

installControls();
for (const [tool, symbol] of Object.entries({
  undo: "undo",
  base: "redo",
  save: "download",
  open: "upload",
})) {
  const btn = document.querySelector(`[data-tool="${tool}"]`);
  btn.insertAdjacentHTML("afterbegin", icon(symbol));
}

const get = (id) => document.getElementById(id);
const root = get("workspace");
const sessionKey = "rl-studio.draft.1";
const s = {
  tab: "ballot",
  settings: { ...defaults },
  pick: null,
  report: null,
  blind: [],
  heat: "ppo",
  inspectView: "prob",
};
let worker,
  busy = false,
  requestId = 0;
const pending = new Map();

function rpc(command, payload = {}) {
  const id = ++requestId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, command, payload });
  });
}

function connect() {
  worker?.terminate();
  worker = new Worker(new URL("./studio-worker.js?v=f6eaa61482c8", import.meta.url), {
    type: "module",
  });
  worker.onmessage = ({ data }) => {
    if (data.progress) {
      const { method, step } = data.progress;
      get("st-notice").textContent =
        `${method.toUpperCase()} · проход ${step} из ${s.settings.epochs}. Обновляем веса…`;
      return;
    }
    const job = pending.get(data.id);
    if (!job) return;
    pending.delete(data.id);
    if (data.error) job.reject(Error(data.error));
    else job.resolve(data.result);
  };
  worker.onerror = () => {
    for (const job of pending.values())
      job.reject(
        Error("Движок остановился. Обновите страницу для повторного запуска."),
      );
    pending.clear();
    worker.terminate();
    worker = null;
  };
}

function announce(text, error = false) {
  const node = get(error ? "st-error" : "st-notice");
  node.textContent = text;
  node.hidden = !text;
  if (error && text) node.scrollIntoView({ block: "nearest" });
}

async function task(label, fn) {
  if (busy) return;
  busy = true;
  root.inert = true;
  root.setAttribute("aria-busy", "true");
  document.querySelector(".model-tools").inert = true;
  announce("", true);
  announce(label);
  try {
    await fn();
    announce("");
  } catch (error) {
    announce("");
    announce(error.message, true);
    if (!s.batch || !worker) {
      const btn = document.createElement("button");
      btn.textContent = "Повторить";
      btn.onclick = () => location.reload();
      get("st-error").append(" ", btn);
    }
  } finally {
    root.inert = false;
    root.removeAttribute("aria-busy");
    document.querySelector(".model-tools").inert = false;
    busy = false;
  }
}

// Only the checkpoint explicitly chosen by the learner is kept across visits.
async function profile(buffer) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open("rl-studio", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("weights");
    req.onsuccess = () => resolve(req.result);
    req.onerror = req.onblocked = () =>
      reject(Error("Нет доступа к локальным весам."));
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(
        "weights",
        buffer === undefined ? "readonly" : "readwrite",
      );
      const store = tx.objectStore("weights");
      const req =
        buffer === undefined
          ? store.get("selected")
          : buffer === null
            ? store.delete("selected")
            : store.put(buffer, "selected");
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = tx.onerror = () =>
        reject(Error("Не удалось сохранить веса."));
    });
  } finally {
    db.close();
  }
}

function storageWarning(id, unavailable) {
  get(id).hidden = !unavailable;
  get("storage-note").hidden =
    get("draft-warning").hidden && get("weights-warning").hidden;
}

function persistDraft() {
  try {
    const review =
      s.report && s.tab !== "ballot"
        ? {
            tab: s.tab,
            pick: s.pick,
            prompt: s.preview.prompt,
            seed: s.preview.seed,
            blind: s.blind.map(({ seed, choice }) => ({ seed, choice })),
            counter: s.counter
              ? { index: s.counter.index, rating: s.counter.rating }
              : null,
          }
        : null;
    sessionStorage.setItem(
      sessionKey,
      JSON.stringify({
        model: s.state.id,
        batch: s.batch,
        ratings: s.ratings,
        settings: s.settings,
        review,
      }),
    );
    storageWarning("draft-warning", false);
  } catch {
    storageWarning("draft-warning", true);
  }
}

function updateModel() {
  const { round, method, canUndo } = s.state;
  const title = round
    ? `После раунда ${round} · ${method.toUpperCase()}`
    : "Исходные веса";
  get("origin").textContent =
    `Transformer · ${s.config.parameterCount.toLocaleString("ru-RU")} параметров · ${title}`;
  document.querySelector(".model-tools").hidden = false;
  document.querySelector("[data-tool=undo]").hidden = !canUndo;
  document.querySelector("[data-tool=base]").hidden = !round;
  document.querySelector("[data-tool=save]").hidden = !round;
}

function readiness() {
  const count = s.ratings.filter((r) => r !== null).length;
  const all = count === s.ratings.length;
  const dirty =
    get("prompt").value.trim() !== s.batch.prompt ||
    get("seed").valueAsNumber !== s.batch.seed ||
    Number(get("generation").elements.groupSize.value) !== s.batch.size;
  get("rating-count").textContent = `${count} из ${s.ratings.length}`;
  root
    .querySelectorAll(".st-progress i")
    .forEach((el, i) => el.classList.toggle("rated", s.ratings[i] !== null));
  const words =
    get("prompt").value.match(/[a-zа-яё]+|[0-9]+|[^\s]/giu)?.length ?? 0;
  get("word-count").textContent = `${words} / 22 ток.`;
  get("word-count").classList.toggle("over-limit", words > 22);
  get("remaining").textContent = dirty
    ? "Сначала получите ответы на изменённый запрос."
    : all
      ? "Стартовые веса одинаковы"
      : `Ещё оценок — ${s.ratings.length - count}`;
  get("train-model").disabled = dirty || !all;
  get("generate").querySelector("span").textContent = dirty
    ? "Получить ответы"
    : "Новая группа";
  root.querySelector("[data-action=same]").hidden = !dirty;
  get("equal-note").hidden = !all || new Set(s.ratings).size !== 1;
  get("st-answers").inert = dirty;
  get("st-answers").classList.toggle("st-muted", dirty);
  const ready =
    s.report &&
    !dirty &&
    s.ratings.every((v, i) => v === s.report.ratings[i]) &&
    Object.keys(s.settings).every(
      (key) => s.settings[key] === s.report.cfg[key],
    );
  root
    .querySelectorAll(".st-tabs [data-tab]:not([data-tab=ballot])")
    .forEach((el) => (el.disabled = !ready));
}

function rate(index, rating) {
  const id = s.batch.responses[index].join(".");
  s.batch.responses.forEach((tokens, i) => {
    if (tokens.join(".") !== id) return;
    s.ratings[i] = rating;
    for (const b of root.querySelectorAll(`[data-index="${i}"]`))
      b.setAttribute(
        "aria-pressed",
        String(Number(b.dataset.score) === rating),
      );
  });
  readiness();
  persistDraft();
}

function setupBallot() {
  root.innerHTML = ballot(s);
  readiness();
  get("generation").oninput = readiness;
  get("generation").onsubmit = (e) => {
    e.preventDefault();
    let seed = get("seed").valueAsNumber;
    const prompt = get("prompt").value.trim();
    const size = Number(get("generation").elements.groupSize.value);
    if (
      prompt === s.batch.prompt &&
      size === s.batch.size &&
      seed === s.batch.seed
    )
      seed = nextSeed(seed);
    task("Модель пишет ответы по одному токену…", () =>
      newGroup({ prompt, seed, size }),
    );
  };
  for (const input of get("training-options").querySelectorAll("input"))
    input.onchange = () => {
      s.settings[input.name] = Number(input.value);
      readiness();
      persistDraft();
    };
}

function nextSeed(seed) {
  return (seed + 1) % 2 ** 31;
}

async function newGroup(inputs, draft = null) {
  const batch = await rpc("generate", inputs);
  s.batch = batch;
  s.ratings = Array(batch.size).fill(null);
  s.counter = null;
  s.report = null;
  s.preview = null;
  s.blind = [];
  if (
    draft &&
    JSON.stringify(draft.batch.responses) === JSON.stringify(batch.responses) &&
    Array.isArray(draft.ratings) &&
    draft.ratings.length === batch.size &&
    draft.ratings.every((v) => v === null || [1, 2, 3, 4, 5].includes(v))
  ) {
    s.ratings = draft.ratings;
    for (const [k, allowed] of Object.entries({
      epochs: [1, 2, 4, 6],
      rate: [0.0001, 0.00025, 0.0005],
      epsilon: [0.1, 0.2, 0.3],
      beta: [0, 0.06, 0.2],
    }))
      if (allowed.includes(draft.settings?.[k]))
        s.settings[k] = draft.settings[k];
  }
  const review = draft?.review;
  if (
    review &&
    ["compare", "tokens"].includes(review.tab) &&
    s.ratings.every(Number.isInteger) &&
    typeof review.prompt === "string" &&
    review.prompt.length <= 225 &&
    Number.isInteger(review.seed)
  ) {
    // Reconstruct from the decisions and ratings. Session storage does not
    // contain copies of the actor weights or trusted numerical outputs.
    const result = await rpc("train", {
      ratings: s.ratings,
      options: s.settings,
      seed: review.seed,
    });
    s.report = result.report;
    s.preview =
      review.prompt === batch.prompt
        ? result.preview
        : await rpc("compare", { prompt: review.prompt, seed: review.seed });
    const c = review.counter;
    if (
      c &&
      Number.isInteger(c.index) &&
      c.index >= 0 &&
      c.index < batch.size &&
      [1, 2, 3, 4, 5].includes(c.rating)
    )
      s.counter = await rpc("counter", { index: c.index, rating: c.rating });
    if (Array.isArray(review.blind)) {
      for (const { seed, choice } of review.blind.slice(0, 3)) {
        const row = await blindTrial(seed);
        if (
          Number.isInteger(choice) &&
          choice >= -1 &&
          choice < row.rows.length
        )
          row.choice = choice;
        s.blind.push(row);
        if (row.choice === null) break;
      }
    }
    show(review.tab, review.pick);
    return;
  }
  show("ballot");
}

function show(tab, previous) {
  if (tab !== s.tab) s.inspectView = "prob";
  s.tab = tab;
  if (tab === "ballot") setupBallot();
  else {
    s.pick = chooseToken(s);
    const rows = tab === "tokens" ? s.report.rows : s.preview.rows;
    if (
      previous &&
      Object.hasOwn(rows, previous.row) &&
      typeof previous.row === "string" &&
      Number.isInteger(previous.t) &&
      rows[previous.row].tokens?.[previous.t] !== undefined
    )
      s.pick = { row: previous.row, t: previous.t };
    root.innerHTML = results(s);
    inspect();
    if (tab === "tokens") {
      const form = get("counter-form");
      const populate = (grade) => {
        get("counter-grade").innerHTML = gradeChoices(
          s,
          Number(form.elements.counterAnswer.value),
          grade,
        );
      };
      form.onchange = (event) => {
        clearCounter();
        if (event.target.name === "counterAnswer") populate();
      };
      form.onsubmit = (event) => {
        event.preventDefault();
        actions.counter();
      };
      populate(s.counter?.rating);
      displayCounter();
    } else {
      get("evaluate").onsubmit = (e) => {
        e.preventDefault();
        compare(get("eval-prompt").value.trim(), s.preview.seed);
      };
    }
  }
  persistDraft();
  if (root.getBoundingClientRect().top < 0) window.scrollTo(0, 0);
  requestAnimationFrame(() =>
    root.querySelector("h1")?.focus({ preventScroll: true }),
  );
}
function clearCounter() {
  s.counter = null;
  displayCounter();
  persistDraft();
}

function displayCounter() {
  const output = get("counter-result");
  if (output) output.innerHTML = counterTable(s);
}

async function blindTrial(seed) {
  const prompt = testPrompts(s.batch.prompt)[s.blind.length];
  return anonymousChoices(await rpc("compare", { prompt, seed }));
}

function openBlind() {
  const el = get("blind");
  el.innerHTML = blindView(s.blind, s.config.vocab);
  el.hidden = false;
  el.scrollIntoView({ block: "start" });
  requestAnimationFrame(() =>
    el.querySelector("h2")?.focus({ preventScroll: true }),
  );
  persistDraft();
}

function nextBlind() {
  task("Генерируем три ответа на новый запрос…", async () => {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0] >>> 1;
    s.blind.push(await blindTrial(seed));
    openBlind();
  });
}

function inspect() {
  const node = get("inspector");
  node.innerHTML = inspectToken(s);
  const target = node.querySelector("#alternatives");
  const slider = node.querySelector("#draw-number");
  let loaded = false;
  async function alternatives() {
    if (
      loaded ||
      (!target.getClientRects().length && !slider?.getClientRects().length)
    )
      return;
    loaded = true;
    const t = s.pick.t;
    try {
      const { options, edges } = await rpc("alternatives", {
        path: selectedPath(s),
        index: t,
        evalPrompt: s.tab === "compare" ? s.preview.prompt : null,
      });
      if (!target.isConnected) return;
      target.innerHTML = alternativeTable(s, options);
      if (!slider) return;
      const original = draws(s.preview.seed)()[t];
      const reset = get("draw-reset");
      function present(u) {
        get("draw-value").textContent = u.toLocaleString("ru-RU", {
          maximumFractionDigits: 6,
        });
        get("draw-preview").innerHTML = drawPreview(s.config.vocab, edges, u);
        reset.disabled = u === original;
      }
      slider.disabled = false;
      slider.oninput = () => present(slider.valueAsNumber);
      reset.onclick = () => {
        slider.value = String(original);
        paintRange(slider);
        present(original);
      };
      reset.onclick();
    } catch {
      const note = "Не удалось рассчитать варианты. Выберите токен ещё раз.";
      target.textContent = note;
      if (slider?.isConnected) get("draw-preview").textContent = note;
    }
  }
  node.querySelector(".lab-views").addEventListener("lab:view", (e) => {
    s.inspectView = e.detail;
    void alternatives();
  });
  void alternatives();
  displayCounter();
}

function pick(row, t, move = false) {
  const target = root.querySelector(
    `[data-row="${row}"][data-position="${t}"]`,
  );
  if (!target) return;
  s.pick = { row, t };
  const old = root.querySelector("[data-position][aria-pressed=true]");
  for (const node of target.parentElement.children) node.tabIndex = -1;
  old.setAttribute("aria-pressed", "false");
  target.setAttribute("aria-pressed", "true");
  target.tabIndex = 0;
  inspect();
  persistDraft();
  if (move) target.focus();
  else if (matchMedia("(max-width: 860px)").matches) {
    get("inspector").scrollIntoView({ block: "start" });
    get("inspector").querySelector("h2").focus({ preventScroll: true });
  }
}

function compare(prompt, seed) {
  task("Подаём трём моделям один запрос…", async () => {
    s.preview = await rpc("compare", { prompt, seed });
    show("compare");
  });
}

function train() {
  task("Готовим группу и считаем прогноз критика…", async () => {
    const { report, preview } = await rpc("train", {
      ratings: s.ratings,
      options: s.settings,
      seed: nextSeed(s.batch.seed),
    });
    s.report = report;
    s.preview = preview;
    s.counter = null;
    s.blind = [];
    show("compare");
  });
}

function swap(command, payload = {}) {
  task("Открываем версию модели…", async () => {
    s.state = await rpc(command, payload);
    updateModel();
    try {
      await profile(await rpc("export", { method: "current" }));
      storageWarning("weights-warning", false);
      get("persistence").textContent = s.state.round
        ? "Веса выбранной версии сохранены в этом браузере. Текст и оценки не покидают устройство."
        : "Открыта исходная модель. Текст и оценки не покидают устройство.";
    } catch {
      storageWarning("weights-warning", true);
      get("persistence").textContent =
        "Обучение идёт на этом устройстве. Сервер не получает ваши оценки и веса.";
    }
    await newGroup({
      prompt: s.batch.prompt,
      seed: nextSeed(s.batch.seed),
      size: s.batch.size,
    });
  });
}

function download(method) {
  task("Собираем файл модели…", async () => {
    const data = await rpc("export", { method });
    const branch = method === "current" ? s.state.method : method;
    const n = s.state.round + Number(method !== "current");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([data], { type: "application/octet-stream" }),
    );
    a.download = `rl-lab-${branch}-${n}.rlm`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  });
}

const actions = {
  shuffle: () => {
    get("seed").value = crypto.getRandomValues(new Uint32Array(1))[0] >>> 1;
    readiness();
  },
  defaults: () => {
    s.settings = { ...defaults };
    for (const input of get("training-options").querySelectorAll("input"))
      input.checked = Number(input.value) === s.settings[input.name];
    readiness();
    persistDraft();
  },
  blind: () => (s.blind.length ? openBlind() : nextBlind()),
  hideBlind: () => {
    get("blind").hidden = true;
    root.querySelector("[data-action=blind]").focus();
  },
  blindNext: nextBlind,
  blindRestart: () => {
    s.blind = [];
    nextBlind();
  },
  draw: () => {
    const tab = get("inspector").querySelector("[data-view=draw]");
    tab.click();
    tab.focus();
  },
  fork: () => {
    s.inspectView = "prob";
    const { row, t } = chooseToken(s);
    pick(row, t);
  },
  same: () => setupBallot(),
  train,
  sample: () =>
    compare(get("eval-prompt").value.trim(), nextSeed(s.preview.seed)),
  original: () => compare(s.batch.prompt, s.preview.seed),
  counter: () =>
    task("Повторяем оба обучения с одной заменой…", async () => {
      s.counter = await rpc("counter", {
        index: Number(get("counter-form").elements.counterAnswer.value),
        rating: Number(get("counter-form").elements.counterGrade.value),
      });
      persistDraft();
      displayCounter();
      get("counter-result").scrollIntoView({ block: "nearest" });
    }),
  backToWord: () =>
    root.querySelector("[data-position][aria-pressed=true]").focus(),
  export: () =>
    downloadStudy("transformer", {
      version: 1,
      base: s.config.sha256,
      start: s.state,
      backend: s.backend,
      vocabulary: s.config.vocab,
      batch: s.batch,
      training: s.report,
      comparison: s.preview,
      counterfactual: s.counter,
      blind: s.blind,
    }),
};

root.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (busy || !button) return;
  const d = button.dataset;
  if (d.action) actions[d.action]();
  else if (d.promptId !== undefined) {
    get("prompt").value = prompts[Number(d.promptId)][1];
    readiness();
    requestAnimationFrame(() => get("prompt").focus({ preventScroll: true }));
  } else if (d.update) {
    for (const b of root.querySelectorAll("[data-update]"))
      b.setAttribute("aria-pressed", String(b === button));
    for (const row of root.querySelectorAll("[data-pass]"))
      row.classList.toggle("is-chosen", row.dataset.pass === d.update);
    get("step-values").innerHTML = updateDetail(s, Number(d.update));
  } else if (d.heat) {
    s.heat = d.heat;
    root.querySelector(".results").dataset.heat = s.heat;
    root
      .querySelectorAll("button[data-heat]")
      .forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
  } else if (d.preference !== undefined) {
    s.blind.at(-1).choice = Number(d.preference);
    openBlind();
  } else if (d.revisit !== undefined) {
    const trial = s.blind[Number(d.revisit)];
    compare(trial.prompt, trial.seed);
  } else if (d.tab) show(d.tab);
  else if (d.score) rate(Number(d.index), Number(d.score));
  else if (d.position !== undefined) pick(d.row, Number(d.position));
  else if (d.shift) {
    pick(s.pick.row, s.pick.t + Number(d.shift));
    get("inspector")
      .querySelector(`[data-shift="${d.shift}"]:enabled`)
      ?.focus({ preventScroll: true });
  } else if (d.choose) swap("choose", { method: d.choose });
  else if (d.download) download(d.download);
});

root.addEventListener("keydown", (e) => {
  const b = e.target.closest("[data-position]");
  if (!b || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
  e.preventDefault();
  const t = Number(b.dataset.position);
  const position = {
    ArrowLeft: t - 1,
    ArrowRight: t + 1,
    Home: 0,
    End: b.parentElement.childElementCount - 1,
  };
  pick(b.dataset.row, position[e.key], true);
});

document.querySelector(".model-tools").onclick = (e) => {
  const id = e.target.closest("button")?.dataset.tool;
  if (!id || busy) return;
  if (id === "open") get("upload").click();
  if (id === "save") download("current");
  if (id === "undo") swap("undo");
  if (id === "base") swap("reset");
};

get("upload").onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file || busy) return;
  if (file.size > 2_000_000) {
    announce("Нужен файл .rlm до 2 МБ, скачанный в этой лаборатории.", true);
    return;
  }
  try {
    swap("import", { buffer: await file.arrayBuffer() });
  } catch {
    announce("Не удалось прочитать файл.", true);
  }
};

async function init() {
  connect();
  let saved = null;
  try {
    saved = await profile();
  } catch {
    storageWarning("weights-warning", true);
  }
  const info = await rpc("init", { saved });
  const { config, state, backend } = info;
  Object.assign(s, { config, state, backend });
  updateModel();
  const n = (v) => v.toLocaleString("ru-RU");
  const meta = config.training;
  get("model-spec").textContent =
    `У модели ${n(config.parameterCount)} параметров, ${config.layers} слоя, по ${config.heads} головы внимания в каждом и ${n(config.vocab.length)} токенов в словаре. Обучение на ${n(meta.examples)} парах запроса и ответа. Выбран шаг ${n(meta.steps)} с наименьшей ошибкой на ${meta.validation} отложенных парах. В этой вкладке работает ${backend}.`;
  if (info.restoreError) announce(info.restoreError, true);
  let draft;
  try {
    draft = JSON.parse(sessionStorage.getItem(sessionKey));
  } catch {
    draft = null;
  }
  const batch = draft?.batch;
  if (
    draft?.model === state.id &&
    typeof batch?.prompt === "string" &&
    batch.prompt.length <= 225
  ) {
    try {
      await newGroup(
        { prompt: batch.prompt, size: batch.size, seed: batch.seed },
        draft,
      );
      return;
    } catch {
      /* Skip incompatible drafts; the chosen weights remain loaded. */
    }
  }
  await newGroup({ prompt: prompts[0][1], seed: 42, size: 4 });
}

task("Открываем Transformer на вашем устройстве…", init);
