import { environmentPage } from "./environment-page.js";
import { course } from "./lesson.js";
import { request, closeSession } from "./transport.js";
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
  tab = "compare";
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
    ].map((k) => [k, ["family", "source"].includes(k) ? $(k).value : num(k)]),
  );
}
function policies() {
  return [...document.querySelectorAll("#policies input:checked")].map(
    (x) => x.value,
  );
}
function message(text, error = false) {
  $("status").textContent = text;
  $("compute").hidden = !busy || error || text === "Готово.";
  $("compute").textContent = text;
  $("status").className = error ? "error" : "";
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
    ".controls input,.controls select,#preset,#fixed,#altEta,#policies input,nav button",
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
}
async function job(fn) {
  if (busy) return;
  busy = true;
  ready();
  message("Вычисление…");
  try {
    await fn();
    message("Готово.");
  } catch (e) {
    message(e.message, true);
    loop = false;
  } finally {
    busy = false;
    ready();
  }
}
function table(headers, rows) {
  return `<div class="scroll"><table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((x) => `<td>${x}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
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
    c.fillStyle = i === cursor ? "#5573d4" : "#a0afeb";
    c.fillRect(i * bw + 1, h - 12 - ht, Math.max(1, bw - 2), ht);
    c.fillStyle = "#244bd3";
    c.fillRect(i * bw + 1, h - 14 - ht, bw - 2, 2);
  });
  $("end").textContent = fmt(num("duration")) + " с";
  $("hover").textContent =
    `${fmt((cursor * num("duration")) / rates.length, 3)} с · ${rates[cursor]} зап/с`;
}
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
  editor();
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
for (const k of ["duration", "seed", "deadline", "limit", "group"])
  $(k).onchange = resetOutputs;
$("risk").onclick = () =>
  job(async () => {
    const d = await api("risk");
    $("riskout").innerHTML =
      `<h3>Риск блокировки в начале интервала</h3><p>${d.group > 1 ? "Групповые приходы · частота в симуляции" : "Пуассоновские приходы · интеграл интенсивности по опасному окну"}. Чем темнее ячейка, тем выше риск.</p><table class="heat">${d.heat.map((row, i) => `<tr><th>${actions[i + 1]}</th>${row.map((v, j) => `<td title="${fmt((j * num("duration")) / rates.length, 3)} с · ${pct(v)}" style="background:rgb(${Math.round(237 - 160 * v)},${Math.round(242 - 156 * v)},${Math.round(255 - 110 * v)})"></td>`).join("")}</tr>`).join("")}</table>` +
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
  });
function stop() {
  cancelAnimationFrame(frame);
  frame = 0;
  $("play").textContent = "Воспроизвести";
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
  $("inspect").innerHTML = Object.keys(runs)
    .map((k) => `<option value="${k}">${names[k]}</option>`)
    .join("");
  $("lanes").innerHTML = Object.entries(runs)
    .map(
      ([k, r]) =>
        `<div class="lane-title"><b>${names[k]} <span class="active-action"></span></b><small>${r.metrics.count} решений · ${r.metrics.misses} просрочек · p99 ${fmt(r.metrics.p99_ms)} мс</small></div><button class="lane" data-k="${k}" aria-label="Выбрать решение ${names[k]}"><canvas data-h="50"></canvas><span class="playhead"></span></button>`,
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
  c.fillStyle = "#101a2d";
  c.fillRect(0, 0, w, h);
  for (const d of r.decisions) {
    c.fillStyle = d.batch ? "#65dec4" : "#455671";
    const height = d.batch ? 2 + 2 * Math.log2(d.batch / 4) : 2;
    c.fillRect(X(d.t), 36 - height, Math.max(0.7, X(d.end - d.t)), height);
  }
  let q = 0;
  const queue = [];
  for (const [a, s, e, late] of r.requests) {
    c.fillStyle = late ? "#ffae83" : "#8da7ff";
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
function render() {
  if (!Object.keys(runs).length) return;
  $("time").value = (stamp / length) * 1000;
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
    `<details><summary>Наблюдение агента · 17 признаков</summary>${[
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
      .join("<br>")}</details>`;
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
    compared = await api("compare", selectBody());
    show(compared);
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
  $("pilot").innerHTML =
    `<h3>${p.prefix ? "Прогноз из первых 96 решений" : "Прогноз до первого обновления"} → ${p.target}</h3>` +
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
    $("pilot").insertAdjacentHTML(
      "beforeend",
      "<details><summary>Прогноз, зафиксированный до первого обновления</summary>" +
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
        ) +
        "</details>",
    );
  }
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
$("pair").onclick = () => job(() => start(true));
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
$("family").onchange = () => {
  $("eta").value = $("family").value === "q" ? 16 : 4;
  $("altEta").value = $("family").value === "q" ? 4 : 16;
  ready();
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
for (const b of document.querySelectorAll("nav button"))
  b.onclick = () => {
    tab = b.dataset.tab;
    document.body.dataset.tab = tab;
    for (const btn of document.querySelectorAll("nav button"))
      btn.setAttribute("aria-pressed", String(btn === b));
    $("compare").hidden = tab !== "compare";
    $("train").hidden = tab !== "train";
    show(tab === "compare" ? compared : trained);
    if (tab === "train") learning();
  };
window.addEventListener("resize", () => {
  editor();
  render();
  if (tab === "train") learning();
});
preset();
ready();
function screen() {
  const route = location.hash.slice(1);
  const lab = route === "lab",
    lessons = route === "course",
    gpu = lab || lessons;
  $("hub").hidden = gpu || route === "grid" || route === "bandit";
  $("school").hidden = !lessons;
  $("lab").hidden = !lab;
  for (const name of ["bandit", "grid"]) {
    const page = $(name + "-page");
    page.hidden = route !== name;
    if (!page.hidden && !page.childElementCount) environmentPage(page, name);
  }
  $("course-link").hidden = $("lab-link").hidden = !gpu;
  $("home-link").setAttribute(
    "aria-current",
    $("hub").hidden ? "false" : "page",
  );
  $("lab-link").setAttribute("aria-current", lab ? "page" : "false");
  $("course-link").setAttribute("aria-current", lessons ? "page" : "false");
  if (lab) {
    editor();
    if (tab === "train") learning();
    else render();
  } else {
    stop();
  }
}
course(async (family, value) => {
  location.hash = "lab";
  screen();
  if (family === "fixed" || family === "evaluate") {
    document.querySelector('[data-tab="compare"]').click();
    $("preset").value = "peak";
    preset();
    if (family === "fixed") $("risk").click();
    else $("evaluate").click();
    return;
  }
  document.querySelector('[data-tab="train"]').click();
  $("family").value = family;
  $("family").dispatchEvent(new Event("change"));
  $("source").value = "new";
  $("source").dispatchEvent(new Event("change"));
  if (family === "q") {
    $("eta").value = value;
    $("altEta").value = value === 0 ? 4 : 0;
    $("pair").click();
  } else
    await job(async () => {
      await start(false);
      await advance();
    });
  $("train").scrollIntoView({ block: "start" });
});
window.addEventListener("hashchange", screen);
screen();
window.addEventListener("pagehide", (e) => {
  if (!e.persisted) for (const id of sessions) closeSession(id);
});
