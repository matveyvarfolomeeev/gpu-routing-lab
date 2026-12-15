import { sheet, panelTabs, paintRange } from "./ui.js?v=f6eaa61482c8";
import { request } from "./transport.js?v=f6eaa61482c8";

const ROUNDS = 6;
const HISTORY_MS = 50;
const names = {
  fixed: "Фиксированное правило",
  q: "Q-learning",
  ddqn: "Double DQN",
  ppo: "PPO",
};
const scoreLabels = { q: "Оценки Q", probability: "Вероятности действий" };
const format = (v, digits = 1) =>
  Number(v).toLocaleString("ru-RU", { maximumFractionDigits: digits });
const actionName = (batch) => (batch === 0 ? "Ждать" : `Батч ${batch}`);
const ms = (value) => format(value, 2) + " мс";
const escape = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

function roundLine(index) {
  return `<div class="gg-round"><b>Ход ${index + 1} из ${ROUNDS}</b><span aria-hidden="true">${Array.from({ length: ROUNDS }, (_, i) => `<i class="${i === index ? "now" : i < index ? "done" : ""}"></i>`).join("")}</span></div>`;
}

function trafficBins(times, start, end, size) {
  const counts = Array(size).fill(0);
  for (const t of times) {
    if (t >= start && t <= end)
      counts[
        Math.min(size - 1, Math.floor(((t - start) / (end - start)) * size))
      ]++;
  }
  return counts;
}

function trafficTape(preview, result) {
  const horizon = result?.horizon_ms ?? 35;
  const before = trafficBins(preview.history_ms, -HISTORY_MS, 0, 25);
  const after = result
    ? trafficBins(
        result.arrivals_ms,
        0,
        horizon,
        Math.max(1, Math.round(horizon / 2)),
      )
    : [];
  const peak = Math.max(1, ...before, ...after);
  const bars = (counts) =>
    counts
      .map(
        (value) =>
          `<i style="--height:${value ? 10 + (90 * value) / peak : 0}%"></i>`,
      )
      .join("");
  const future = result
    ? `<div class="gg-bins" aria-hidden="true">${bars(after)}</div>`
    : `<span class="gg-unknown">Будущий поток скрыт</span>`;
  const own = result && outcomeFor(result, result.player);
  const occupation = own
    ? `<div class="gg-operation"><span>${result.player ? "Фон" : "Ожидание"} · ${ms(own.occupancy_ms)}</span><i style="width:${(100 * Math.min(horizon, own.occupancy_ms)) / (HISTORY_MS + horizon)}%"></i></div>`
    : "";
  return `<figure class="gg-tape" style="--past:${(100 * HISTORY_MS) / (HISTORY_MS + horizon)}%">
     <figcaption><strong>Приходы запросов</strong><span>Интервал столбца ≈ 2 мс</span></figcaption>
     <div class="gg-record"><div class="gg-past gg-bins" aria-hidden="true">${bars(before)}</div><div class="gg-future ${result ? "disclosed" : ""}">${future}</div></div>
     ${occupation}<div class="gg-axis"><span>−50 мс</span><b>Ход</b><span>${result ? "+" + ms(horizon) : "Дальше"}</span></div>
     <div class="gg-tapefoot">За последние 50 мс пришло <b>${preview.recent_count}</b>${result ? ` · За следующие ${ms(horizon)} пришло <b>${result.arrivals_ms.length}</b>` : ""}</div></figure>`;
}

function actionOptions(p) {
  const max = Math.max(...p.actions.map((a) => a.estimate_ms), 1);
  return `<div class="gg-picks" role="group" aria-label="Выберите и сразу сыграйте ход">${p.actions
    .map(
      (
        a,
      ) => `<button type="button" class="gg-pick" data-batch="${a.batch}" aria-label="${actionName(a.batch)}, ${a.batch ? "около" : "до"} ${ms(a.estimate_ms)}">
      <strong>${actionName(a.batch)}</strong><small>${a.batch ? "≈ " : "до "}${ms(a.estimate_ms)}</small>
      <span class="gg-duration ${a.batch ? "" : "idle"}" aria-hidden="true"><i style="width:${(100 * a.estimate_ms) / max}%"></i></span>
    </button>`,
    )
    .join("")}</div>`;
}

function observationSheet(p) {
  const values = p.observation;
  const windows = [10, 50, 150, 1000];
  const future = [3, 5, 10, 20];
  return `${sheet(
    "snapshot",
    "Наблюдение агента",
    `<p>Перед этой позицией выполнено решений: ${p.prefix_length}. Общую историю создал планировщик с батчем 32. В таблице — наблюдение именно перед вашим ходом.</p>
  <div class="gg-table-wrap" tabindex="0"><table><thead><tr><th>Окно истории</th>${windows.map((v) => `<th>${v} мс</th>`).join("")}</tr></thead><tbody>
  <tr><th>Частота, запросов/с</th>${values
    .slice(0, 4)
    .map((v) => `<td>${format(2500 * v, 0)}</td>`)
    .join("")}</tr>
  <tr><th>Работа инференса / длина окна</th>${values
    .slice(4, 8)
    .map((v) => `<td>${format(100 * v)}%</td>`)
    .join("")}</tr></tbody></table></div>
  <p>До обновления весов — ${p.remaining} примеров. Последний переход занял ${ms(100 * values[10])}${values[10] === 1 ? " или дольше" : ""}. Доля просрочек за 150 мс — ${format(100 * values[11])}%. Сигнал выкладки: ${values[12] ? "получен" : "отсутствует"}.</p>
  <p>Среда также передаёт оценку загрузки по прошлому потоку: ${future.map((t, i) => `на ${t} мс — ${format(100 * values[13 + i])}%`).join(", ")}. Фактические будущие приходы откроются после выбора.</p>`,
    { symbol: "info", title: `Какие данные получили агенты?`, wide: true },
  )}`;
}

function previewPanel(p, round) {
  const gap =
    p.gap_ms == null
      ? "За время наблюдения запросов ещё не было."
      : `С последнего запроса прошло ${ms(p.gap_ms)}.`;
  return `<div class="gg-preview">
     ${roundLine(round)}
     <div class="gg-spread"><div class="gg-intro">
       <h2 tabindex="-1" data-focus>${escape(p.title)}</h2>
       <p>Очередь пуста. Цель — обучить как можно больше примеров и успеть с ответом на каждый запрос. Запущенный микробатч занимает GPU целиком.</p>
       <div class="gg-deadline"><b>${ms(p.deadline_ms)}</b> на ответ с момента прихода</div>
     </div>${trafficTape(p)}</div>
     <div class="gg-choice"><h3>Сколько примеров запустить?</h3>
       <p>${gap} Для каждого хода указано примерное время до освобождения GPU.${p.remaining < 128 ? ` До обновления весов осталось ${p.remaining} примера.` : ""}</p>
       ${actionOptions(p)}
       <small>Нажмите на свой ход. Затем увидите решения четырёх политик на том же состоянии.</small>
     </div>
     ${observationSheet(p)}
   </div>`;
}

function outcomeFor(r, batch) {
  return r.outcomes.find((o) => o.batch === batch);
}
function comparisonRows(r) {
  return r.agents
    .map((agent) => {
      const outcome = outcomeFor(r, agent.batch),
        same = agent.batch === r.player;
      const scores = agent.scores?.length
        ? `<div class="gg-scores"><p>${escape(agent.mechanism ?? "")}</p><dl>${agent.scores.map((s) => `<div class="${s.batch === agent.batch ? "chosen" : ""}"><dt>${actionName(s.batch)}</dt><dd>${agent.score_type === "probability" ? format(100 * s.value, 1) + "%" : format(s.value, 3)}</dd></div>`).join("")}</dl></div>`
        : "";
      return `<article class="gg-agent ${same ? "same" : ""}">
      <div class="gg-agent-label"><h4>${names[agent.id]}</h4><small>${same ? "Ваш выбор совпал" : "Другой ход"}</small></div>
      <div class="gg-agent-choice"><b>${actionName(agent.batch)}</b><small>Просрочек ${outcome.misses} · примеров ${outcome.work}</small></div>
      <div class="gg-agent-reason"><p>${escape(agent.reason)}</p>${scores}</div></article>`;
    })
    .join("");
}

function quickLineup(r) {
  return `<dl class="gg-lineup">${r.agents.map((a) => `<div><dt>${a.id === "fixed" ? "Правило" : names[a.id]}</dt><dd>${actionName(a.batch)}</dd></div>`).join("")}</dl>`;
}

function replayPanel(r) {
  const o = outcomeFor(r, r.player);
  if (!o.first_request)
    return `<p class="gg-empty-request">В этом окне новый запрос не пришёл. Сравнить можно количество завершённых примеров обучения.</p>`;
  const different = r.agents.find((a) => a.batch !== r.player) ?? r.agents[0];
  return `<div class="gg-dual"><p>Один приход, один дедлайн и общая шкала времени от момента решения. Выберите соперника и проследите, где появляется задержка.</p>
     <label>Сравнить с<select data-rival>${r.agents.map((a) => `<option value="${a.id}" ${a.id === different.id ? "selected" : ""}>${names[a.id]} · ${actionName(a.batch)}</option>`).join("")}</select></label>
     <div data-motion></div></div>`;
}

function attachReplay(el, p, r) {
  const select = el.querySelector("[data-rival]"),
    view = el.querySelector("[data-motion]");
  if (!select) return () => {};
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0,
    stopAt = 1,
    time = 0,
    rows = [],
    events = [];
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    const play = view.querySelector("[data-play]");
    if (play)
      play.textContent = reduced.matches
        ? "Следующее событие"
        : "Воспроизвести";
  }
  function status(o) {
    const f = o.first_request;
    if (time < f.arrival_ms) {
      if (time < o.occupancy_ms)
        return o.batch ? "Выполняется микробатч" : "Агент ждёт";
      return "Запрос ещё не пришёл";
    }
    if (time < f.arrival_ms + f.wait_ms) return "Запрос ожидает GPU";
    if (time < f.arrival_ms + f.response_ms) return "Выполняется инференс";
    return f.missed ? "Ответ завершён с просрочкой" : "Ответ завершён вовремя";
  }
  function position() {
    const at = Math.min(100, (time / stopAt) * 100);
    view.style.setProperty("--gg-cursor", at + "%");
    view.querySelector("[data-time]").textContent = ms(time);
    const slider = view.querySelector("[data-scrub]");
    slider.value = String(time);
    paintRange(slider);
    slider.setAttribute("aria-valuetext", ms(time));
    view
      .querySelectorAll("[data-activity]")
      .forEach((line, i) => (line.textContent = status(rows[i][1])));
  }
  function track(label, o) {
    const f = o.first_request;
    const seg = (from, to, kind) =>
      `<i class="${kind}" style="left:${(100 * from) / stopAt}%;width:${(100 * (to - from)) / stopAt}%"></i>`;
    return `<div class="gg-track"><div class="gg-trackhead"><b>${label} · ${actionName(o.batch)}</b><span>${ms(f.response_ms)} на ответ</span></div>
      <div class="gg-trackbody"><div class="gg-bars">${seg(0, o.occupancy_ms, o.batch ? "batch" : "idle")}</div>
      <div class="gg-bars">${seg(f.arrival_ms, f.arrival_ms + f.wait_ms, "wait")}${seg(f.arrival_ms + f.wait_ms, f.arrival_ms + f.response_ms, "serve")}</div>
      <i class="arrival" style="left:${(100 * f.arrival_ms) / stopAt}%"></i>
      <i class="due" style="left:${(100 * (f.arrival_ms + p.deadline_ms)) / stopAt}%"></i>
      <i class="seek"></i></div><div class="gg-tracksum"><span data-activity></span><small>Ожидание ${ms(f.wait_ms)} · инференс ${ms(f.service_ms)}</small></div></div>`;
  }
  function draw() {
    stop();
    time = 0;
    const rival = r.agents.find((a) => a.id === select.value);
    rows = [
      ["Вы", outcomeFor(r, r.player)],
      [names[rival.id], outcomeFor(r, rival.batch)],
    ];
    const f = rows[0][1].first_request,
      due = f.arrival_ms + p.deadline_ms;
    events = [
      ...new Set([
        0,
        due,
        ...rows.flatMap(([, o]) => {
          const q = o.first_request;
          return [
            o.occupancy_ms,
            q.arrival_ms,
            q.arrival_ms + q.wait_ms,
            q.arrival_ms + q.response_ms,
          ];
        }),
      ]),
    ].sort((a, b) => a - b);
    stopAt = Math.max(1, events.at(-1)) * 1.04;
    view.innerHTML = `<div class="gg-key"><span>Фоновый батч</span><span>Ожидание запроса</span><span>Инференс</span></div>
      <p class="gg-event-times">Первый запрос через <b>${ms(f.arrival_ms)}</b> после хода. Вертикальный пунктир — дедлайн на отметке <b>${ms(due)}</b>.</p>
      ${rows.map(([name, o]) => track(name, o)).join("")}
      ${rival.batch === r.player ? "<small>Вы выбрали одинаковое действие. Обе дорожки совпадают.</small>" : ""}
      <div class="gg-transport"><button type="button" data-play></button><input data-scrub type="range" min="0" max="${stopAt}" step="any" value="0" aria-label="Общее время после выбора действия"><output data-time></output></div>`;
    stop();
    position();
  }
  view.addEventListener("input", (e) => {
    if (!e.target.matches("[data-scrub]")) return;
    stop();
    time = Number(e.target.value);
    position();
  });
  view.addEventListener("click", (e) => {
    const button = e.target.closest("[data-play]");
    if (!button) return;
    if (frame) {
      stop();
      return;
    }
    if (reduced.matches) {
      button.textContent = "Следующее событие";
      time = events.find((t) => t > time + 0.00001) ?? 0;
      position();
      return;
    }
    if (time >= stopAt) time = 0;
    let last = performance.now();
    button.textContent = "Пауза";
    function tick(now) {
      if (
        !view.isConnected ||
        !view.getClientRects().length ||
        document.hidden
      ) {
        stop();
        return;
      }
      time = Math.min(stopAt, time + ((now - last) * stopAt) / 4500);
      last = now;
      position();
      if (time >= stopAt) {
        stop();
        return;
      }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  });
  select.addEventListener("change", draw);
  view.closest(".lab-views").addEventListener("lab:view", (e) => {
    if (e.detail !== "timeline") stop();
  });
  reduced.addEventListener("change", stop);
  draw();
  return () => {
    stop();
    reduced.removeEventListener("change", stop);
  };
}
function variants(r) {
  return `<div class="gg-variants"><p>Для каждого варианта воспроизведены те же приходы и длительности инференса. После первого хода GPU обслуживает только запросы.</p>
     <label>Посмотреть последствия<select data-alternative>${r.outcomes.map((o) => `<option value="${o.batch}" ${o.batch === r.player ? "selected" : ""}>${actionName(o.batch)}${o.batch === r.player ? " · ваш ход" : ""}</option>`).join("")}</select></label>
     <div data-alternate-result></div></div>`;
}

function outcomeLine(o) {
  return `<div class="gg-outcomes"><div><b>${o.work}</b><span>примеров обучения</span></div><div><b>${o.misses}<small> / ${o.served}</small></b><span>просроченных запросов</span></div></div>`;
}

function resultPanel(p, r, index) {
  const o = outcomeFor(r, r.player);
  const headline =
    o.served === 0
      ? "Запросов не было."
      : o.misses === 0
        ? "Все ответы успели."
        : "Дедлайн превышен.";
  return `<div class="gg-reveal">${roundLine(index)}
     <div class="gg-spread"><div class="gg-intro"><h2 tabindex="-1" data-focus>${headline}</h2>
       <p>Ваш ход — ${actionName(r.player).toLocaleLowerCase("ru")}. Окно проверки — ${ms(r.horizon_ms)}.</p>
       ${outcomeLine(o)}${quickLineup(r)}</div>${trafficTape(p, r)}</div>
     ${r.case_note ? `<p class="gg-case-note">${escape(r.case_note)}</p>` : ""}
     ${panelTabs("duel", "После решения", [
       {
         id: "advisers",
         label: "Агенты",
         icon: "compare",
         html: `<div class="gg-review"><h3>Что выбрали агенты</h3><p>Все четверо получили одно и то же наблюдение до появления новых запросов.</p>
     <div class="gg-agents">${comparisonRows(r)}</div></div>`,
       },
       {
         id: "timeline",
         label: "Время ответа",
         icon: "history",
         html: replayPanel(r),
       },
       {
         id: "alternative",
         label: "Другой ход",
         icon: "shuffle",
         html: variants(r),
       },
     ])}
     <div class="gg-continue"><button type="button" class="gg-primary" data-next>${index === ROUNDS - 1 ? "Подвести итоги" : "Следующий ход"} <span aria-hidden="true">→</span></button></div>
   </div>`;
}

function reviewSet(turns) {
  const players = [
    ["Вы", null],
    ...turns[0].r.agents.map((a) => [names[a.id], a.id]),
  ];
  const rows = players.map(([name, id]) => {
    const outcomes = turns.map(({ r }) =>
      outcomeFor(
        r,
        id === null ? r.player : r.agents.find((a) => a.id === id).batch,
      ),
    );
    return {
      name,
      safe: outcomes.filter((o) => o.misses === 0).length,
      misses: outcomes.reduce((s, o) => s + o.misses, 0),
      work: outcomes.reduce((s, o) => s + o.work, 0),
    };
  });
  const conflicts = turns.filter(
    ({ r }) => new Set(r.agents.map((a) => a.batch)).size > 1,
  ).length;
  return `<div class="gg-finale"><h2 tabindex="-1" data-focus>Шесть решений позади.</h2><p>Ваши ходы дали <b>${rows[0].work} примеров</b> фонового обучения. Окон без просрочек — <b>${rows[0].safe} из ${ROUNDS}</b>.</p>
    <div class="gg-table-wrap" tabindex="0"><table><caption>Результаты на одних и тех же шести окнах</caption><thead><tr><th>Политика</th><th>Окна без просрочек</th><th>Просрочки</th><th>Примеры</th></tr></thead><tbody>${rows.map((row, i) => `<tr class="${i === 0 ? "player" : ""}"><th>${row.name}</th><td>${row.safe} / 6</td><td>${row.misses}</td><td>${row.work}</td></tr>`).join("")}</tbody></table></div>
    <p>В ${conflicts} из 6 ситуаций агенты выбрали разные действия. Найдите ход, в котором их решения разошлись, и сравните оценки.</p>
    <div class="gg-past-rounds">${turns.map(({ r }, i) => `<button type="button" data-review="${i}">Ход ${i + 1} · ${actionName(r.player)}</button>`).join("")}</div>
    <button type="button" class="gg-primary" data-restart>Играть на новом потоке →</button></div>`;
}

const initialized = new WeakSet();

export function initGpuGame(el) {
  if (initialized.has(el)) return;
  initialized.add(el);
  let seed = 42,
    index = 0,
    preview = null,
    result = null,
    turns = [],
    busy = false,
    retry = null,
    reviewing = false;

  function moveFocus() {
    if (!el.getClientRects().length) return;
    const heading = el.querySelector("[data-focus]");
    if (heading) {
      heading.focus({ preventScroll: true });
      if (el.getBoundingClientRect().top < -30)
        el.scrollIntoView({ block: "start" });
    }
  }

  function notice(text, isError = false) {
    let line = el.querySelector(".gg-notice");
    if (!line) {
      line = document.createElement("div");
      line.className = "gg-notice";
      line.setAttribute("role", "status");
      el.prepend(line);
    }
    line.textContent = text;
    if (isError) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Повторить";
      button.dataset.retry = "";
      line.append(" ", button);
    }
  }

  function showAlternative() {
    const target = el.querySelector("[data-alternate-result]");
    const batch = Number(el.querySelector("[data-alternative]").value);
    const o = outcomeFor(result, batch);
    const f = o.first_request;
    target.innerHTML =
      outcomeLine(o) +
      (f
        ? `<p>Первый запрос ждал ${ms(f.wait_ms)} и получил ответ за ${ms(f.response_ms)} при дедлайне ${ms(preview.deadline_ms)}.</p>`
        : `<p>В этом окне запросы не пришли.</p>`);
  }

  let stopReplay = () => {};
  function showResult() {
    stopReplay();
    el.innerHTML = resultPanel(preview, result, index);
    showAlternative();
    stopReplay = attachReplay(el, preview, result);
    if (reviewing)
      el.querySelector("[data-next]").textContent = "Вернуться к итогам →";
    moveFocus();
  }

  async function loadRound(initial = false) {
    if (busy) return;
    stopReplay();
    busy = true;
    retry = null;
    el.setAttribute("aria-busy", "true");
    el.innerHTML = "";
    notice("Готовим ситуацию на измеренном профиле Tesla T4…");
    try {
      preview = await request("duel-preview", { round: index, seed });
      result = null;
      el.innerHTML = previewPanel(preview, index);
      if (!initial) moveFocus();
    } catch (e) {
      retry = () => loadRound(initial);
      notice("Не удалось открыть ход. " + e.message, true);
    } finally {
      busy = false;
      el.removeAttribute("aria-busy");
    }
  }

  async function reveal(batch) {
    if (busy || result || !preview.actions.some((a) => a.batch === batch))
      return;
    busy = true;
    retry = null;
    el.querySelectorAll("[data-batch]").forEach((b) => (b.disabled = true));
    el.setAttribute("aria-busy", "true");
    notice(
      "Агенты выбирают ходы. Воспроизводим тот же поток для каждого решения…",
    );
    try {
      result = await request("duel-reveal", { round: index, seed, batch });
      turns.push({ p: preview, r: result });
      showResult();
    } catch (e) {
      result = null;
      retry = () => reveal(batch);
      el.querySelectorAll("[data-batch]").forEach((b) => (b.disabled = false));
      notice("Не удалось сравнить решения. " + e.message, true);
    } finally {
      busy = false;
      el.removeAttribute("aria-busy");
    }
  }

  function finish() {
    stopReplay();
    el.innerHTML = reviewSet(turns);
    moveFocus();
  }
  el.addEventListener("change", (e) => {
    if (e.target.matches("[data-alternative]")) showAlternative();
  });
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || busy) return;
    if (b.hasAttribute("data-retry")) {
      retry?.();
      return;
    }
    if (b.hasAttribute("data-batch")) {
      void reveal(Number(b.dataset.batch));
      return;
    }
    if (b.hasAttribute("data-next")) {
      if (reviewing || index === ROUNDS - 1) {
        reviewing = false;
        finish();
      } else {
        index++;
        void loadRound();
      }
    } else if (b.hasAttribute("data-review")) {
      index = Number(b.dataset.review);
      ({ p: preview, r: result } = turns[index]);
      reviewing = true;
      showResult();
    } else if (b.hasAttribute("data-restart")) {
      const random = new Uint32Array(1);
      crypto.getRandomValues(random);
      seed = random[0] % 2147483647;
      index = 0;
      turns = [];
      result = null;
      reviewing = false;
      void loadRound();
    }
  });
  void loadRound(true);
}
