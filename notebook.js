import { sheet, choices, icon } from "./ui.js?v=f6eaa61482c8";
import references from "./reference-runs.mjs?v=f6eaa61482c8";
import {
  gridNames,
  gridScenarios,
  seaDomain,
  seaScenarios,
} from "./nav-model.mjs?v=f6eaa61482c8";
import {
  radioNames,
  radioScenarios,
  windActions,
  windScenarios,
} from "./uncertainty-model.mjs?v=f6eaa61482c8";
import { passedTrial, trialFor } from "./mission-paths.mjs?v=f6eaa61482c8";
import { clearDraft, matchingDraft, saveDraft } from "./drafts.mjs?v=f6eaa61482c8";
import { challengeResult, replayOpponent } from "./challenge.mjs?v=f6eaa61482c8";
import {
  missions,
  record,
  linkTo,
  challengeLink,
  sameConditions,
  firstDifference,
  compareRuns,
} from "./experiment-record.mjs?v=f6eaa61482c8";

const prefix = "rl-notebook.1.";
const scenarioNames = {
  ...gridScenarios,
  ...seaScenarios,
  ...radioScenarios,
  ...windScenarios,
  burst: "Всплеск запросов",
  fanout: "Веер вызовов",
  rollout: "Выкладка модели",
};
const actionNames = {
  grid: [...gridNames, "Переждать"],
  horizon: seaDomain(0).names,
  drift: windActions,
  bandit: [...radioNames, ...radioNames.map((name) => name + " · экспресс")],
};
function describeAction(run, index) {
  const action = run.actions[index];
  if (action === undefined) return "Конец партии";
  if (run.route === "lab") return action ? `Батч ${action}` : "Ждать";
  return actionNames[run.route][action] ?? "Ход " + action;
}

let lastRemoved = null;
const cache = new Map();
const esc = (x) =>
  String(x).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const fmt = (x) =>
  Number(x).toLocaleString("ru-RU", { maximumFractionDigits: 3 });
const date = (x) =>
  new Date(x).toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const slug = /^[a-z0-9-]{1,60}$/;
let storageAvailable = true;

export function readStored() {
  try {
    const disk = new Map();
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      try {
        const id = key.slice(prefix.length),
          r = JSON.parse(localStorage.getItem(key));
        if (!slug.test(id) || r.version !== 1 || !Number.isFinite(r.date))
          continue;
        disk.set(id, { ...record(r.route, r, r.forecast, r.date), id });
      } catch {
        /* Ignore incomplete records from an interrupted or old client. */
      }
    }
    for (const [id, r] of cache)
      if (!r.memory && !disk.has(id)) cache.delete(id);
    for (const [id, r] of disk) cache.set(id, r);
  } catch {
    storageAvailable = false;
  }
  return [...cache.values()].sort((a, b) => b.date - a.date);
}

export function storeRun(route, detail, prediction) {
  const run = record(route, detail, prediction);
  const old = readStored().find(
    (v) =>
      sameConditions(v, run) &&
      firstDifference(v.actions, run.actions) === null &&
      JSON.stringify(v.forecast) === JSON.stringify(run.forecast),
  );
  if (old) return old;
  const id =
    crypto.randomUUID?.() ??
    Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  try {
    localStorage.setItem(prefix + id, JSON.stringify(run));
  } catch {
    storageAvailable = false;
    run.memory = true;
  }
  const entry = { ...run, id };
  cache.set(id, entry);
  return entry;
}

function exportRows(rows) {
  const data = {
    format: "rl-laboratory/1",
    experiments: rows.map(({ id, memory, ...r }) => ({
      ...r,
      replay: linkTo(r.route, r),
    })),
  };
  const u = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = u;
  a.download = "rl-experiments.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}

export function predictionBox(
  parent,
  route,
  getState,
  draft,
  opponent,
  onPredict,
) {
  const m = missions[route];
  const forecastQuestion = {
    lab: "Сколько запросов опоздает за всю смену? Учитывается каждый ответ дольше 12 мс.",
    bandit:
      "Сколько баллов вы заработаете за 16 передач с учётом платы за экспресс?",
    drift:
      "Какой будет прибыль после продажи энергии и всех расходов за смену?",
    grid: "Сколько баллов наберёт экспедиция с учётом пути обратно?",
    horizon: "Сколько баллов останется за рейс после расходов и штрафов?",
  };
  const editor = `<div class="protocol-drawer">
    <p>${forecastQuestion[route]}</p>
    <form>
    ${choices(
      "dir",
      "Граница",
      [
        ["min", "Не меньше"],
        ["max", "Не больше"],
      ],
      m.direction,
    )}
    <label>${route === "lab" ? "Число опозданий" : "Баллы за эпизод"}<input name="target" ${route === "lab" ? `min="0"` : ""} aria-label="Численная граница прогноза" type="number" step="any" required placeholder="Ваш прогноз"></label>
    <div class="lab-actions"><button class="lab-main" type="submit">Записать прогноз</button><output aria-live="polite"></output></div></form>
    <p>${esc(m.protocol)}</p><a href="${m.source[1]}" target="_blank" rel="noopener noreferrer">${esc(m.source[0])} ↗</a></div>`;
  parent.innerHTML =
    sheet("forecast", "Мой прогноз", editor, {
      symbol: "target",
      title: "Прогноз до первого хода",
    }) + '<div class="mission-receipt" aria-live="polite"></div>';
  const form = parent.querySelector("form"),
    result = form.querySelector("output");
  form.elements.dir.value = m.direction;
  let prediction = draft?.forecast ?? null;
  const summary = parent.querySelector("[data-open-sheet] span");
  const originalTitle = summary.textContent;
  function displayPrediction() {
    if (prediction) {
      form.elements.dir.value = prediction.direction;
      form.elements.target.value = prediction.target;
      summary.textContent = `Мой прогноз · ${m.metric} ${prediction.direction === "max" ? "≤" : "≥"} ${fmt(prediction.target)}`;
    } else {
      summary.textContent = originalTitle;
      form.reset();
      form.elements.dir.value = m.direction;
    }
  }
  function against(state) {
    if (opponent?.seed === state.seed && opponent.scenario === state.scenario)
      return opponent.actions;
  }
  function progress(previewOnly = false) {
    const state = getState();
    if (!state) return;
    if (previewOnly) {
      draft = matchingDraft(route, { ...state, against: against(state) });
      prediction = draft?.forecast ?? null;
      displayPrediction();
      result.textContent = "";
      return draft;
    }
    if (
      !state.actions.length ||
      state.seed !== prediction?.seed ||
      state.scenario !== prediction?.scenario
    ) {
      prediction = null;
      displayPrediction();
      result.textContent = "";
    }
    if (!state.actions.length) clearDraft(route, draft);
    draft = saveDraft(route, state, prediction, against(state));
    if (draft?.memory)
      summary.textContent = originalTitle + " · Только в этой вкладке";
    return draft;
  }
  displayPrediction();
  form.onsubmit = (e) => {
    e.preventDefault();
    const st = getState();
    if (!st || st.actions.length) {
      result.textContent =
        "Прогноз принимается до первого решения. Начните новый эпизод.";
      return;
    }
    const target = form.elements.target.valueAsNumber;
    if (!Number.isFinite(target)) return;
    prediction = {
      seed: st.seed,
      scenario: st.scenario,
      metric: m.metric,
      direction: form.elements.dir.value,
      target,
    };
    draft = saveDraft(route, st, prediction, against(st));
    displayPrediction();
    onPredict(draft);
    form.closest("dialog").close();
    result.textContent = draft.memory
      ? "Прогноз сохранён только в этой вкладке."
      : "Прогноз сохранён для этой попытки.";
  };
  return {
    progress,
    result(detail) {
      const run = storeRun(route, detail, prediction);
      clearDraft(route, draft);
      draft = null;
      prediction = null;
      displayPrediction();
      result.textContent = "Опыт завершён.";
      return run;
    },
  };
}

function forecastText(r) {
  const f = r.forecast;
  if (!f) return "";
  return `<p class="notebook-evidence"><b>${f.met ? "Прогноз выдержал проверку." : "Прогноз разошёлся с результатом."}</b> ${esc(f.metric)} ${f.direction === "min" ? "≥" : "≤"} ${fmt(f.target)}. Факт — ${fmt(f.actual)}.</p>`;
}

function invite(run) {
  return `<button class="lab-action" data-invite="${challengeLink(run.route, run)}">${icon("compare")}Скопировать вызов</button><output aria-live="polite"></output>`;
}

export function showReceipt(el, entry) {
  el.innerHTML = `<span>${entry.memory ? "Запись доступна только в этой вкладке." : "Эпизод сохранён в вашем журнале."}</span> <a href="#journal?entry=${entry.id}">Разобрать результат →</a>${forecastText(entry)}<div class="book-actions">${invite(entry)}<small>Другой игрок получит те же условия. Итог откроется после игры.</small></div>`;
}

export function challengeNotice(parent, route, opponent, request) {
  const panel = document.createElement("div");
  panel.className = "challenge-panel";
  panel.setAttribute("role", "status");
  parent.prepend(panel);
  const start = linkTo(route, opponent, 0);
  const same = (state) =>
    state.seed === opponent.seed && state.scenario === opponent.scenario;
  let generation = 0;
  function update(state) {
    generation++;
    const text = same(state)
      ? "<b>Вызов принят.</b> Играйте на тех же условиях, что и соперник. Его результат откроется на финише."
      : `Условия изменились. <a href="${challengeLink(route, opponent)}">Вернуться к вызову</a>`;
    panel.innerHTML = `${text} <a href="${start}">Играть без соперника</a>`;
  }
  async function finish(run) {
    if (!same(run)) return;
    const current = ++generation;
    panel.textContent = "Проверяем ходы соперника…";
    if (panel.getClientRects().length)
      panel.scrollIntoView({ block: "nearest" });
    try {
      const replay = await replayOpponent(route, opponent, request);
      if (!panel.isConnected || current !== generation) return;
      const { title, rule, fork, rows } = challengeResult(
        run,
        opponent,
        replay,
      );
      const branch =
        fork === null
          ? "Все ходы совпали."
          : `Первое отличие — ход ${fork + 1}. <a href="${linkTo(route, run, fork)}">Переиграть отсюда</a>`;
      panel.innerHTML = `<h2>${title}</h2><p>${rule}</p>
        <div class="scroll" tabindex="0"><table><thead><tr><th>Показатель</th><th>Вы</th><th>Соперник</th></tr></thead>
        <tbody>${rows.map((row) => `<tr><th>${esc(row.label)} · ${esc(row.unit)}</th><td>${fmt(row.player)}</td><td>${fmt(row.value)}</td></tr>`).join("")}</tbody></table></div>
        <p>${branch} <a href="${linkTo(route, opponent)}">Открыть партию соперника</a></p>`;
    } catch (error) {
      if (!panel.isConnected || current !== generation) return;
      panel.textContent = "Сравнение недоступно. " + error.message + " ";
      const retry = document.createElement("button");
      retry.textContent = "Повторить проверку";
      retry.onclick = () => finish(run);
      panel.append(retry);
    }
  }
  update(opponent);
  return { update, finish };
}

const sampleNames = {
  lab: ["GPU", "./accelerator.webp?v=f6eaa61482c8"],
  bandit: ["Радио", "./radio.webp?v=f6eaa61482c8"],
  drift: ["Ветер", "./drift.webp?v=f6eaa61482c8"],
  grid: ["Горы", "./trail.webp?v=f6eaa61482c8"],
  horizon: ["Рейс", "./cargo.webp?v=f6eaa61482c8"],
};

function exampleLink(route, current) {
  const [short, image] = sampleNames[route];
  return `<a href="#journal?sample=${route}" aria-current="${route === current}" aria-label="${esc(missions[route].title)}">
    <img alt="" width="58" height="48" src="${image}">
    <b>${esc(missions[route].title)}</b>
    <span>Изменён ход ${references[route].split + 1}</span><strong>${short}</strong>
  </a>`;
}

function workedExample(route) {
  const { a, b, split, intervention } = references[route];
  const d = compareRuns(a, b);
  const result = {
    lab: "Короткий батч освободил карту раньше. Ни один запрос не опоздал, но за то же время GPU выполнила меньше фоновой работы.",
    bandit:
      "Экспресс поменял время первой квитанции. Во втором ходе операторы поменялись способами отправки, и оба набрали поровну.",
    drift:
      "Прогноз радара помог изменить план работы батареи. В этом прогоне плата за информацию окупилась.",
    grid: "Дорога заняла два лишних шага. Даже при одном и том же планировщике после первого решения путь меняется.",
    horizon:
      "Рейс занял столько же дней. Отложив заправку, капитан перестроил маршрут и набрал больше баллов.",
  }[route];
  return `<div class="reference-sheet"><div class="run-title"><small>${esc(scenarioNames[a.scenario])} · начальное число ${a.seed}</small><h2>${esc(missions[route].title)}</h2></div>
  <div class="reference-choice"><small>Ход ${split + 1}</small><div><b>${esc(describeAction(a, split))}</b>${icon("arrow")}<b>${esc(describeAction(b, split))}</b></div></div>
  <p>${esc(intervention)}</p><div class="scroll" tabindex="0"><table><caption>Итог двух полных прохождений</caption><thead><tr><th>Показатель</th><th>Было</th><th>Стало</th><th>Разница</th></tr></thead><tbody>${d.metrics.map((m) => `<tr><th>${esc(m.label)} · ${esc(m.unit)}</th><td>${fmt(m.base)}</td><td>${fmt(m.value)}</td><td>${m.delta > 0 ? "+" : ""}${fmt(m.delta)}</td></tr>`).join("")}</tbody></table></div>
  <p class="reference-insight">${result}</p>
  <div class="book-actions"><a class="atlas-start" href="${linkTo(route, a, split)}">Сделать свой ход →</a><a href="${linkTo(route, a)}">До замены</a><a href="${linkTo(route, b)}">После замены</a></div>
  <p><small>Это разобранный случай на одной трассе. Проверка на других потоках доступна в лаборатории самой миссии.</small></p></div>`;
}

export function renderJournal(el, requested) {
  const runs = readStored();
  const chosen = runs.find((r) => r.id === requested) ?? runs[0];
  const storage = storageAvailable
    ? "Журнал хранится в этом браузере."
    : "Хранилище браузера недоступно. Экспортируйте записи до закрытия страницы.";
  el.innerHTML = `<header class="folio-head"><div><a href="#experiments">← К миссиям</a><h1>Журнал опытов</h1><p>Вернитесь к развилке, измените одно решение и сравните два прогона при одинаковых условиях.</p></div>${runs.length ? `<button class="lab-action" data-export>${icon("download")}Скачать JSON</button>` : ""}</header>`;
  const requestedSample = new URLSearchParams(location.hash.split("?")[1]).get(
    "sample",
  );
  if (lastRemoved) {
    el.insertAdjacentHTML(
      "beforeend",
      '<div class="book-actions removed-note"><span>Запись удалена.</span><button data-undo-remove>Вернуть запись</button></div>',
    );
    el.querySelector("[data-undo-remove]").onclick = () => {
      const { id, memory, ...run } = lastRemoved;
      try {
        localStorage.setItem(prefix + id, JSON.stringify(run));
      } catch {
        run.memory = true;
        storageAvailable = false;
      }
      cache.set(id, { ...run, id });
      lastRemoved = null;
      location.hash = "journal?entry=" + id;
    };
  }
  const sample = Object.hasOwn(missions, requestedSample)
    ? requestedSample
    : !runs.length && !location.hash.includes("mine")
      ? "lab"
      : null;
  el.insertAdjacentHTML(
    "beforeend",
    `<div class="notebook-tabs"><a href="#journal?mine=1" aria-current="${sample ? "false" : "page"}">Мои прогоны · ${runs.length}</a><a href="#journal?sample=lab" aria-current="${sample ? "page" : "false"}">Примеры</a></div>`,
  );
  if (el.querySelector("[data-export]"))
    el.querySelector("[data-export]").onclick = () => exportRows(runs);
  if (sample) {
    el.insertAdjacentHTML(
      "beforeend",
      `<div class="notebook-layout"><aside class="sample-list" aria-label="Примеры миссий"><h2>Пять разборов</h2><div class="run-list">${Object.keys(
        missions,
      )
        .map((k) => exampleLink(k, sample))
        .join(
          "",
        )}</div></aside><article class="run-report">${workedExample(sample)}</article></div>${runs.length ? "" : "<p>Ваш первый собственный протокол появится здесь после завершения миссии.</p>"}<small>${storage}</small>`,
    );
    return;
  }

  if (!runs.length) {
    el.insertAdjacentHTML(
      "beforeend",
      `<section class="empty-book"><h2>Здесь появится ваш первый результат</h2><p>Завершите миссию, чтобы вернуться к любому её решению. Для начала можно открыть один из пяти готовых разборов.</p><a href="#journal?sample=lab">Посмотреть пример →</a></section><small>${storage}</small>`,
    );
    return;
  }
  el.insertAdjacentHTML(
    "beforeend",
    `<div class="notebook-layout"><aside aria-label="Ваши прогоны"><h2>Прогоны · ${runs.length}</h2><div class="run-list">${runs.map((r) => `<a href="#journal?entry=${r.id}" aria-current="${r.id === chosen.id ? "true" : "false"}"><b>${esc(missions[r.route].title)}</b><span>${date(r.date)} · число ${r.seed}</span><small>${esc(r.metrics[0].label)}: ${fmt(r.metrics[0].value)} ${esc(r.metrics[0].unit)}</small></a>`).join("")}</div></aside><article class="run-report"></article></div><small>${storage}</small>`,
  );
  const report = el.querySelector(".run-report"),
    r = chosen;
  const peers = runs.filter(
    (v) =>
      v.id !== r.id &&
      sameConditions(v, r) &&
      firstDifference(v.actions, r.actions) !== null,
  );
  const trial = trialFor(r.route, r);
  report.innerHTML = `<div class="run-title"><h2>${esc(missions[r.route].title)}</h2><small>${esc(scenarioNames[r.scenario] ?? r.scenario)} · число ${r.seed} · ходов ${r.actions.length}</small></div>
   ${trial ? `<p class="notebook-evidence"><b>${passedTrial(r) ? "Испытание пройдено" : "Цель не достигнута"}.</b> ${trial.goal}</p>` : ""}
   <div class="run-measures">${r.metrics.map((m) => `<div><span>${esc(m.label)}</span><strong>${fmt(m.value)}</strong><small>${esc(m.unit)}</small></div>`).join("")}</div>
   <p>${esc(r.conclusion)}</p>${forecastText(r)}
   <div class="book-actions">${invite(r)}<small>Ссылка передаёт условия и ходы без личного прогноза. Баллы соперника появятся на финише.</small></div>
   <div class="branch-control"><h3>Изменить решение</h3><p>Выберите ход. Предыдущие действия будут воспроизведены на прежнем потоке. После выбранной развилки вы снова управляете агентом.</p>
   <label>Начать перед ходом <output data-turn>1</output> из ${r.actions.length}<input aria-label="Ход для развилки" type="range" min="1" max="${r.actions.length}" value="1"></label>
   <p>Ваш выбор на этом ходу — <b data-action-name>${esc(describeAction(r, 0))}</b>.</p>
   <div class="book-actions"><a class="atlas-start" data-branch href="${linkTo(r.route, r, 0)}">Сыграть с этой точки →</a><a href="${linkTo(r.route, r)}">Открыть весь протокол</a></div></div>
   <div class="paired-study"><h3>Парное сравнение</h3>${peers.length ? `<label>С чем сравнить выбранный прогон<select data-peer>${peers.map((v) => `<option value="${v.id}">${date(v.date)} · ${v.actions.length} ходов · ${fmt(v.metrics[0].value)} ${esc(v.metrics[0].unit)}</option>`).join("")}</select></label><div data-diff></div>` : "<p>Завершите ещё один вариант на том же seed и сценарии. В журнале появятся первый расходящийся ход и разница итоговых показателей.</p>"}</div>
   <div class="run-admin"><button type="button" class="lab-tool" data-remove>Удалить эту запись</button></div>`;
  const slider = report.querySelector('input[type="range"]');
  slider.oninput = () => {
    report.querySelector("[data-turn]").textContent = slider.value;
    report.querySelector("[data-action-name]").textContent = describeAction(
      r,
      Number(slider.value) - 1,
    );
    report.querySelector("[data-branch]").href = linkTo(
      r.route,
      r,
      Number(slider.value) - 1,
    );
  };
  const select = report.querySelector("[data-peer]");
  if (select) {
    const display = () => {
      const baseline = peers.find((v) => v.id === select.value),
        d = compareRuns(baseline, r);
      report.querySelector("[data-diff]").innerHTML =
        `<p>На ходу ${d.after + 1} траектории впервые разошлись. В выбранной партии — «${esc(describeAction(r, d.after))}», в другой — «${esc(describeAction(baseline, d.after))}». Разница включает последствия всех последующих действий.</p>
    <a href="${linkTo(r.route, r, d.after)}">Переиграть с первого отличия</a>
    <div class="scroll" tabindex="0"><table><thead><tr><th>Метрика</th><th>Для сравнения</th><th>Выбранный</th><th>Разница</th></tr></thead><tbody>${d.metrics.map((m) => `<tr><th>${esc(m.label)}</th><td>${fmt(m.base)}</td><td>${fmt(m.value)}</td><td>${m.delta > 0 ? "+" : ""}${fmt(m.delta)} ${esc(m.unit)}</td></tr>`).join("")}</tbody></table></div>`;
    };
    select.onchange = display;
    display();
  }
  report.querySelector("[data-remove]").onclick = () => {
    try {
      if (!r.memory) localStorage.removeItem(prefix + r.id);
    } catch {
      report.querySelector("[data-remove]").textContent =
        "Хранилище недоступно. Повторить удаление";
      return;
    }
    lastRemoved = r;
    cache.delete(r.id);
    if (location.hash === "#journal") renderJournal(el);
    else location.hash = "journal";
  };
}
