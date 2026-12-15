import { sheet, icon, paintRange } from "./ui.js?v=f6eaa61482c8";
import { catalogEntries, openFirstLesson } from "./welcome.js?v=f6eaa61482c8";
import { paths, trialFor, passedTrial } from "./mission-paths.mjs?v=f6eaa61482c8";
import { draftPrefix, matchingDraft, resumeLink } from "./drafts.mjs?v=f6eaa61482c8";
import { mountNavMission } from "./nav-missions.js?v=f6eaa61482c8";
import { mountUncertaintyMission } from "./uncertainty-missions.js?v=f6eaa61482c8";
import {
  missions,
  readLocation,
  linkTo,
  challengeLink,
} from "./experiment-record.mjs?v=f6eaa61482c8";
import {
  challengeNotice,
  predictionBox,
  showReceipt,
  renderJournal,
  readStored,
} from "./notebook.js?v=f6eaa61482c8";
import references from "./reference-runs.mjs?v=f6eaa61482c8";
import { initEpisodeGame } from "./episode-game.js?v=f6eaa61482c8";
import { initWorld } from "./worlds.js?v=f6eaa61482c8";
import { initGpuGame } from "./gpu-game.js?v=f6eaa61482c8";
import { environmentPage } from "./environment-page.js?v=f6eaa61482c8";
import { course } from "./lesson.js?v=f6eaa61482c8";
import { request, closeSession } from "./transport.js?v=f6eaa61482c8";
const $ = (id) => document.getElementById(id),
  num = (id) => Number($(id).value);
const names = {
  fixed: "Фиксированный",
  q: "Q-learning",
  ddqn: "Double DQN",
  ppo: "PPO",
  current: "Учебный агент",
  pair: "Второй штраф",
};
const actions = ["Ждать", "8", "16", "32", "64", "128"];
const fmt = (v, d = 2) =>
  Number(v).toLocaleString("ru-RU", { maximumFractionDigits: d });
const pct = (v) => fmt(100 * v) + "%",
  speed = (v) => fmt(v / 1e6);
let rates = [],
  cursor = 0,
  runs = {},
  length = 1,
  stamp = 0,
  frame = 0,
  busy = false,
  loop = false,
  sessions = [],
  tab = "episode";
let dragIndex = null;
let prior = null;
let compared = null,
  trained = null,
  predictions = [],
  validation = [],
  stageConfig = "";
function scenario() {
  return {
    rates: [...rates],
    duration: num("duration"),
    deadline: num("deadline") / 1000,
    limit: num("limit") / 100,
    seed: num("seed"),
    group: num("group"),
  };
}
function config() {
  return Object.fromEntries(
    [
      "family",
      "source",
      "width",
      "alpha",
      "eta",
      "beta",
      "step",
      "multiplier",
    ].map((k) => {
      const field = $(k);
      if (k === "family" || k === "source") return [k, field.value];
      // An unfinished edit to a hidden PPO field must not affect a Q run.
      if (
        field.type === "number" &&
        field.closest("label").hidden &&
        inputIssue(field)
      ) {
        return [k, Number(field.defaultValue)];
      }
      return [k, num(k)];
    }),
  );
}
function policies() {
  return [...document.querySelectorAll("#policies input:checked")].map(
    (x) => x.value,
  );
}
function duelContext() {
  const policiesText = new Intl.ListFormat("ru", {
    type: "conjunction",
  }).format(
    policies().map((k) =>
      k === "fixed" ? `фиксированный батч ${num("fixed")}` : names[k],
    ),
  );
  $("duel-context").textContent =
    policies().length >= 2
      ? `Сравните ${policiesText} на одном потоке запросов. У каждого запроса ${fmt(num("deadline"))} мс на ответ.`
      : "Отметьте хотя бы две стратегии ниже. Они получат один и тот же поток запросов.";
}
function runName(key, r) {
  return r.label || names[key];
}
function message(text, error = false) {
  $("status").textContent = text;
  $("compute").hidden = !busy || error || text === "Готово.";
  $("compute").textContent = text;
  $("status").className = error ? "error" : "";
  $("status").hidden = !error && (text === "Готово." || text === "Вычисление…");
}
async function api(route, body = {}) {
  return request(route, { scenario: scenario(), ...body });
}
function ready() {
  const live = !!sessions.length;
  for (const id of ["next", "auto", "adapt"])
    $(id).disabled = !live || busy || loop;
  $("pause").disabled = !loop;
  $("current").disabled = !live;
  for (const id of ["start", "pair", "evaluate", "run", "risk"])
    $(id).disabled = busy || loop;
  for (const el of document.querySelectorAll(
    "#lab .controls input,#lab .controls select,#preset,#fixed,#altEta,#policies input,#lab [data-tab]",
  ))
    el.disabled = busy || loop;
  $("current").disabled = !live || busy || loop;
  const f = $("family").value;
  $("eta").disabled = busy || loop || f === "ppo";
  $("altEta").disabled = $("eta").disabled;
  $("pair").disabled = busy || loop || f === "ppo";
  $("width").disabled =
    busy || loop || f === "q" || $("source").value === "checkpoint";
  for (const id of ["step", "multiplier"])
    $(id).disabled = busy || loop || f !== "ppo";
  for (const id of ["step", "multiplier"])
    $(id).closest("label").hidden = f !== "ppo";
  $("width").closest("label").hidden = f === "q";
  $("eta").closest("label").hidden = $("penalty-pair").hidden = f === "ppo";
}
function inputIssue(field) {
  const value = field.valueAsNumber;
  if (!Number.isFinite(value)) return "Введите число.";
  if (value < Number(field.min) || value > Number(field.max))
    return `Допустимо от ${fmt(field.min, 4)} до ${fmt(field.max, 4)}.`;
  if (field.id === "seed" && !Number.isInteger(value))
    return "Начальное число должно быть целым.";
  return "";
}

function showInputIssue(field, text) {
  const id = field.id + "-issue";
  if (!text) {
    field.removeAttribute("aria-invalid");
    field.removeAttribute("aria-describedby");
    $(id)?.remove();
    return;
  }
  const note = $(id) ?? document.createElement("small");
  note.className = "gpu-field-error";
  note.id = id;
  note.textContent = text;
  field.setAttribute("aria-invalid", "true");
  field.setAttribute("aria-describedby", id);
  if (!note.isConnected) field.after(note);
}
const numericFields = [
  ...document.querySelectorAll(
    "#traffic-options input[type=number],#gpu-train input[type=number]",
  ),
];
for (const field of numericFields)
  field.addEventListener("input", () => {
    if (field.hasAttribute("aria-invalid"))
      showInputIssue(field, inputIssue(field));
  });

function checkInputs(pair) {
  for (const field of numericFields) {
    if (field.closest("[hidden]") || (field.id === "altEta" && !pair)) continue;
    const issue = inputIssue(field);
    showInputIssue(field, issue);
    if (issue) {
      field.scrollIntoView({ block: "center" });
      field.focus({ preventScroll: true });
      return false;
    }
  }
  return true;
}

async function job(fn, pair = false) {
  if (busy) return;
  if (!checkInputs(pair)) {
    loop = false;
    ready();
    return;
  }
  busy = true;
  ready();
  message("Вычисление…");
  try {
    await fn();
    message("Готово.");
  } catch (e) {
    message(e.message, true);
    $("status").scrollIntoView({ block: "nearest" });
    loop = false;
  } finally {
    busy = false;
    ready();
  }
}
function table(headers, rows) {
  return `<div class="scroll" tabindex="0"><table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((x) => `<td>${x}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function setup(canvas) {
  const w = Math.max(1, canvas.getBoundingClientRect().width),
    h =
      Number(canvas.dataset.h) ||
      Number(canvas.getAttribute("data-css-height")) ||
      150,
    ratio = window.devicePixelRatio || 1;
  canvas.style.height = h + "px";
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  const c = canvas.getContext("2d");
  c.scale(ratio, ratio);
  return [c, w, h];
}
function editor() {
  const [c, w, h] = setup($("editor"));
  c.font = "11px system-ui";
  for (const v of [0, 1000, 2000, 3000]) {
    const y = h - 12 - (v * (h - 24)) / 3000;
    c.fillStyle = "#d9dfed";
    c.fillRect(0, y, w, 1);
    c.fillStyle = "#516079";
    c.fillText(v, 2, y - 1);
  }
  const bw = w / rates.length;
  rates.forEach((v, i) => {
    const ht = (v * (h - 24)) / 3000;
    c.fillStyle = i === cursor ? "#366050" : "#9bb6a0";
    c.fillRect(i * bw + 1, h - 12 - ht, Math.max(1, bw - 2), ht);
    c.fillStyle = "#355744";
    c.fillRect(i * bw + 1, h - 14 - ht, bw - 2, 2);
  });
  $("end").textContent = fmt(num("duration")) + " с";
  $("hover").textContent =
    `${fmt((cursor * num("duration")) / rates.length, 3)} с · ${rates[cursor]} зап/с`;
}
new ResizeObserver(() => {
  if ($("editor").clientWidth > 0) editor();
}).observe($("editor").parentElement);
function resetOutputs() {
  stop();
  compared = null;
  trained = null;
  runs = {};
  $("playback").hidden = true;
  $("riskout").replaceChildren();
  $("ranges").replaceChildren();
  if (sessions.length)
    message(
      "Нагрузка изменена. Сравните агента сразу или примените кривую для адаптации.",
    );
  duelContext();
  editor();
  sampleReward();
}
function preset() {
  const p = $("preset").value;
  rates = Array.from({ length: 24 }, (_, i) =>
    Math.round(
      p === "flat"
        ? 280
        : p === "fall"
          ? 1300 * Math.exp(-i / 6) + 100
          : p === "step"
            ? i < 12
              ? 160
              : 900
            : 140 + 1350 * Math.exp(-((i - 14) ** 2) / 6),
    ),
  );
  resetOutputs();
}
function drawAt(e) {
  if (busy || loop) return;
  const r = $("editor").getBoundingClientRect();
  cursor = Math.max(
    0,
    Math.min(
      rates.length - 1,
      Math.floor(((e.clientX - r.left) / r.width) * rates.length),
    ),
  );
  const value = Math.max(
    0,
    Math.min(
      3000,
      Math.round(
        (((r.height - 12 - (e.clientY - r.top)) / (r.height - 24)) * 3000) / 10,
      ) * 10,
    ),
  );
  if (dragIndex !== null && dragIndex !== cursor) {
    const old = rates[dragIndex];
    for (
      let j = Math.min(dragIndex, cursor) + 1;
      j < Math.max(dragIndex, cursor);
      j++
    )
      rates[j] = Math.round(
        old + ((value - old) * (j - dragIndex)) / (cursor - dragIndex),
      );
  }
  rates[cursor] = value;
  dragIndex = cursor;
  $("preset").value = "custom";
  resetOutputs();
}
$("editor").onpointerdown = (e) => {
  dragIndex = null;
  $("editor").setPointerCapture(e.pointerId);
  drawAt(e);
};
$("editor").onpointermove = (e) => {
  if (e.buttons === 1 && $("editor").hasPointerCapture(e.pointerId)) drawAt(e);
};
$("editor").onkeydown = (e) => {
  if (
    busy ||
    loop ||
    !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
  )
    return;
  e.preventDefault();
  if (e.key === "ArrowLeft" || e.key === "ArrowRight")
    cursor = Math.max(
      0,
      Math.min(23, cursor + (e.key === "ArrowLeft" ? -1 : 1)),
    );
  else {
    rates[cursor] = Math.max(
      0,
      Math.min(3000, rates[cursor] + (e.key === "ArrowUp" ? 50 : -50)),
    );
    $("preset").value = "custom";
    resetOutputs();
  }
  editor();
};
$("preset").onchange = preset;
$("policies").onchange = duelContext;
for (const k of ["duration", "seed", "deadline", "limit", "group"])
  $(k).onchange = resetOutputs;
$("risk").onclick = () =>
  job(async () => {
    const d = await api("risk");
    $("riskout").innerHTML =
      `<h2>Риск блокировки в начале интервала</h2><p>${d.group > 1 ? "Групповые приходы · частота в симуляции" : "Пуассоновские приходы · интеграл интенсивности по опасному окну"}. Чем темнее ячейка, тем выше риск.</p><table class="heat">${d.heat.map((row, i) => `<tr><th>${actions[i + 1]}</th>${row.map((v, j) => `<td title="${fmt((j * num("duration")) / rates.length, 3)} с · ${pct(v)}" style="background:rgb(${Math.round(237 - 160 * v)},${Math.round(242 - 156 * v)},${Math.round(255 - 110 * v)})"></td>`).join("")}</tr>`).join("")}</table>` +
      table(
        [
          "Батч",
          "По формуле",
          "Блокировка в симуляции",
          "С очередью",
          "Модель риска",
          "Brier модели",
        ],
        d.rows.map((r) => [
          r.batch,
          r.analytic === null ? "—" : pct(r.analytic),
          pct(r.blocked),
          pct(r.actual),
          pct(r.model),
          fmt(r.brier, 4),
        ]),
      ) +
      `<small>${d.trials} контрольных запусков на размер. Модель оценивает любую просрочку до разгрузки очереди. Чем меньше её Brier score, тем точнее прогноз.</small>`;
    $("riskout").scrollIntoView({ block: "start" });
  });
function stop() {
  cancelAnimationFrame(frame);
  frame = 0;
  $("play").textContent = "Воспроизвести";
}
function renderComparison() {
  const el = $("comparison-story");
  el.hidden = tab !== "compare" || !Object.keys(runs).length;
  if (el.hidden) return;
  const entries = Object.entries(runs);
  const counters = entries
    .map(
      ([key, r]) =>
        `<div class="gpu-policy-stat"><h3>${runName(key, r)}</h3><div><strong>${fmt(r.metrics.misses, 0)}</strong><span>просрочек из ${r.metrics.requests}</span></div><p>${speed(r.metrics.examples_per_hour)} млн фоновых примеров/ч</p></div>`,
    )
    .join("");
  el.innerHTML = `<h2>Что получилось</h2><div class="gpu-stats">${counters}</div>`;
  const requests = entries[0][1].requests;
  if (!requests.length) {
    el.insertAdjacentHTML(
      "beforeend",
      "<p>В этом эпизоде не пришёл ни один запрос. Увеличьте интенсивность потока или длительность.</p>",
    );
    return;
  }
  const admissible = entries.filter(([, r]) => r.metrics.passed);
  if (admissible.length) {
    const best = admissible.reduce((a, b) =>
      a[1].metrics.examples_per_hour >= b[1].metrics.examples_per_hour ? a : b,
    );
    const verdict =
      admissible.length === 1
        ? `Только ${runName(...best)} соблюдает лимит просрочек в этом потоке.`
        : `${runName(...best)} даёт максимальную измеренную скорость среди стратегий, уложившихся в лимит просрочек.`;
    el.insertAdjacentHTML("beforeend", `<p class="gpu-verdict">${verdict}</p>`);
  } else {
    el.insertAdjacentHTML(
      "beforeend",
      '<p class="gpu-verdict">У каждой из выбранных стратегий есть секунда с превышением лимита просрочек.</p>',
    );
  }
  // Prefer one request that actually crosses the deadline under only some policies.
  let index = requests.findIndex((r, i) =>
    entries.some(([, run]) => run.requests[i][3] !== r[3]),
  );
  const different = index >= 0;
  if (!different)
    index = requests.reduce(
      (best, r, i) =>
        r[2] - r[0] > requests[best][2] - requests[best][0] ? i : best,
      0,
    );
  const deadline = entries[0][1].deadline;
  const extent =
    Math.max(
      deadline,
      ...entries.map(([, r]) => r.requests[index][2] - r.requests[index][0]),
    ) * 1.08;
  const lanes = entries
    .map(([key, r]) => {
      const [arrival, start, end, late] = r.requests[index],
        wait = start - arrival,
        work = end - start;
      const atArrival = r.decisions.findLast((d) => d.t <= arrival);
      let cause = "Запрос обслужен сразу.";
      if (wait > 1e-8) {
        if (atArrival?.batch && atArrival.end > arrival) {
          cause = `При приходе GPU выполняла батч ${atArrival.batch}. До его конца оставалось ${fmt((atArrival.end - arrival) * 1000)} мс.`;
        } else cause = "В момент прихода предыдущая очередь ещё обслуживалась.";
      }
      return `<div class="gpu-request-row"><div><b>${runName(key, r)}</b><span>${late ? "Опоздал" : "Успел"} · ${fmt((end - arrival) * 1000)} мс</span></div><div class="gpu-response"><i class="wait-part" style="width:${(100 * wait) / extent}%"></i><i class="work-part" style="width:${(100 * work) / extent}%"></i><i class="deadline-mark" style="left:${(100 * deadline) / extent}%"></i></div><small>Ожидание ${fmt(wait * 1000)} мс + инференс ${fmt(work * 1000)} мс. ${cause}</small></div>`;
    })
    .join("");
  el.insertAdjacentHTML(
    "beforeend",
    `<div class="gpu-request"><div class="gpu-request-intro"><h3>Один запрос крупным планом</h3><p>Запрос №${index + 1} пришёл на ${fmt(requests[index][0] * 1000)} мс. ${different ? "Хотя запрос один и тот же, стратегии по-разному распорядились свободным временем до его прихода." : "Для разбора выбран запрос с наибольшей задержкой у первой стратегии."}</p><small>Пунктир — дедлайн ${fmt(deadline * 1000)} мс от прихода.</small></div><div>${lanes}</div></div><button id="locate-request">Показать момент прихода ↓</button>`,
  );
  $("locate-request").onclick = () => {
    stop();
    stamp = requests[index][0];
    render();
    $("playback")
      .querySelector(".gpu-timeline")
      .scrollIntoView({ block: "start" });
  };
}
function show(data) {
  stop();
  runs = data || {};
  $("playback").hidden = !Object.keys(runs).length;
  if ($("playback").hidden) return;
  length = Math.max(
    ...Object.values(runs).map((r) => r.decisions.at(-1)?.next || 0),
    0.001,
  );
  stamp = 0;
  renderComparison();
  $("axis-end").textContent = fmt(length * 1000) + " мс";
  $("inspect").innerHTML = Object.keys(runs)
    .map((k) => `<option value="${k}">${runName(k, runs[k])}</option>`)
    .join("");
  $("lanes").innerHTML = Object.entries(runs)
    .map(
      ([k, r]) =>
        `<div class="lane-title"><b>${runName(k, r)} <span class="active-action"></span></b><small>${r.metrics.count} решений · ${r.metrics.misses} просрочек · p99 ${fmt(r.metrics.p99_ms)} мс</small></div><button class="lane" data-k="${k}" aria-label="Выбрать решение ${names[k]}"><canvas data-h="50"></canvas><span class="playhead"></span></button>`,
    )
    .join("");
  for (const el of document.querySelectorAll(".lane"))
    el.onclick = (e) => {
      const box = el.getBoundingClientRect();
      $("inspect").value = el.dataset.k;
      stop();
      if (e.detail)
        stamp = Math.max(
          0,
          Math.min(length, ((e.clientX - box.left) / box.width) * length),
        );
      render();
    };
  render();
}
function decisionAt(r) {
  let lo = 0,
    hi = r.decisions.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (r.decisions[mid].t <= stamp) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, lo - 1);
}
function paintLane(el, r) {
  const [c, w, h] = setup(el.firstElementChild);
  const X = (t) => (t / length) * w;
  c.fillStyle = "#203330";
  c.fillRect(0, 0, w, h);
  for (const d of r.decisions) {
    c.fillStyle = d.batch ? "#9fc5aa" : "#50685e";
    const height = d.batch ? 2 + 2 * Math.log2(d.batch / 4) : 2;
    c.fillRect(X(d.t), 36 - height, Math.max(0.7, X(d.end - d.t)), height);
  }
  let q = 0;
  const queue = [];
  for (const [a, s, e, late] of r.requests) {
    c.fillStyle = late ? "#ffab89" : "#c2cdf3";
    c.fillRect(X(a), 3, 1, 4);
    c.fillRect(X(s), 13, Math.max(0.7, X(e - s)), 8);
    queue.push([a, 1], [s, -1]);
  }
  queue.sort((a, b) => a[0] - b[0]);
  c.beginPath();
  c.strokeStyle = "#ece4ac";
  for (const [t, n] of queue) {
    c.lineTo(X(t), 48 - Math.min(10, q));
    q += n;
    c.lineTo(X(t), 48 - Math.min(10, q));
  }
  c.stroke();
}
function explainDecision(d) {
  const idx = d.batch ? actions.indexOf(String(d.batch)) : 0;
  if (d.probabilities) {
    return `Для выбранного действия политика PPO дала вероятность ${pct(d.probabilities[idx])}. ${tab === "train" ? "В обучающем эпизоде действие случайно выбирается по этим вероятностям." : "При проверке политика берёт самое вероятное разрешённое действие."}`;
  }
  if (d.Q) {
    const best = Math.max(...d.Q.filter((q, i) => d.mask[i]));
    return `У выбранного действия оценка Q = ${fmt(d.Q[idx], 3)}. ${d.Q[idx] === best ? "Это максимальная оценка среди доступных действий." : "У другого доступного действия Q выше. В режиме разведки агент может попробовать оба."}`;
  }
  return "Фиксированная стратегия при пустой очереди запускает заданный размер батча, пока он помещается в остаток до обновления весов.";
}
function render() {
  if (!Object.keys(runs).length) return;
  $("time").value = (stamp / length) * 1000;
  paintRange($("time"));
  $("clock").textContent = fmt(stamp * 1000, 1) + " мс";
  for (const el of document.querySelectorAll(".lane")) {
    const r = runs[el.dataset.k];
    const width = el.clientWidth;
    if (el.dataset.width !== String(width)) {
      paintLane(el, r);
      el.dataset.width = String(width);
    }
    el.lastElementChild.style.left =
      Math.min(99.9, (stamp / length) * 100) + "%";
    const d = r.decisions[decisionAt(r)];
    el.previousElementSibling.querySelector(".active-action").textContent =
      !d || stamp >= d.next
        ? "· завершено"
        : stamp >= d.end
          ? "· инференс"
          : d.batch
            ? "· батч " + d.batch
            : "· ожидание";
  }
  const r = runs[$("inspect").value],
    d = r?.decisions[decisionAt(r)];
  if (!d) return;
  const i = decisionAt(r),
    waiting = r.requests.filter(([a, s]) => a <= stamp && stamp < s).length;
  $("detail").innerHTML =
    `<div class="grid"><div class="card"><strong>Решение ${i + 1} · ${fmt(d.t * 1000, 2)} мс</strong>${d.batch ? "Микробатч " + d.batch : "Ожидание"} · ${fmt((d.end - d.t) * 1000, 2)} мс<br>В очереди на курсоре: ${waiting}</div><div class="card"><strong>Последствия перехода</strong>Ответов ${d.served} · просрочек ${d.missed}<br>Награда ${fmt(d.reward)} · стоимость ${fmt(d.cost)} · сверх бюджета ${d.excess}</div></div>` +
    `<p class="gpu-decision-why">${explainDecision(d)}</p>` +
    (d.Q || d.probabilities
      ? table(
          ["Действие", ...actions],
          [
            ["Разрешено", ...d.mask.map((v) => (v ? "да" : "—"))],
            [
              d.Q ? "Q до решения" : "Вероятность",
              ...(d.Q || d.probabilities).map((v) =>
                d.Q ? fmt(v, 3) : pct(v),
              ),
            ],
            ...(d.Q_after
              ? [["Q после обновления", ...d.Q_after.map((v) => fmt(v, 3))]]
              : []),
          ],
        )
      : "") +
    (d.updates !== undefined
      ? `<p>Обновлений онлайн-сети: ${d.updates} → ${d.updates_after ?? d.updates}. ${d.target_sync ? "Синхронизирована целевая сеть." : ""}</p>`
      : "") +
    (d.V_cost !== undefined
      ? `<p>V награды ${fmt(d.V_reward, 3)} · V стоимости ${fmt(d.V_cost, 3)} · множитель ${fmt(d.multiplier, 4)}</p>`
      : "") +
    `<div class="agent-observation"><h3>Наблюдение агента · 17 признаков</h3>${[
      "Частота 10/50/150/1000 мс",
      "Загрузка 10/50/150/1000 мс",
      "Интервал, остаток батча, длина перехода, просрочки, уведомление",
      "Прогноз 3/5/10/20 мс",
    ]
      .map(
        (s, j) =>
          s +
          ": " +
          d.state
            .slice([0, 4, 8, 13][j], [4, 8, 13, 17][j])
            .map((v) => fmt(v, 3))
            .join(" / "),
      )
      .join("<br>")}</div>`;
  const ar = r.archive || [];
  if ($("archive").dataset.key !== $("inspect").value + ":" + ar.length) {
    $("archive").dataset.key = $("inspect").value + ":" + ar.length;
    $("archive").innerHTML = ar.length
      ? `<h3>История чекпойнта · исходная валидация</h3><canvas class="plot" data-h="126"></canvas>` +
        table(
          ["Решений", "Млн примеров/ч", "Эпизодов в лимите", "Худшая секунда"],
          ar.map((x) => [
            fmt(x.decisions),
            speed(x.validation_examples_per_hour),
            x.validation_passes,
            pct(x.max_miss),
          ]),
        )
      : "";
    if (ar.length)
      plot(document.querySelector("#archive canvas"), [
        ar.map((x) => [x.decisions, x.validation_examples_per_hour]),
      ]);
  }
}
$("inspect").onchange = render;
$("time").oninput = () => {
  stop();
  stamp = (num("time") / 1000) * length;
  render();
};
for (const [id, dir] of [
  ["prev", -1],
  ["succ", 1],
])
  $(id).onclick = () => {
    stop();
    const r = runs[$("inspect").value];
    stamp =
      r.decisions[
        Math.max(0, Math.min(r.decisions.length - 1, decisionAt(r) + dir))
      ].t;
    render();
  };
$("play").onclick = () => {
  if (frame) {
    stop();
    return;
  }
  if (stamp >= length) stamp = 0;
  let last = performance.now();
  $("play").textContent = "Пауза";
  function tick(now) {
    stamp = Math.min(length, stamp + ((now - last) * length) / 10000);
    last = now;
    render();
    if (stamp < length) frame = requestAnimationFrame(tick);
    else stop();
  }
  frame = requestAnimationFrame(tick);
};
function selectBody() {
  const list = policies();
  if (list.length < 2) throw Error("Выберите минимум две стратегии.");
  return { policies: list, fixed: num("fixed"), id: sessions[0] };
}
$("run").onclick = () =>
  job(async () => {
    const inputs = selectBody(),
      deadline = num("deadline") / 1000;
    compared = await api("compare", inputs);
    for (const [key, r] of Object.entries(compared)) {
      r.deadline = deadline;
      if (key === "fixed") r.label = "Батч " + inputs.fixed;
    }
    show(compared);
    $("comparison-story").scrollIntoView({ block: "start" });
  });
$("evaluate").onclick = () =>
  job(async () => {
    const result = await api("evaluate", selectBody());
    const range = (v, f) => v.map((x) => f(x)).join(" / ");
    $("ranges").innerHTML =
      `<h3>Разброс по восьми потокам</h3><p>Минимум / среднее / максимум. Для каждой стратегии использованы одинаковые seed.</p>` +
      table(
        [
          "Стратегия",
          "Просрочки, шт.",
          "p99, мс",
          "Млн примеров/ч",
          "В лимите",
          "Ожидания",
        ],
        Object.entries(result).map(([k, r]) => [
          names[k],
          range(r.misses, fmt),
          range(r.p99_ms, fmt),
          range(r.examples_per_hour, speed),
          pct(r.passed[1]),
          pct(r.waits[1]),
        ]),
      ) +
      table(
        ["Частоты решений", ...actions],
        Object.entries(result).map(([k, r]) => [
          names[k],
          ...r.actions.map((v) =>
            pct(v / r.actions.reduce((a, b) => a + b, 0)),
          ),
        ]),
      );
    $("ranges").scrollIntoView({ block: "start" });
  });
function plot(canvas, series, target, projection) {
  const [c, w, h] = setup(canvas),
    flat = series.flat(),
    maxX = Math.max(...flat.map((p) => p[0]), target || 1),
    maxY = Math.max(0.001, ...flat.map((p) => p[1]), projection?.high || 0);
  const x = (v) => 36 + (v / maxX) * (w - 56),
    y = (v) => h - 22 - (v / maxY) * (h - 40);
  c.font = "11px system-ui";
  c.fillStyle = "#52617a";
  c.fillText(fmt(maxY, 2), 0, 16);
  c.fillText("0", 10, h - 20);
  c.fillText(fmt(maxX) + " решений", Math.max(40, w - 114), h - 4);
  c.strokeStyle = "#dce1ea";
  c.strokeRect(35, 16, w - 55, h - 38);
  if (projection) {
    c.strokeStyle = "#87580a";
    c.lineWidth = 2;
    c.beginPath();
    const px = x(target);
    c.moveTo(px, y(projection.low));
    c.lineTo(px, y(projection.high));
    c.stroke();
    c.fillStyle = "#87580a";
    c.fillRect(px - 4, y(projection.value) - 2, 8, 4);
    c.lineWidth = 1;
  }
  series.forEach((s, i) => {
    c.strokeStyle = i ? "#af673c" : "#244bd3";
    c.fillStyle = c.strokeStyle;
    c.beginPath();
    s.forEach(([a, b], j) => (j ? c.lineTo(x(a), y(b)) : c.moveTo(x(a), y(b))));
    c.stroke();
    s.forEach(([a, b]) => c.fillRect(x(a) - 2, y(b) - 2, 4, 4));
  });
}
function learning() {
  if (!validation.length) return;
  const keys = [
    ["examples_per_hour", "Млн примеров/ч", 1e6],
    ["missed_fraction", "Просроченные запросы, %", 0.01],
    ["passed", "Эпизоды в лимите, %", 0.01],
    ["waits", "Решения ждать, %", 0.01],
  ];
  $("learning").innerHTML =
    `<h3>Независимая валидация · ${validation[0].at(-1).decisions} решений</h3><p>Три одинаковых потока на каждой точке. ${validation.length > 1 ? "Синий — первый штраф, оранжевый — второй." : ""}</p><div class="grid">${keys.map(([k, label]) => `<div class="card"><strong>${label}</strong><canvas class="plot" id="plot-${k}" data-h="126"></canvas></div>`).join("")}</div>`;
  keys.forEach(([k, , scale]) => {
    const point = predictions[0]?.points[k];
    plot(
      $("plot-" + k),
      validation.map((curve) => curve.map((r) => [r.decisions, r[k] / scale])),
      num("budget"),
      point
        ? {
            value: point.value / scale,
            low: point.low / scale,
            high: point.high / scale,
          }
        : null,
    );
  });
  if (!predictions.length) {
    $("pilot").innerHTML =
      "<p>Прогноз к бюджету появится после 96 решений.</p>";
    return;
  }
  const p = predictions[0],
    stats = p.benchmark;
  const cv = validation[0].find((x) => x.decisions === p.target);
  const rate = p.points.examples_per_hour;
  $("pilot").innerHTML =
    `<h3>${p.prefix ? "Прогноз из первых 96 решений" : "Прогноз до первого обновления"} → ${p.target}</h3><div class="forecast-key"><strong>${speed(rate.value)} <small>млн примеров/ч</small></strong><p>Ожидаемая скорость фонового обучения к бюджету ${p.target} решений. Диапазон модели: ${speed(rate.low)}–${speed(rate.high)} млн/ч. ${cv ? "Фактическая скорость: " + speed(cv.examples_per_hour) + " млн/ч." : "После обучения здесь появится фактическая скорость."}</p></div>`;
  let diagnostics =
    table(
      [
        "Метрика",
        "Метод",
        "Прогноз",
        "Диапазон",
        "Факт к бюджету",
        "MAE последней точки",
        "MAE истории",
        "Покрытие",
      ],
      [
        ["examples_per_hour", "Млн примеров/ч", speed],
        ["passed", "В лимите", pct],
        ["waits", "Ожидание", pct],
      ].map(([k, l, f]) => {
        const e = p.points[k],
          s = stats.metrics[k];
        return [
          l,
          e.method === "history" ? "История" : "Последняя точка",
          f(e.value),
          f(e.low) + " – " + f(e.high),
          cv ? f(cv[k]) : "—",
          f(s.last_mae),
          f(s.history_mae),
          pct(s.coverage),
        ];
      }),
    ) +
    `<p>Проверка на ${stats.heldout} целиком отложенных конфигурациях. Золотая отметка на графиках — прогноз и диапазон. Сбор: ${stats.full_runs} полных обучений, ${fmt(stats.collection_decisions)} решений, ${fmt(stats.collection_seconds, 1)} с. При отсеве ниже 4 млн/ч можно было пропустить ${stats.skipped} окончаний, ошибочных отсевов ${stats.false_skips}, экономия ${stats.saved_decisions} решений.</p><small>Диапазоны оценены на калибровочных конфигурациях короткого протокола Tesla T4. В корпусе — старты с нуля, окна 0,3 с, одиночные приходы, D = 12 мс, q = 1%. Для других условий, чекпойнтов и адаптации покрытие неизвестно.</small>`;
  if (prior && p.prefix) {
    diagnostics +=
      "<h3>Прогноз до первого обновления</h3>" +
      table(
        ["Метрика", "До обучения", "После пилота", "Факт"],
        [
          ["examples_per_hour", "Млн примеров/ч", speed],
          ["passed", "В лимите", pct],
          ["waits", "Ожидания", pct],
        ].map(([k, l, f]) => [
          l,
          f(prior.points[k].value),
          f(p.points[k].value),
          cv ? f(cv[k]) : "—",
        ]),
      );
  }
  $("pilot").insertAdjacentHTML(
    "beforeend",
    sheet("forecast-method", "Проверить точность прогноза", diagnostics, {
      symbol: "series",
      wide: true,
    }),
  );
}
async function refreshPrediction() {
  predictions = [
    await api("pilot", { id: sessions[0], target: num("budget") }),
  ];
  prior =
    predictions[0].prefix === 0
      ? predictions[0]
      : await api("pilot", {
          id: sessions[0],
          target: num("budget"),
          prefix: 0,
        });
}
async function start(pair) {
  const cfg = config(),
    configs = pair ? [cfg, { ...cfg, eta: num("altEta") }] : [cfg];
  if (pair && cfg.eta === num("altEta")) throw Error("Выберите разные штрафы.");
  const created = [],
    histories = [];
  try {
    for (const c of configs) {
      const r = await api("start", { config: c });
      created.push(r.id);
      histories.push(r.history);
    }
  } catch (error) {
    for (const id of created) await api("close", { id });
    throw error;
  }
  for (const id of sessions) await api("close", { id });
  sessions = created;
  validation = histories;
  predictions = [];
  trained = null;
  show(null);
  $("gpu-train").dataset.live = "true";
  $("start").textContent = "Начать заново";
  stageConfig = JSON.stringify(config());
  await refreshPrediction();
  learning();
}
async function advance() {
  if (stageConfig !== JSON.stringify(config()))
    throw Error("Для новых параметров награды начните новое обучение.");
  const target = num("budget");
  if (validation[0].at(-1).decisions >= target) {
    loop = false;
    return;
  }
  const data = {};
  for (const [i, id] of sessions.entries()) {
    const r = await api("step", { id });
    validation[i] = r.history;
    data[i ? "pair" : "current"] = r.run;
  }
  trained = data;
  show(data);
  if (
    validation[0].at(-1).decisions >= 96 &&
    (!predictions.length ||
      predictions[0].prefix !== 96 ||
      predictions[0].target !== target)
  )
    predictions = [await api("pilot", { id: sessions[0], target })];
  learning();
  if (validation[0].at(-1).decisions >= target) loop = false;
}
$("start").onclick = () => job(() => start(false));
$("pair").onclick = () => job(() => start(true), true);
$("next").onclick = () => job(advance);
$("auto").onclick = async () => {
  loop = true;
  ready();
  while (loop) {
    await job(advance);
    await new Promise((r) => setTimeout(r, 30));
  }
  ready();
};
$("pause").onclick = () => {
  loop = false;
  ready();
};
$("adapt").onclick = () =>
  job(async () => {
    validation = [];
    predictions = [];
    for (const id of sessions) {
      const r = await api("adapt", { id });
      validation.push(r.history);
    }
    trained = null;
    show(null);
    await refreshPrediction();
    learning();
  });
// This is one closed one-second window. Sum the undiscounted step signals
// according to Environment.step and _close_seconds, with a fixed 64 examples.
function sampleReward() {
  const { family, alpha, beta, eta, multiplier } = config();
  const allowed = num("limit");
  if (
    numericFields.some(
      (field) =>
        field.id !== "altEta" &&
        !field.closest("label").hidden &&
        inputIssue(field),
    )
  ) {
    $("flow-note").textContent =
      "Проверьте параметры потока и награды перед запуском.";
    $("reward-sample").textContent =
      "Пример появится, когда поля будут заполнены.";
    return;
  }
  $("flow-note").textContent =
    `${$("preset").selectedOptions[0].textContent} · ${fmt(num("duration"))} с · дедлайн ${fmt(num("deadline"))} мс · лимит ${fmt(allowed)}%`;
  const late = 2,
    excess = Math.max(0, late - Math.floor(allowed));
  const cost = late - allowed + beta * excess;
  const ppo = family === "ppo";
  const terms = [
    ["Награда", alpha],
    ["Цена опозданий", cost],
    ppo
      ? ["Множитель в начале", multiplier]
      : ["После штрафа", alpha - eta * cost],
  ];
  $("reward-sample").innerHTML =
    `<dl>${terms.map(([label, value]) => `<div><dt>${label}</dt><dd>${fmt(value, 4)}</dd></div>`).join("")}</dl>
    <p>Сверх лимита — ${excess} из 100. ${ppo ? "PPO учится прогнозировать награду и цену отдельно. При росте средней цены растёт вес штрафа." : `Из награды вычитаем цену с учётом η. Получается ${fmt(alpha, 4)} − ${fmt(eta, 4)} × (${fmt(cost, 4)}) = ${fmt(alpha - eta * cost, 4)}.`}</p>`;
}
$("gpu-reward-info").innerHTML = sheet(
  "reward-equation",
  "Откуда эти числа",
  `
  <p>За каждые 64 учебных примера агент получает α единиц награды. Если за ход завершено ΔB примеров, то r = α × ΔB / 64.</p>
  <p>Цена за ход равна числу опозданий минус допустимая доля q от числа ответов. В конце каждой секунды добавляем β за каждое опоздание сверх целого числа разрешённых. Если лимит 1%, то q = 0,01.</p>
  <p class="formula">c = ΔL − q × ΔN + β × Σ max(0, Lw − ⌊qNw⌋)</p>
  <p>Здесь ΔL и ΔN — опоздания и ответы за ход. Lw и Nw считаем за каждое закрывшееся окно. Когда опозданий меньше разрешённого, цена может быть отрицательной.</p>
  <p>Для Q-learning и Double DQN сигнал равен r − η × c. В этой версии PPO есть две оценки преимущества, по награде и по цене. Из первой вычитаем вторую с множителем λ. После обновления λ меняется на шаг множителя, умноженный на среднюю цену. Ниже нуля он не опускается.</p>
  <p>В примере суммируем награды и цены без дисконтирования за одну секунду. Фактический результат зависит от траектории агента.</p>`,
  { symbol: "science", title: "Как считается сигнал обучения" },
);
$("jump-to-flow").innerHTML = icon("adjust") + "Изменить поток";
$("jump-to-flow").onclick = () => {
  const section = $("traffic-options");
  section.scrollIntoView({ block: "start" });
  section.querySelector("h2").focus({ preventScroll: true });
};
$("back-to-training").onclick = () => {
  $("gpu-train").scrollIntoView({ block: "start" });
  $("family").focus({ preventScroll: true });
};
$("training-options").addEventListener("input", sampleReward);
$("limit").addEventListener("input", sampleReward);
$("family").onchange = () => {
  $("eta").value = $("family").value === "q" ? 16 : 4;
  $("altEta").value = $("family").value === "q" ? 4 : 16;
  ready();
  sampleReward();
};
$("source").onchange = () => {
  if ($("source").value === "checkpoint") $("width").value = "64";
  ready();
};
$("budget").onchange = () =>
  job(async () => {
    if (!validation.length) return;
    await refreshPrediction();
    learning();
  });
const gpuRoutes = {
  lab: "episode",
  duel: "game",
  compare: "compare",
  train: "train",
};
const modeIntro = {
  episode: [
    "Эпизод на GPU",
    "Вы управляете одной непрерывной очередью. Следующий ход начинается после вашего решения и обслуживания накопившихся запросов.",
  ],
  game: [
    "Пульт GPU",
    "В очереди пока пусто. На каждом ходу вы решаете, сколько фоновой работы успеет сделать видеокарта до прихода запросов.",
  ],
  compare: [
    "Одна GPU, две задачи",
    "Сравните политики на одном полном потоке запросов. Затем разберите момент, в который одна успела к дедлайну, а другая опоздала.",
  ],
  train: [
    "Обучение планировщика",
    "Начните с нуля или из чекпойнта. Проверьте, как меняются стратегия и её результат после первых обновлений.",
  ],
};
const experiments = new Map();
let displayedHash;
const siteRoot = new URL("./", import.meta.url);
const published = document.documentElement.dataset.engine === "wasm";
if (published) document.querySelector("base").href = siteRoot.href;

function activeHash() {
  if (location.hash) return location.hash;
  const path = location.pathname.slice(siteRoot.pathname.length);
  const entry = /^missions\/(\w+)\/?$/.exec(path)?.[1];
  const query = new URLSearchParams(location.search);
  return entry && Object.hasOwn(missions, entry)
    ? "#" + entry + (query.has("v") ? "?" + query : "")
    : "#home";
}
function pageAddress(hash) {
  const url = new URL(siteRoot);
  const parsed = readLocation(hash);
  if (published && Object.hasOwn(missions, parsed.route) && !parsed.error) {
    url.pathname += "missions/" + parsed.route + "/";
    url.search = hash.split("?")[1] ?? "";
  } else url.hash = hash === "#home" ? "" : hash;
  return url;
}
document.addEventListener("click", (event) => {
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
  if (!target?.startsWith("#")) return;
  event.preventDefault();
  const url = pageAddress(target);
  if (location.href !== url.href) history.pushState(null, "", url);
  navigate();
});
function prepareMission(route, host, protocol, options, openFresh, mount) {
  let active = experiments.get(route);
  if (
    active &&
    (!openFresh ||
      (!options &&
        !active.challenge &&
        !trialFor(route, active.node.rlSnapshot?.())))
  )
    return;
  // A new host also releases event handlers belonging to the previous replay.
  active?.receipt.remove();
  const node = host.cloneNode(false);
  host.replaceWith(node);
  const opponent = options?.against
    ? {
        seed: options.seed,
        scenario: options.scenario,
        actions: options.against,
      }
    : null;
  const resume =
    new URLSearchParams(activeHash().split("?")[1]).get("resume") === "1";
  const controller = predictionBox(
    protocol,
    route,
    () => node.rlSnapshot?.(),
    resume ? matchingDraft(route, options) : null,
    opponent,
    (saved) => rememberPosition(resumeLink(route, saved)),
  );
  const forecast =
    route === "lab"
      ? $("gpu-forecast-slot")
      : protocol.closest(".sandbox").querySelector("[data-forecast-slot]");
  forecast.replaceChildren(protocol.querySelector("[data-open-sheet]"));
  const match = opponent
    ? challengeNotice(protocol, route, opponent, request)
    : null;
  const receipt = protocol.querySelector(".mission-receipt");
  node.before(receipt);
  const task = document.createElement("div");
  task.className = "trial-brief";
  protocol.prepend(task);
  function displayTrial(state, run = null) {
    const trial = trialFor(route, state);
    task.hidden = !trial;
    if (!trial) return;
    const label = run
      ? passedTrial(run)
        ? "Цель достигнута"
        : "Цель не достигнута"
      : trial.title;
    task.innerHTML = `<div><b>${label}</b> · ${trial.goal}</div><a href="#experiments?track=hard">Все испытания</a>`;
    if (run && task.getClientRects().length)
      task.scrollIntoView({ block: "nearest" });
  }
  displayTrial(options);
  active = { node, receipt, challenge: !!match };
  experiments.set(route, active);
  function rememberPosition(fragment) {
    if (!node.isConnected || readLocation(activeHash()).route !== route) return;
    history.replaceState(null, "", pageAddress(fragment));
    displayedHash = activeHash();
    lastNavigation = location.href;
  }
  node.addEventListener("rl:progress", (event) => {
    if (!node.isConnected) return;
    receipt.replaceChildren();
    const state = node.rlSnapshot();
    displayTrial(state);
    const draft = controller.progress(event.detail?.previewOnly);
    const challenge =
      opponent?.seed === state.seed && opponent.scenario === state.scenario;
    rememberPosition(
      draft
        ? resumeLink(route, draft)
        : challenge
          ? challengeLink(route, opponent, state.actions)
          : linkTo(route, state),
    );
    match?.update(state);
  });
  node.addEventListener("rl:result", (event) => {
    if (!node.isConnected) return;
    const run = controller.result(event.detail);
    rememberPosition(linkTo(route, run));
    showReceipt(receipt, run);
    displayTrial(run, run);
    if (match) void match.finish(run);
  });
  mount(node, options ?? {});
  if (
    route !== "lab" &&
    options?.actions.length &&
    node.rlSnapshot().actions.length !== options.actions.length
  ) {
    receipt.textContent =
      "Часть ходов из ссылки недоступна. Восстановлен допустимый префикс, игру можно продолжить отсюда.";
  }
}

function showCatalog() {
  const runs = readStored();
  const finished = new Set(runs.map((r) => r.route));
  const entries = catalogEntries();
  const pending = entries.filter(({ draft }) => draft).length;
  const mode = new URLSearchParams(location.hash.split("?")[1]).get("track");
  const hard = mode === "hard",
    intro = mode === "intro";
  const track = hard ? "hard" : intro ? "intro" : "main";
  for (const a of document.querySelectorAll(".catalog-tracks a"))
    a.setAttribute(
      "aria-current",
      a.dataset.track === track ? "page" : "false",
    );
  $("challenge-mode").parentElement.hidden = hard || intro;
  const contest = !hard && !intro && $("challenge-mode").checked;
  const passed = new Set(runs.filter(passedTrial).map((r) => r.route));
  $("mission-progress").textContent = intro
    ? "Начните с короткой задачи. После хода вы увидите, что выбрал бы агент и почему."
    : hard
      ? `Выполнено целей — ${passed.size} из ${entries.length}. Во всех попытках условия одинаковые. Новый ход заменяет черновик выбранной миссии.`
      : contest
        ? "Начните с чистого листа на тех же условиях, что и автор готовой партии. На финише вы увидите счёт и первое расхождение ходов. Новая попытка заменит черновик этой миссии."
        : pending || finished.size
          ? `Завершено миссий — ${finished.size} из ${entries.length}. ${pending ? "В процессе — " + pending + ". Продолжите с сохранённого хода." : "Результаты и развилки доступны в журнале."}`
          : "Начните с радиорубки или выберите другую задачу. После первого хода вы сможете продолжить с этого места в том же браузере.";
  for (const { item, route, draft } of entries) {
    item.dataset.route = route;
    delete item.dataset.openMission;
    const path = paths[route];
    const resume = hard ? trialFor(route, draft) && draft : draft;
    const href = intro
      ? "#" + path.basic
      : contest
        ? challengeLink(route, references[route].b)
        : resume
          ? resumeLink(route, resume)
          : hard
            ? linkTo(route, path)
            : "#" + route;
    item.setAttribute("href", href);
    const column = item.querySelector("div");
    const title = column.querySelector("h2");
    const summary = item.querySelector("p");
    const method = item.querySelector(".catalog-method");
    for (const element of [title, summary, method])
      element.dataset.original ??= element.textContent.trim();
    title.textContent = intro
      ? path.lesson
      : hard
        ? path.title
        : title.dataset.original;
    summary.textContent = intro
      ? path.intro
      : hard
        ? path.rule
        : summary.dataset.original;
    method.textContent = hard
      ? path.goal
      : intro
        ? "Затем — " + title.dataset.original
        : method.dataset.original;
    column.querySelector(".mission-state")?.remove();
    const completed = runs.find((r) => r.route === route);
    if (intro || (!hard && !contest && !draft && !completed)) continue;
    const note = document.createElement("span");
    note.className = "mission-state";
    note.textContent =
      hard && passed.has(route)
        ? "Цель достигнута"
        : contest
          ? "Принять вызов"
          : resume
            ? `Продолжить · ход ${resume.actions.length + 1}`
            : hard
              ? "Начать испытание"
              : "Пройдено · " +
                fmt(completed.metrics[0].value) +
                " " +
                completed.metrics[0].unit;
    column.append(note);
  }
}
$("challenge-mode").onchange = showCatalog;

function showGpuMode(next, options, openFresh) {
  const changed = tab !== next;
  tab = next;
  document.body.dataset.tab = tab;
  for (const btn of document.querySelectorAll("#lab [data-tab]"))
    btn.setAttribute("aria-pressed", String(btn.dataset.tab === tab));
  $("gpu-compare").hidden = tab !== "compare";
  $("gpu-train").hidden = tab !== "train";
  $("gpu-game").hidden = tab !== "game";
  $("episode-game").hidden = tab !== "episode";
  $("traffic-options").hidden = tab === "game" || tab === "episode";
  $("status").hidden = tab === "game" || tab === "episode";
  [$("gpu-heading").textContent, $("gpu-intro").textContent] = modeIntro[tab];
  if (changed)
    show(tab === "compare" ? compared : tab === "train" ? trained : null);
  $("gpu-protocol").hidden = $("gpu-forecast-slot").hidden = tab !== "episode";
  if (tab === "episode")
    prepareMission(
      "lab",
      $("episode-game"),
      $("gpu-protocol"),
      options,
      openFresh,
      initEpisodeGame,
    );
  if (tab === "game") initGpuGame($("gpu-game"));
  if (tab === "train") {
    sampleReward();
    learning();
  }
  if (tab === "compare") editor();
}
for (const btn of document.querySelectorAll("#lab [data-tab]")) {
  btn.onclick = () => {
    location.hash = Object.keys(gpuRoutes).find(
      (route) => gpuRoutes[route] === btn.dataset.tab,
    );
  };
}
window.addEventListener("resize", () => {
  editor();
  render();
  if (tab === "train") learning();
});
preset();
ready();
function screen() {
  const parsed = readLocation(activeHash()),
    route = parsed.route;
  const fresh = displayedHash !== activeHash();
  displayedHash = activeHash();
  const lab = Object.hasOwn(gpuRoutes, route),
    lessons = route === "course";
  const basic = route.endsWith("-basics"),
    id = basic ? route.slice(0, -7) : route;
  const world = ["bandit", "grid", "drift", "horizon"].includes(id);
  $("journal").hidden = route !== "journal";
  $("method").hidden = route !== "method";
  const first = route === "home" || route === "start";
  const guided = first || (basic && (id === "bandit" || id === "horizon"));
  document.body.classList.toggle("learning-first", guided);
  $("welcome").hidden = !first;
  $("next-missions").hidden = !first;
  if (first) openFirstLesson();
  $("hub").hidden =
    first ||
    lab ||
    lessons ||
    world ||
    !$("journal").hidden ||
    !$("method").hidden;
  $("school").hidden = !lessons;
  $("lab").hidden = !lab || !!parsed.error;
  $("link-error")?.remove();
  if (parsed.error) {
    const warning = document.createElement("main");
    warning.className = "field-page";
    warning.id = "link-error";
    warning.textContent = parsed.error + " ";
    const restart = document.createElement("a");
    restart.href = "#" + route;
    restart.textContent = "Открыть начало миссии";
    warning.append(restart);
    $("hub").after(warning);
  }
  for (const name of ["bandit", "grid", "drift", "horizon"]) {
    const section = $(name + "-page");
    section.hidden = id !== name || !!parsed.error;
    if (section.hidden) continue;
    if (!section.dataset.built) {
      section.dataset.built = "true";
      section.innerHTML = `<div class="lesson-waypoint" hidden></div><div class="mission-switch"><span data-forecast-slot></span><div><a href="#${name}" data-advanced>Исследование</a><a href="#${name}-basics" data-basic-link>Учебный пример</a></div></div>
        <div data-protocol></div><div id="mission-${name}"></div><div class="foundation" data-foundation></div>`;
    }
    const rail = section.querySelector(".lesson-waypoint");
    rail.hidden = !guided;
    section.querySelector(".mission-switch").hidden = guided;
    if (guided) {
      rail.textContent =
        name === "bandit"
          ? "После первого опыта · Проверяем способы выбора"
          : "Следующий опыт · Учитываем будущую награду";
    }
    const mission = $("mission-" + name),
      base = section.querySelector("[data-foundation]"),
      protocol = section.querySelector("[data-protocol]");
    mission.hidden = protocol.hidden = basic;
    section.querySelector("[data-forecast-slot]").hidden = basic;
    base.hidden = !basic;
    section
      .querySelector("[data-advanced]")
      .setAttribute("aria-current", basic ? "false" : "page");
    section
      .querySelector("[data-basic-link]")
      .setAttribute("aria-current", basic ? "page" : "false");
    const entry = experiments.get(name);
    if (entry) entry.receipt.hidden = basic;
    if (basic) {
      if (!base.childElementCount) {
        if (name === "drift" || name === "horizon") initWorld(base, name);
        else environmentPage(base, name);
      }
    } else {
      const mount =
        name === "grid" || name === "horizon"
          ? mountNavMission
          : mountUncertaintyMission;
      prepareMission(
        name,
        mission,
        protocol,
        parsed.options,
        fresh,
        (el, opts) => mount(el, name, opts),
      );
    }
  }
  if (route === "journal")
    renderJournal(
      $("journal"),
      new URLSearchParams(location.hash.split("?")[1]).get("entry"),
    );
  const atHome = !$("hub").hidden;
  if (atHome) showCatalog();
  $("copy-mode").textContent = Object.hasOwn(missions, route)
    ? "Скопировать развилку"
    : "Скопировать ссылку";
  const basicNames = {
    bandit: "Три автомата",
    horizon: "Рейс к маяку",
    grid: "Тропа у обрыва",
    drift: "Смена ветра",
  };
  const pageName =
    (basic ? basicNames[id] : missions[id]?.title) ??
    {
      home: "Первый опыт",
      start: "Первый опыт",
      course: "Практикум GPU",
      duel: "Один ход",
      compare: "Сравнение стратегий",
      train: "Обучение агента",
      journal: "Журнал опытов",
      method: "Метод эксперимента",
    }[route];
  document.title = pageName
    ? (basic ? "Учебный пример · " : "") + pageName + " · RL Лаборатория"
    : "RL Лаборатория — атлас решений";
  $("home-link").setAttribute("aria-current", atHome ? "page" : "false");
  $("method-link").setAttribute(
    "aria-current",
    route === "method" ? "page" : "false",
  );
  $("journal-link").setAttribute(
    "aria-current",
    route === "journal" ? "page" : "false",
  );
  if (lab && !parsed.error)
    showGpuMode(gpuRoutes[route], parsed.options, fresh);
  else stop();
}
course(async (family, value) => {
  const route =
    family === "fixed" || family === "evaluate" ? "compare" : "train";
  location.hash = route;
  screen();
  if (family === "fixed" || family === "evaluate") {
    $("preset").value = "peak";
    preset();
    if (family === "fixed") {
      await $("risk").onclick();
      $("riskout").scrollIntoView({ block: "center" });
    } else {
      await $("evaluate").onclick();
      $("ranges").scrollIntoView({ block: "center" });
    }
    return;
  }
  $("family").value = family;
  $("family").dispatchEvent(new Event("change"));
  $("source").value = "new";
  $("source").dispatchEvent(new Event("change"));
  if (family === "q") {
    $("eta").value = value;
    $("altEta").value = value === 0 ? 4 : 0;
    sampleReward();
  }
  await job(async () => {
    await start(family === "q");
    await advance();
    if (family === "q") {
      $("learning").scrollIntoView({ block: "start" });
      return;
    }
    const firstUpdate = runs.current?.decisions.find(
      (d) => d.updates_after > d.updates,
    );
    if (firstUpdate) stamp = firstUpdate.t;
    render();
    $("gpu-inspector").scrollIntoView({ block: "start" });
  });
});
let lastNavigation = "";
function navigate() {
  const target = activeHash();
  // Preserve old hash links while keeping the address bar shareable on standalone pages.
  if (published && location.hash) {
    const canonical = pageAddress(target);
    if (canonical.href !== location.href)
      history.replaceState(null, "", canonical);
  }
  if (lastNavigation === location.href) return;
  lastNavigation = location.href;
  screen();
  const destination =
    target === "#experiments"
      ? $("experiments")
      : document.querySelector(
          "#link-error,#welcome:not([hidden]),#journal:not([hidden]),#method:not([hidden]),#hub:not([hidden]),#school:not([hidden]),#lab:not([hidden]),.sandbox:not([hidden])",
        );
  const heading =
    destination?.querySelector("h1") ?? destination?.querySelector("h2");
  if (heading && !document.activeElement?.matches("[data-tab]")) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
  window.scrollTo(0, 0);
}
window.addEventListener("popstate", navigate);
window.addEventListener("hashchange", navigate);
navigate();
window.addEventListener("pagehide", (e) => {
  if (!e.persisted) for (const id of sessions) closeSession(id);
});

document.addEventListener("click", (event) => {
  const invite = event.target.closest("[data-invite]");
  if (!invite) return;
  void copyAddress(
    invite.dataset.invite,
    invite.nextElementSibling,
    "Ссылка на вызов скопирована",
  );
});

$("copy-mode").addEventListener("click", () => {
  const { route } = readLocation(activeHash());
  const state = experiments.get(route)?.node.rlSnapshot?.();
  const fragment = state
    ? linkTo(route, state)
    : route === "journal" && !location.hash.includes("sample=")
      ? "#journal"
      : activeHash();
  void copyAddress(
    fragment,
    $("share-note"),
    state
      ? "Ссылка на это состояние скопирована"
      : "Ссылка на этот раздел скопирована",
  );
});

async function copyAddress(fragment, note, message) {
  const url = pageAddress(fragment);
  clearTimeout(note.timer);
  try {
    await navigator.clipboard.writeText(url.href);
    note.textContent = message;
  } catch {
    const input = document.createElement("input");
    input.readOnly = true;
    input.setAttribute("aria-label", "Ссылка на этот режим");
    input.value = url.href;
    note.replaceChildren(input);
    input.select();
    input.focus();
    return;
  }
  note.timer = setTimeout(() => note.replaceChildren(), 3200);
}

window.addEventListener("storage", (e) => {
  if (
    e.key &&
    !e.key.startsWith("rl-notebook.1.") &&
    !e.key.startsWith(draftPrefix)
  )
    return;
  if (!$("hub").hidden) showCatalog();
  if (!$("welcome").hidden) openFirstLesson();
  if (!$("journal").hidden) screen();
});
