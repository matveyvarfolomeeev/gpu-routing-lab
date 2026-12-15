import { sheet, panelTabs, paintRange } from "./ui.js?v=f6eaa61482c8";
import {
  challenges,
  missionHeading,
  mountProtocol,
  telemetry,
} from "./gpu-protocol.js?v=f6eaa61482c8";
import { canPrepareEngine, request } from "./transport.js?v=f6eaa61482c8";
import { missionMetrics } from "./challenge.mjs?v=f6eaa61482c8";

const msFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
const countFormat = new Intl.NumberFormat("ru-RU");
const ms = (value) => msFormat.format(value) + " мс";
const count = (value) => countFormat.format(value);
const action = (batch) => (batch ? "Батч " + batch : "Ждать");
const policy = {
  player: "Вы",
  fixed: "Правило до 32",
  q: "Q-learning",
  ddqn: "Double DQN",
  ppo: "PPO",
};
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const initialized = new WeakSet();

function progress(p, reviewing) {
  const pct = Math.min(100, (100 * p.now_ms) / p.duration_ms);
  return `<div class="ep-progress"><div><strong>${reviewing ? "История эпизода" : p.done ? "Окно приёма закрыто" : "Ход " + (p.turn + 1)}</strong><span>Время эпизода <b>${ms(p.now_ms)}</b> / ${ms(p.duration_ms)}</span></div>
    <div class="ep-progress-line" aria-hidden="true"><i style="width:${pct}%"></i></div></div>`;
}

function totals(p) {
  const t = p.totals;
  return `<dl class="ep-totals" aria-label="Сумма за эпизод"><div><dt>Примеры обучения</dt><dd>${count(t.work)}</dd></div><div><dt>Ответы</dt><dd>${count(t.served)}</dd></div>
    <div><dt>Просрочки</dt><dd>${count(t.misses)}</dd></div><div><dt>Пик очереди</dt><dd>${count(t.peak_queue)}</dd></div></dl>`;
}

function choices(p, first) {
  const max = Math.max(1, ...p.actions.map((a) => a.estimate_ms));
  const risky = p.actions.filter(
    (a) => a.batch && a.estimate_ms > p.deadline_ms,
  );
  return `<div class="ep-choices"><h3>${first ? "Сколько примеров запустить?" : "Ваш следующий ход"}</h3>
    <p>${first ? "Можно подождать запрос или запустить обучение. Пока идёт батч, все новые запросы ждут." : "Очередь пуста. GPU снова свободна."}
    ${p.remaining < 128 ? "До обновления весов осталось " + count(p.remaining) + " примеров." : ""}</p>
    ${first ? "" : `<div class="ep-signal">За последние 50 мс пришло запросов: <b>${count(p.history_ms.length)}</b>${p.history_ms.length ? ". С последнего прошло " + ms(p.now_ms - p.history_ms.at(-1)) + "." : "."}</div>`}
    <div class="ep-picks" role="group" aria-label="Выбрать действие сейчас">${p.actions
      .map(
        (a) =>
          `<button type="button" class="ep-pick ${risky.includes(a) ? "ep-long" : ""}" data-ep-action="${a.batch}" aria-label="${action(a.batch)}, ${a.batch ? "около" : "до"} ${ms(a.estimate_ms)}${risky.includes(a) ? ", дольше дедлайна" : ""}">
      <strong>${action(a.batch)}</strong><small>${a.batch ? "≈ " : "до "}${ms(a.estimate_ms)}</small><span aria-hidden="true"><i style="width:${(100 * a.estimate_ms) / max}%"></i></span>
    </button>`,
      )
      .join("")}</div>
    ${risky.length ? `<p class="ep-warning">Батч ${risky.map((a) => a.batch).join(" или ")} обычно длится дольше ${ms(p.deadline_ms)}. Запрос сразу после запуска рискует опоздать ещё до начала обслуживания.</p>` : ""}
    ${sheet(
      "batch-guide",
      "Сравнить задержки",
      `<p>Пока идёт обучение, видеокарта не прерывается. Допустим, запрос пришёл сразу после запуска, а на его обслуживание нужна 1 мс. Сравните ожидаемое время ответа с лимитом ${ms(p.deadline_ms)}.</p>
    <div class="ep-table" tabindex="0"><table><caption>Один запрос, пустая очередь. Время в мс</caption><thead><tr><th>Ход</th><th>Ожидание</th><th>Ответ</th><th>Запас</th></tr></thead>
    <tbody>${p.actions
      .map((a) => {
        const wait = a.batch ? a.estimate_ms : 0;
        return `<tr><th>${action(a.batch)}</th><td>${msFormat.format(wait)}</td><td>${msFormat.format(wait + 1)}</td><td class="${wait + 1 > p.deadline_ms ? "ep-late" : ""}">${msFormat.format(p.deadline_ms - wait - 1)}</td></tr>`;
      })
      .join("")}</tbody></table></div>
    <small>Здесь использованы медианы длительности батчей. При ожидании запрос запускается сразу. В самой игре время обслуживания меняется, запросы могут прийти группой. Отрицательный запас означает опоздание в этом примере.</small>`,
      { symbol: "help", title: `Как выбрать размер батча?`, wide: true },
    )}
    ${canPrepareEngine() && p.turn < 2 ? '<p class="ep-protocol">Первые два хода готовы. С третьего понадобится симулятор. <button class="ep-study-link" data-ep-prepare type="button">Загрузить заранее · около 18 МБ</button></p>' : ""}</div>`;
}

function startPanel(p) {
  return `${progress(p, false)}
    <div class="ep-start-brief"><div class="ep-ready"><span class="ep-lamp" aria-hidden="true"></span><strong>GPU свободна</strong></div>
    <p>Обработайте как можно больше примеров за ${ms(p.duration_ms)}. На ответ даётся ${ms(p.deadline_ms)}. Опоздать может не более 1% запросов.</p></div>
    ${telemetry(p)}${choices(p, true)}<p class="ep-protocol">Приходы откроются после вашего решения. Затем сравните его с четырьмя политиками в том же состоянии.</p>`;
}

function turnRecap(t, p) {
  const arrivedDuring = t.requests.filter(
    (r) => r.arrival_ms < t.operation_end_ms,
  ).length;
  const late = t.requests.find((r) => r.missed);
  let title = "Запросов за ход не было";
  if (t.peak_queue) title = `Очередь выросла до ${count(t.peak_queue)}`;
  else if (t.requests.length) title = "Запросы поступили в работу без очереди";
  let detail = t.batch
    ? `GPU выполняла батч ${t.batch} в течение ${ms(t.operation_end_ms - t.start_ms)}. За это время пришло запросов: ${count(arrivedDuring)}.`
    : `Вы ждали ${ms(t.operation_end_ms - t.start_ms)}. Свободная GPU может взять запрос сразу после его прихода.`;
  if (late)
    detail += ` Запрос №${escape(late.id)} получил ответ за ${ms(late.end_ms - late.arrival_ms)} при дедлайне ${ms(p.deadline_ms)}.`;
  else if (t.requests.length)
    detail += " Все запросы этого хода успели к дедлайну.";
  return `<div class="ep-turn-title"><span>Ход ${p.turn} · ${action(t.batch)} · ${ms(t.start_ms)} → ${ms(t.end_ms)}</span>
    <h2 tabindex="-1" data-ep-focus>${title}</h2><p>${detail}</p></div>`;
}

function replayPanel(t, agents) {
  return `<figure class="ep-replay" data-ep-replay><figcaption><div><strong>Очередь в течение хода</strong><span data-ep-activity></span></div><output><b data-ep-waiting>0</b> в очереди</output></figcaption>
    <canvas data-ep-canvas height="144" role="img" aria-label="Приходы, операция GPU и ступенчатый график очереди с ${ms(t.start_ms)} до ${ms(t.end_ms)}; максимум ${count(t.peak_queue)}"></canvas>
    <div class="ep-axis"><span>${ms(t.start_ms)}</span><span>${ms(t.end_ms)}</span></div>
    <div class="ep-transport"><button type="button" data-ep-play>Проиграть ход</button>${t.peak_queue ? '<button type="button" data-ep-peak>К пику</button>' : ""}<input data-ep-clock type="range" min="${t.start_ms}" max="${t.end_ms}" step="any" value="${t.start_ms}" aria-label="Время воспроизведения этого хода"><output data-ep-time></output></div>
    <label class="ep-overlay">Сравнить очередь с агентом<select data-ep-overlay><option value="">Только мой ход</option>${agents.map((a) => `<option value="${escape(a.id)}">${policy[a.id]} · ${action(a.batch)}</option>`).join("")}</select></label>
    <div class="ep-overlay-legend" data-ep-comparison hidden><span>Ваша очередь</span><span data-ep-rival></span></div>
    <p data-ep-overlay-note hidden>Пунктир — очередь после первого хода агента в те же моменты времени. До конца этого интервала агент затем только обслуживает запросы.</p>
    <small>Очередь считает только тех, кто ждёт. Запрос покидает её, когда начинается инференс.</small></figure>`;
}

function queueAt(points, time) {
  let waiting = 0;
  for (const e of points) {
    if (e.time_ms > time) break;
    waiting = e.waiting;
  }
  return waiting;
}

function replayControls(el, turn, agents, animate) {
  const canvas = el.querySelector("[data-ep-canvas]");
  if (!canvas) return () => {};
  const ctx = canvas.getContext("2d");
  const slider = el.querySelector("[data-ep-clock]"),
    button = el.querySelector("[data-ep-play]");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const t0 = turn.start_ms,
    t1 = turn.end_ms;
  const events = [
    ...new Set([
      t0,
      turn.operation_end_ms,
      ...turn.requests.flatMap((r) => [r.arrival_ms, r.start_ms, r.end_ms]),
      t1,
    ]),
  ]
    .filter((t) => t >= t0 && t <= t1)
    .sort((a, b) => a - b);
  let time = animate && !motion.matches ? t0 : t1,
    frame = 0;
  let backdrop = null;
  let rival = null;
  let eventsAtCursor = events;
  let width = 0,
    height = 0;
  const pad = 65;
  const x = (t) =>
    pad + Math.max(0, Math.min(1, (t - t0) / (t1 - t0))) * (width - pad - 3);
  function paintBackdrop() {
    width = Math.max(pad + 4, Math.floor(canvas.getBoundingClientRect().width));
    height = 134;
    const dpr = devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.height = height + "px";
    backdrop = document.createElement("canvas");
    backdrop.width = canvas.width;
    backdrop.height = canvas.height;
    const c = backdrop.getContext("2d");
    c.scale(dpr, dpr);
    c.fillStyle = "#18382f";
    c.fillRect(0, 0, width, height);
    c.font = "11px system-ui";
    c.textBaseline = "middle";
    [
      ["Приходы", 20],
      ["GPU", 49],
      ["Очередь", 99],
    ].forEach(([label, y]) => {
      c.fillStyle = "#e1e9dd";
      c.fillText(label, 0, y);
    });
    for (let i = 0; i < 5; i++) {
      const px = pad + ((width - pad - 3) * i) / 4;
      c.strokeStyle = "#355448";
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(px, 6);
      c.lineTo(px, height - 9);
      c.stroke();
    }
    const rect = (from, to, y, h, color) => {
      c.fillStyle = color;
      c.fillRect(x(from), y, Math.max(1, x(to) - x(from)), h);
    };
    rect(t0, turn.operation_end_ms, 43, 12, turn.batch ? "#d99b74" : "#75897c");
    for (const r of turn.requests) {
      c.fillStyle = r.missed ? "#ffbb86" : "#c8daca";
      c.fillRect(x(r.arrival_ms), 12, 2, 15);
      rect(r.start_ms, r.end_ms, 43, 12, r.missed ? "#efb095" : "#a8c6df");
    }
    const peak = Math.max(turn.peak_queue, rival?.outcome.peak_queue ?? 0);
    const floor = height - 10,
      y = (q) => floor - (54 * q) / Math.max(1, peak);
    c.fillStyle = "#c1d2c3";
    c.fillText(String(peak), pad - 20, 72);
    c.fillText("0", pad - 16, floor);
    function curve(points, alternate) {
      c.beginPath();
      c.moveTo(x(t0), floor);
      let waiting = 0;
      for (const event of points) {
        c.lineTo(x(event.time_ms), y(waiting));
        waiting = event.waiting;
        c.lineTo(x(event.time_ms), y(waiting));
      }
      c.lineTo(x(t1), y(waiting));
      c.strokeStyle = alternate ? "#fac38e" : "#c9dd92";
      c.lineWidth = alternate ? 2.3 : 2;
      c.setLineDash(alternate ? [5, 3] : []);
      c.stroke();
      if (!alternate) {
        c.lineTo(x(t1), floor);
        c.closePath();
        c.fillStyle = "rgba(193,217,155,.16)";
        c.fill();
      }
    }
    curve(turn.queue, false);
    if (rival) curve(rival.outcome.queue, true);
  }
  function draw() {
    const dpr = devicePixelRatio || 1;
    if (!backdrop || Math.floor(canvas.getBoundingClientRect().width) !== width)
      paintBackdrop();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(backdrop, 0, 0);
    ctx.scale(dpr, dpr);
    const px = x(time);
    ctx.fillStyle = "rgba(17,45,36,.50)";
    ctx.fillRect(px, 7, Math.max(0, x(t1) - px), height - 14);
    ctx.strokeStyle = "#ffe7a7";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px, 5);
    ctx.lineTo(px, height - 5);
    ctx.stroke();
    const waiting = queueAt(turn.queue, time);
    if (rival)
      el.querySelector("[data-ep-rival]").textContent =
        policy[rival.id] +
        " · " +
        count(queueAt(rival.outcome.queue, time)) +
        " в очереди";
    const running = turn.requests.find(
      (r) => r.start_ms <= time && time < r.end_ms,
    );
    const activity = running
      ? "Инференс · запрос №" + running.id
      : time < turn.operation_end_ms
        ? turn.batch
          ? "Фон · батч " + turn.batch
          : "Ожидание прихода"
        : time >= t1
          ? "Очередь разобрана"
          : "GPU свободна";
    el.querySelector("[data-ep-waiting]").textContent = count(waiting);
    el.querySelector("[data-ep-activity]").textContent = activity;
    el.querySelector("[data-ep-time]").textContent = ms(time);
    slider.value = time;
    paintRange(slider);
    button.textContent = frame
      ? "Пауза"
      : motion.matches
        ? "Следующее событие"
        : "Проиграть ход";
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }
  function play() {
    if (frame) {
      stop();
      draw();
      return;
    }
    if (motion.matches) {
      time = eventsAtCursor.find((t) => t > time + 0.000001) ?? t0;
      draw();
      return;
    }
    if (time >= t1) time = t0;
    const start = performance.now(),
      from = time;
    const duration = Math.max(500, Math.min(2600, 900 + 35 * (t1 - t0)));
    function tick(now) {
      if (
        !canvas.isConnected ||
        !canvas.getClientRects().length ||
        document.hidden
      ) {
        stop();
        draw();
        return;
      }
      time = Math.min(t1, from + ((now - start) * (t1 - t0)) / duration);
      if (time >= t1) stop();
      else frame = requestAnimationFrame(tick);
      draw();
    }
    frame = requestAnimationFrame(tick);
    draw();
  }
  el.querySelector("[data-ep-overlay]").onchange = (e) => {
    stop();
    rival = agents.find((a) => a.id === e.target.value) ?? null;
    el.querySelector("[data-ep-comparison]").hidden = !rival;
    el.querySelector("[data-ep-overlay-note]").hidden = !rival;
    if (rival) {
      eventsAtCursor = [
        ...new Set([
          ...events,
          ...rival.outcome.queue.map((point) => point.time_ms),
        ]),
      ].sort((a, b) => a - b);
    } else eventsAtCursor = events;
    canvas.setAttribute(
      "aria-label",
      rival
        ? "Сравнение очередей на одной шкале. Ваша: пик " +
            turn.peak_queue +
            ", " +
            policy[rival.id] +
            ": пик " +
            rival.outcome.peak_queue
        : "Ваша очередь. Пик " + turn.peak_queue,
    );
    backdrop = null;
    draw();
  };
  button.onclick = play;
  const peakButton = el.querySelector("[data-ep-peak]");
  if (peakButton)
    peakButton.onclick = () => {
      stop();
      time = turn.queue.find(
        (event) => event.waiting === turn.peak_queue,
      ).time_ms;
      draw();
    };
  slider.oninput = () => {
    stop();
    time = Number(slider.value);
    draw();
  };
  const observer = new ResizeObserver(() => {
    if (canvas.getClientRects().length) draw();
  });
  observer.observe(canvas);
  draw();
  if (animate && !motion.matches) play();
  return () => {
    stop();
    observer.disconnect();
  };
}

function requestTable(t) {
  if (!t.requests.length) return "";
  return `<div class="ep-requests"><div class="ep-table" tabindex="0"><table><caption>Отметки от начала эпизода. Все времена в миллисекундах.</caption><thead><tr><th>Запрос</th><th>Приход</th><th>Старт</th><th>Завершение</th><th>Ожидание</th><th>Ответ</th><th>Дедлайн</th></tr></thead><tbody>${t.requests.map((r) => `<tr><th>№${escape(r.id)}</th><td>${msFormat.format(r.arrival_ms)}</td><td>${msFormat.format(r.start_ms)}</td><td>${msFormat.format(r.end_ms)}</td><td>${msFormat.format(r.start_ms - r.arrival_ms)}</td><td>${msFormat.format(r.end_ms - r.arrival_ms)}</td><td>${r.missed ? "Опоздал" : "Успел"}</td></tr>`).join("")}</tbody></table></div></div>`;
}

function agentRows(result) {
  return `<div class="ep-advisers"><div class="ep-adviser-list">${result.agents
    .map((a) => {
      const same = a.batch === result.transition.batch;
      return `<article data-ep-agent="${escape(a.id)}"><div><h4>${policy[a.id]}</h4><b>${action(a.batch)}</b> <small>${same ? "ваш ход совпал" : "другой ход"}</small></div>
    <p>${escape(a.reason)}</p>${a.scores?.length ? `<div class="ep-scores"><p>${escape(a.mechanism || "")}</p><dl>${a.scores.map((s) => `<div><dt>${action(s.batch)}</dt><dd>${a.score_type === "probability" ? msFormat.format(100 * s.value) + "%" : msFormat.format(s.value)}</dd></div>`).join("")}</dl></div>` : ""}</article>`;
    })
    .join("")}</div>
  <div class="ep-table" tabindex="0"><table><caption>Если бы первым ходил агент · на отметке ${ms(result.transition.end_ms)}</caption><thead><tr><th>Политика</th><th>Примеры</th><th>Ответы</th><th>Просрочки среди ответов</th><th>Ещё без ответа</th><th>Пик очереди</th></tr></thead><tbody>${result.agents.map((a) => `<tr><th>${policy[a.id]}</th><td>${a.outcome.work}</td><td>${a.outcome.served}</td><td>${a.outcome.misses}</td><td>${a.outcome.unanswered}</td><td>${a.outcome.peak_queue}</td></tr>`).join("")}</tbody></table></div>
  <small>Одна и та же последовательность приходов. После предложенного действия в этой проверке GPU обслуживает только запросы до конца интервала вашего хода.</small></div>`;
}

function advisers(result) {
  return `<div class="ep-comparison"><h3>Что бы выбрали агенты</h3><p>Все политики выбирали на отметке ${ms(result.transition.start_ms)}, пока очередь была пуста. Во время батча GPU занята, а после него ожидающие запросы обслуживаются в порядке прихода.</p>
    <dl class="ep-lineup">${result.agents.map((a) => `<div class="${a.batch === result.transition.batch ? "matched" : ""}"><dt>${policy[a.id]}</dt><dd>${action(a.batch)}</dd></div>`).join("")}</dl>${agentRows(result)}</div>`;
}

function peakLesson(history) {
  const peak = Math.max(...history.map((r) => r.transition.peak_queue));
  if (!peak)
    return `<p>Все запросы этого эпизода начали обслуживаться без ожидания. Сравните объём завершённого обучения у политик в таблице.</p>`;
  const index = history.findIndex((r) => r.transition.peak_queue === peak);
  const { transition: t, agents } = history[index];
  const alternatives = agents.filter((a) => a.batch !== t.batch);
  let lesson = "Все четыре политики предложили тот же ход.";
  if (alternatives.length) {
    const min = Math.min(...alternatives.map((a) => a.outcome.peak_queue));
    const best = alternatives
      .filter((a) => a.outcome.peak_queue === min)
      .map((a) => policy[a.id] + " (" + action(a.batch) + ")");
    lesson = `Среди других предложенных ходов наименьший пик за тот же интервал — ${count(min)}. Такой результат у ${best.join(", ")}.`;
  }
  return `<div class="ep-key-turn"><h3>Где очередь была самой длинной?</h3>
    <p>На ходу ${index + 1} ваш выбор «${action(t.batch)}» дал пик ${count(peak)}. ${lesson}</p>
    <button type="button" data-ep-review="${index}">Разобрать ход ${index + 1} →</button></div>`;
}

function diagnosticPanel(d) {
  if (!d) return "";
  const contrast = d.worst;
  return `<div class="ep-key-turn"><h3>Откуда взялись просрочки?</h3>
    <p>Если освободить GPU для инференса на весь эпизод, всё равно опоздают запросы: <b>${count(d.intrinsic)}</b>. Ваш фон добавил ещё <b>${count(d.extra)}</b>. Для каждого запроса воспроизведены тот же приход и то же время сервиса.</p>
    ${contrast ? `<p>Наибольшая прибавка к задержке у запроса №${contrast.id}: ${ms(contrast.actual_ms)} при ваших решениях и ${ms(contrast.alone_ms)} без обучения.</p>` : ""}
    <div class="ep-study-meta"><h3>Задержка по фазам нагрузки</h3><div class="ep-table" tabindex="0"><table><thead><tr><th>Фаза</th><th>Запросы</th><th>Опоздали</th><th>Средний сервис</th><th>Среднее ожидание</th></tr></thead><tbody>${d.strata.map((s) => `<tr><th>${s.name}</th><td>${s.count}</td><td>${s.misses}</td><td>${ms(s.inference_ms)}</td><td>${ms(s.wait_ms)}</td></tr>`).join("")}</tbody></table></div></div></div>`;
}

function verdict(totals, leaderboard) {
  const { served, misses, work } = totals;
  if (!served) return "Запросов не было. Соблюдение дедлайна оценить нельзя.";
  const budget = Math.floor(served / 100);
  const safe = leaderboard.filter(
    (r) => r.id !== "player" && r.misses <= budget,
  );
  const limit = `Опоздало ${misses} из ${served}. При лимите 1% допустимо ${budget}.`;
  if (misses > budget) return `<strong>Лимит превышен.</strong> ${limit}`;
  if (!safe.length)
    return `<strong>Только вы уложились в лимит.</strong> ${limit}`;
  const best = safe.reduce((a, b) => (a.work >= b.work ? a : b));
  const change = work - best.work;
  const gap =
    change === 0
      ? "У вас столько же."
      : `У вас на ${count(Math.abs(change))} ${change > 0 ? "больше" : "меньше"}.`;
  return `<strong>Вы уложились в лимит.</strong> ${limit} Лучший агент в пределах лимита — ${policy[best.id]} (${count(best.work)} примеров). ${gap}`;
}

function summary(p, leaderboard, history, diagnosis) {
  return `<div class="ep-finish" data-ep-end><h2 tabindex="-1" data-ep-focus>Эпизод завершён</h2><p>Окно приёма длилось ${ms(p.duration_ms)}. Все ${count(p.totals.served)} запросов получили ответ${p.now_ms > p.duration_ms ? ", последний ход закончился на " + ms(p.now_ms) : ""}.</p>
    <p class="ep-verdict">${verdict(p.totals, leaderboard)}</p>${totals(p)}
    <div class="ep-table" tabindex="0"><table><caption>Полные независимые прогоны на вашем потоке</caption><thead><tr><th>Политика</th><th>Примеры</th><th>Просрочки</th><th>Пик очереди</th><th>p99 ответа</th></tr></thead><tbody>${leaderboard.map((r) => `<tr class="${r.id === "player" ? "is-you" : ""}"><th>${policy[r.id]}</th><td>${count(r.work)}</td><td>${count(r.misses)}</td><td>${count(r.peak_queue)}</td><td>${r.p99_ms === null ? "—" : ms(r.p99_ms)}</td></tr>`).join("")}</tbody></table></div>
    <p>Здесь каждый агент сам выбирал все батчи от начала до конца. Время следующего решения и состояние очереди сложились из его собственных действий.</p>${diagnosticPanel(diagnosis)}${peakLesson(history)}</div>`;
}

function logPanel(history) {
  if (!history.length) return "";
  return `<div class="ep-log"><div class="ep-log-list">${history.map((r, i) => `<button type="button" data-ep-review="${i}"><strong>Ход ${i + 1}</strong> · ${action(r.transition.batch)} <small>${ms(r.transition.start_ms)} → ${ms(r.transition.end_ms)}</small></button>`).join("")}</div></div>`;
}

export function initEpisodeGame(
  host,
  { seed: initialSeed = 42, scenario = "burst", actions = [] } = {},
) {
  if (initialized.has(host)) return;
  initialized.add(host);
  host.innerHTML =
    "<div data-ep-mission-heading></div><div data-ep-live></div><div data-ep-rule-area></div>";
  const el = host.querySelector("[data-ep-live]");
  const chapter = host.querySelector("[data-ep-mission-heading]");
  const saved = new Map();
  const studies = new Map();
  let mission = Object.hasOwn(challenges, scenario) ? scenario : "burst";
  let seed = initialSeed,
    history = [],
    initial = null,
    viewing = -1,
    busy = false,
    closeReplay = () => {};
  const current = () => history.at(-1)?.preview ?? initial;
  host.rlSnapshot = () => ({
    seed,
    scenario: mission,
    actions: history
      .slice(0, viewing >= 0 ? viewing : history.length)
      .map((x) => x.transition.batch),
  });
  function progressChanged(previewOnly = false) {
    host.dispatchEvent(
      new CustomEvent("rl:progress", { detail: { previewOnly } }),
    );
  }
  function chapterHeader() {
    chapter.innerHTML = missionHeading(mission, seed);
    chapter.querySelector("select").onchange = async (e) => {
      if (busy) {
        e.target.value = mission;
        return;
      }
      const chosen = e.target.value;
      saved.set(mission, { seed, initial, history, viewing });
      const snapshot = saved.get(chosen);
      if (snapshot) {
        mission = chosen;
        ({ seed, initial, history, viewing } = snapshot);
        chapterHeader();
        draw(false, true);
        progressChanged(true);
      } else {
        await reset(seed, true, [], chosen);
      }
    };
    if (!studies.has(mission)) {
      const node = document.createElement("div");
      host.querySelector("[data-ep-rule-area]").append(node);
      mountProtocol(node, mission);
      studies.set(mission, node);
    }
    for (const [id, panel] of studies) panel.hidden = id !== mission;
    chapter.querySelector("[data-ep-open-protocol]").onclick = () => {
      const section = studies.get(mission).querySelector(".ep-rulelab");

      section.scrollIntoView({ block: "start" });
      section.querySelector("h3").focus({ preventScroll: true });
    };
  }
  function message(text, retry) {
    const area =
      el.querySelector("[data-ep-notice]") ?? document.createElement("p");
    area.dataset.epNotice = "";
    area.setAttribute("role", "status");
    area.textContent = text;
    if (!area.isConnected) el.prepend(area);
    if (retry) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Повторить";
      button.onclick = retry;
      area.append(" ", button);
    }
  }
  function moveFocus() {
    if (!el.getClientRects().length) return;
    const focus = el.querySelector("[data-ep-focus]");
    focus?.focus({ preventScroll: true });
    const top = el.getBoundingClientRect().top;
    if (top < -48) el.scrollIntoView({ block: "start" });
  }
  function nextButtons(p) {
    return p.done ? "" : choices(p, false);
  }
  function controls(p, reviewing) {
    if (reviewing)
      return `<div class="ep-bottom"><button type="button" data-ep-return>Вернуться в эпизод</button><button type="button" data-ep-branch>Переиграть с этого места</button></div>`;
    return `<div class="ep-bottom">${p.done ? '<button type="button" data-ep-new>Новый поток →</button>' : ""}<button type="button" data-ep-reset>Заново на том же потоке</button></div>`;
  }
  function draw(animate = false, focus = false) {
    closeReplay();
    closeReplay = () => {};
    const p = current();
    if (!p) return;
    const reviewing = viewing >= 0;
    const r = reviewing ? history[viewing] : history.at(-1);
    const at = r ? r.preview : p;
    const head = reviewing
      ? `<p class="ep-history-note">Разбор хода ${viewing + 1} · ${action(r.transition.batch)}</p>`
      : "";
    let content;
    if (!r) content = startPanel(p);
    else {
      const t = r.transition;
      const report = `<div class="ep-turn" data-ep-turn><div class="ep-observed">${turnRecap(t, at)}${replayPanel(t, r.agents)}</div></div>`;
      content = `${progress(at, reviewing)}${head}${!reviewing && p.done ? summary(p, r.leaderboard, history, r.diagnosis) : ""}${telemetry(at)}${report}
         ${!reviewing && !p.done ? totals(p) : ""}${reviewing ? "" : nextButtons(p)}${controls(p, reviewing)}${panelTabs(
           "episode",
           "Протокол решения",
           [
             {
               id: "advisers",
               label: "Агенты",
               icon: "compare",
               html: advisers(r),
             },
             {
               id: "requests",
               label: "Запросы · " + t.requests.length,
               icon: "series",
               html: requestTable(t) || "<p>За это время запросов не было.</p>",
             },
             {
               id: "log",
               label: "История · " + history.length,
               icon: "history",
               html: logPanel(history),
             },
           ],
         )}`;
    }
    el.innerHTML = content;
    if (r) closeReplay = replayControls(el, r.transition, r.agents, animate);
    if (focus) moveFocus();
  }

  async function reset(
    nextSeed,
    focus = true,
    recordedMoves = [],
    nextMission = mission,
  ) {
    if (busy) return false;
    busy = true;
    el.setAttribute("aria-busy", "true");
    const previousControls = [
      ...el.querySelectorAll("button:enabled,select:enabled,input:enabled"),
      ...chapter.querySelectorAll("select:enabled"),
    ];
    previousControls.forEach((control) => {
      control.disabled = true;
    });
    message(
      recordedMoves.length
        ? "Восстанавливаем журнал решений…"
        : "Готовим поток запросов…",
    );
    try {
      const loaded = await request(
        recordedMoves.length ? "episode-replay" : "episode-preview",
        { seed: nextSeed, mission: nextMission, moves: recordedMoves },
      );
      const switching = mission !== nextMission;
      seed = nextSeed;
      mission = nextMission;
      initial = recordedMoves.length ? loaded.initial : loaded;
      history = recordedMoves.length ? loaded.history : [];
      viewing = -1;
      chapterHeader();
      draw(false, focus);
      if (focus) progressChanged(switching);
      return true;
    } catch (e) {
      message("Не удалось открыть эпизод. " + e.message, () =>
        reset(nextSeed, focus, recordedMoves, nextMission),
      );
      const selector = chapter.querySelector("select");
      if (selector) selector.value = mission;
      return false;
    } finally {
      previousControls.forEach((control) => {
        if (control.isConnected) control.disabled = false;
      });
      busy = false;
      el.removeAttribute("aria-busy");
    }
  }
  async function step(batch) {
    if (
      busy ||
      current()?.done ||
      !current()?.actions.some((a) => a.batch === batch)
    )
      return;
    busy = true;
    el.setAttribute("aria-busy", "true");
    el.querySelectorAll("button[data-ep-action]").forEach(
      (b) => (b.disabled = true),
    );
    message(
      history.length
        ? "Рассчитываем продолжение по выбранным вами ходам…"
        : "Воспроизводим ваш первый ход…",
    );
    try {
      const r = await request("episode-step", {
        mission,
        seed,
        moves: history.map((x) => x.transition.batch),
        batch,
      });
      history.push(r);
      viewing = -1;
      draw(true, true);
      if (r.preview.done) {
        const t = r.preview.totals;
        host.dispatchEvent(
          new CustomEvent("rl:result", {
            bubbles: true,
            detail: {
              ...host.rlSnapshot(),
              metrics: missionMetrics("lab", t),
              conclusion: `В миссии «${challenges[mission].title}» получено ${t.served} ответов. Опоздали ${t.misses}. Завершено фоновых примеров: ${t.work}.`,
            },
          }),
        );
      } else progressChanged();
    } catch (e) {
      message("Не удалось выполнить ход. " + e.message, () => step(batch));
      el.querySelectorAll("button[data-ep-action]").forEach(
        (b) => (b.disabled = false),
      );
    } finally {
      busy = false;
      el.removeAttribute("aria-busy");
    }
  }
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || busy) return;
    if (b.hasAttribute("data-ep-prepare")) {
      b.disabled = true;
      b.textContent = "Готовим симулятор. Можно играть дальше.";
      request("prepare", {}).then(
        () => {
          if (b.isConnected)
            b.parentElement.textContent = "Симулятор готов для всей партии.";
        },
        () => {
          b.disabled = false;
          b.textContent = "Не удалось загрузить. Повторить";
        },
      );
      return;
    }
    if (b.hasAttribute("data-ep-action")) {
      void step(Number(b.dataset.epAction));
      return;
    }
    if (b.hasAttribute("data-ep-reset")) {
      void reset(seed);
      return;
    }
    if (b.hasAttribute("data-ep-new")) {
      const n = new Uint32Array(1);
      crypto.getRandomValues(n);
      void reset(n[0] % 2147483647);
      return;
    }
    if (b.hasAttribute("data-ep-review")) {
      viewing = Number(b.dataset.epReview);
      draw(false, true);
      return;
    }
    if (b.hasAttribute("data-ep-return")) {
      viewing = -1;
      draw(false, true);
      return;
    }
    if (b.hasAttribute("data-ep-branch")) {
      history = history.slice(0, viewing);
      viewing = -1;
      draw(false, true);
      progressChanged();
    }
  });
  void reset(seed, false, actions);
}
