import {
  Bandit,
  Grid,
  moves,
  cols,
  rows,
  start,
  goal,
  winRates,
} from "./environments.mjs";

const arms = ["A", "B", "C"];
const format = (v, d = 2) =>
  v.toLocaleString("ru-RU", { maximumFractionDigits: d });
const percent = (v) => format(100 * v, 0) + "%";
const banditPolicies = [
  [
    "ε-жадный выбор",
    "Оценивает выплату каждого автомата. Иногда пробует случайный автомат.",
  ],
  [
    "REINFORCE",
    "Учится выбирать действие напрямую. Награда выше ожидаемой повышает шанс повторить выбор.",
  ],
  ["UCB1", "Добавляет к оценке бонус за нехватку наблюдений."],
  ["Жадный выбор", "Пробует автомат с наибольшей текущей оценкой."],
];
const gridPolicies = [
  ["Q-learning", "Оценивает ход по лучшему возможному продолжению."],
  ["SARSA", "Учитывает ход, который агент действительно выбрал дальше."],
];

function field(name, label, min, max, step, value) {
  return `<label>${label}<input required type="number" name="${name}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
}

function drawBoard(canvas, agent, route, playback) {
  const box = canvas.getBoundingClientRect();
  if (!box.width) return;
  const w = Math.round(box.width),
    h = Math.round((w * rows) / cols),
    dpr = devicePixelRatio || 1;
  if (
    canvas.width !== Math.round(w * dpr) ||
    canvas.height !== Math.round(h * dpr)
  ) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cw = w / cols,
    ch = h / rows;
  const center = (s) => [
    ((s % cols) + 0.5) * cw,
    (Math.floor(s / cols) + 0.5) * ch,
  ];
  ctx.fillStyle = "#f1f0e9";
  ctx.fillRect(0, 0, w, h);
  for (let n = 0; n < cols * rows; n++) {
    const x = (n % cols) * cw,
      y = Math.floor(n / cols) * ch;
    if (n > start && n < goal) {
      ctx.fillStyle = "#efded0";
      ctx.fillRect(x, y, cw, ch);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, cw, ch);
      ctx.clip();
      ctx.beginPath();
      for (let j = -ch; j < cw; j += 7) {
        ctx.moveTo(x + j, y + ch);
        ctx.lineTo(x + j + ch, y);
      }
      ctx.strokeStyle = "#c39379";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
    ctx.strokeStyle = "#d6d7cd";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, cw, ch);
  }
  const trail = agent.steps ? [...route.path] : [];
  if (trail.length && route.status === "выход") trail.push(goal);
  const ink = agent.method === "SARSA" ? "#356554" : "#ac512e";
  if (trail.length > 1) {
    ctx.beginPath();
    trail.forEach((s, i) =>
      i ? ctx.lineTo(...center(s)) : ctx.moveTo(...center(s)),
    );
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(2, cw * 0.12);
    ctx.strokeStyle = ink;
    ctx.stroke();
  }
  const [sx, sy] = center(start),
    [gx, gy] = center(goal);
  ctx.strokeStyle = "#364e40";
  ctx.lineWidth = 2;
  ctx.strokeRect(sx - cw * 0.11, sy - cw * 0.11, cw * 0.22, cw * 0.22);
  ctx.fillStyle = "#223c30";
  ctx.beginPath();
  ctx.moveTo(gx - 5, gy - 8);
  ctx.lineTo(gx + 8, gy - 4);
  ctx.lineTo(gx - 5, gy + 1);
  ctx.fill();
  ctx.fillRect(gx - 6, gy - 8, 2, 17);
  const state =
    playback === null
      ? agent.state
      : (trail[Math.min(playback, trail.length - 1)] ?? start);
  const [ax, ay] = center(state);
  ctx.beginPath();
  ctx.arc(ax, ay, Math.max(4, cw * 0.15), 0, 2 * Math.PI);
  ctx.fillStyle = ink;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "white";
  ctx.stroke();
  canvas.setAttribute(
    "aria-label",
    `${agent.method}. Агент в клетке ${state + 1}. ${agent.steps ? "Жадный маршрут: " + route.status : "Старт внизу слева"}. Выход внизу справа.`,
  );
}

function gridDetails(agent, gamma) {
  const d = agent.last;
  if (!d) return "До первого шага все оценки действий равны нулю.";
  const next = d.done
    ? "Выход завершил эпизод."
    : agent.method === "SARSA"
      ? `Следующий выбранный ход ${moves[d.nextAction]} имеет Q = ${format(d.future)}.`
      : `Максимальная оценка в следующей клетке равна ${format(d.future)}.`;
  const actionValues = d.done
    ? ""
    : `<div class="ex-action-values">${moves.map((m, i) => `<span>${m} ${format(d.nextValues[i])}</span>`).join("")}</div>`;
  return `Из клетки ${d.state + 1} агент выбрал ${moves[d.action]}${d.explore ? " при разведке" : ""} и получил ${d.reward}. ${next}${actionValues}<div class="ex-formula">Цель = ${d.reward} + ${format(gamma)} × ${format(d.future)} = ${format(d.target)}<br>Q ← ${format(d.old)} + 0,2 × (${format(d.target)} − ${format(d.old)}) = ${format(d.updated)}</div>`;
}

function banditDetails(agent) {
  const d = agent.last;
  if (agent.method === "reinforce") {
    if (!d) return "До первой попытки все три действия равновероятны.";
    const pi = d.probabilities[d.action],
      next = agent.probabilities()[d.action];
    return `Агент выбрал автомат ${arms[d.action]} с вероятностью ${percent(pi)}. Средняя награда до этой попытки составляла ${format(d.baseline)}. Отклонение от неё определяет знак обновления.<div class="ex-formula">Преимущество A = ${d.reward} − ${format(d.baseline)} = ${format(d.advantage)}<br>Δ предпочтения = 0,15 × A × (1 − ${format(pi)}) = ${format(0.15 * d.advantage * (1 - pi), 3)}<br>Вероятность после softmax: ${format(100 * pi, 1)}% → ${format(100 * next, 1)}%</div>`;
  }
  if (!d) return "Каждая оценка равна нулю, пока агент не получил опыт.";
  const reason = d.firstVisit
    ? "UCB1 проверяет каждый автомат хотя бы один раз."
    : d.bonuses
      ? `Бонус UCB1 равен ${format(d.bonuses[d.action])}. Сумма оценки и бонуса равна ${format(d.scores[d.action])} — это максимум среди трёх действий.`
      : d.explore
        ? "Сработала разведка. Агент выбрал автомат случайно."
        : "Агент выбрал автомат с максимальной оценкой. При равенстве оценок выбор случайный.";
  return `${reason} Выплата автомата ${arms[d.action]} равна ${d.reward}.<div class="ex-formula">Q ← ${format(d.before)} + (${d.reward} − ${format(d.before)}) / ${agent.counts[d.action]} = ${format(agent.values[d.action])}</div>`;
}

export function environmentPage(el, mode) {
  const bandit = mode === "bandit";
  const policies = bandit ? banditPolicies : gridPolicies;
  const budget = bandit ? 100 : 10000;
  el.innerHTML = `<a href="#home" class="ex-back">← Все среды</a>
  <div class="ex-heading"><h1>${bandit ? "Три автомата" : "Тропа у обрыва"}</h1>
  <p>${bandit ? "Как найти самый щедрый автомат? Сравните агента, который оценивает выплаты, и агента, который учит вероятности действий. У каждого 100 попыток." : "Прямая дорога к выходу проходит вдоль обрыва. Два агента учатся ходить по одному полю. Посмотрите, кто решит отойти от края."}</p></div>
  <div class="ex-action"><button type="button" class="ex-main-action" data-primary></button><span data-progress></span></div>
  <div class="ex-facts"><span>${bandit ? "Выигрыш <b>+1</b>" : "Обычный шаг <b>−1</b>"}</span><span>${bandit ? "Пустая попытка <b>0</b>" : "Падение <b>−100</b>"}</span><span>${bandit ? "У каждого агента свой опыт" : "Падение возвращает на старт"}</span></div>
  <div class="ex-boards ${bandit ? "ex-boards-bandit" : ""}">${policies
    .map(
      (
        [name, desc],
        i,
      ) => `<article class="ex-board" ${bandit && i > 1 ? "hidden" : ""}><div class="ex-card-head"><h2>${name}</h2><p>${desc}</p></div>
  ${bandit ? `<div class="ex-plot-title">${i === 1 ? "Вероятность выбора" : "Оценка шанса выигрыша"}</div><div class="ex-arm-chamber" data-arms></div>` : '<canvas class="ex-map" role="img"></canvas>'}
  <div class="ex-stat" data-stat></div>
  <details class="ex-step"><summary>Разобрать последний шаг</summary><div data-explain></div></details></article>`,
    )
    .join("")}</div>
  <div class="ex-legend">${bandit ? "Под столбцами — сколько раз агент выбрал автомат. Рамкой отмечен последний выбор." : "● Агент &nbsp; □ Старт &nbsp; ⚑ Выход &nbsp; ▧ Обрыв. Цветная линия показывает путь по лучшим оценкам со старта; при равенстве выбирается первая стрелка."}</div>
  <div data-verdict class="ex-verdict" aria-live="polite"></div>
  <details class="ex-settings"><summary>Изменить опыт и пройти по шагам</summary>
  ${bandit ? '<label class="ex-references"><input data-references type="checkbox"> Показать UCB1 и жадный выбор</label>' : ""}
  <form><div class="ex-fields">${field("seed", "Seed", 0, 2147483647, 1, 42)}${field("epsilon", "Доля случайных ходов ε", 0, 1, 0.05, 0.1)}${bandit ? "" : field("gamma", "Дисконт γ", 0, 1, 0.05, 1)}</div><button type="submit">Начать заново</button><button type="button" data-single>Один шаг</button><button type="button" data-batch>+${format(budget)} шагов</button></form>
  <p>${bandit ? `Среда выдаёт выигрыш с вероятностями A — ${percent(winRates[0])}, B — ${percent(winRates[1])}, C — ${percent(winRates[2])}. Агенты этих чисел не видят. Для каждого автомата последовательность выплат одинакова у всех стратегий. ε влияет только на ε-жадный выбор.` : "При разведке агент случайно выбирает одно из четырёх направлений. Скорость обучения равна 0,2. Параметр γ задаёт вес будущей награды. Одинаковый seed позволяет повторить опыт."}</p></details>
  <a class="ex-next" href="${bandit ? "#grid" : "#course"}">${bandit ? "Перейти к тропе у обрыва" : "Перейти к урокам GPU"} →</a>`;

  const primary = el.querySelector("[data-primary]"),
    progress = el.querySelector("[data-progress]");
  const boards = [...el.querySelectorAll(".ex-board")];
  const form = el.querySelector("form"),
    verdict = el.querySelector("[data-verdict]");
  let agents,
    epsilon,
    gamma,
    frame = 0,
    modePlaying = "",
    end = 0,
    playback = null,
    initialSeed;
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    modePlaying = "";
    form.querySelectorAll("input,button").forEach((v) => (v.disabled = false));
  }
  function handleSettings() {
    initialSeed = Number(form.elements.seed.value);
    epsilon = Number(form.elements.epsilon.value);
    gamma = Number(form.elements.gamma?.value ?? 1);
    agents = bandit
      ? ["epsilon", "reinforce", "ucb", "greedy"].map(
          (m) => new Bandit(initialSeed, m),
        )
      : policies.map(([m]) => new Grid(m, initialSeed));
    stop();
    playback = null;
    end = budget;
    verdict.textContent = "";
    render();
  }
  function step() {
    agents.forEach((a) => a.step(epsilon, gamma));
  }
  function outcome() {
    if (bandit) {
      const best = Math.max(
        ...agents.filter((_, i) => !boards[i].hidden).map((a) => a.total),
      );
      const winners = policies
        .filter((_, i) => !boards[i].hidden && agents[i].total === best)
        .map(([m]) => m)
        .join(" и ");
      return `На этом потоке больше всего награды у ${winners}: ${best} за ${format(agents[0].steps)} попыток. Смените seed, чтобы проверить, повторится ли результат.`;
    }
    return `За ${format(agents[0].steps)} шагов Q-learning упал ${agents[0].falls} раз, SARSA — ${agents[1].falls}. У Q-learning будущее оценивается по лучшему ходу. SARSA учитывает и случайные шаги: рядом с обрывом они могут стоить 100 единиц.`;
  }
  function render() {
    const n = agents[0].steps;
    primary.textContent = modePlaying
      ? "Пауза"
      : !n
        ? bandit
          ? "Запустить 100 попыток"
          : "Обучить двух агентов"
        : n < end
          ? "Продолжить опыт"
          : bandit
            ? "Ещё 100 попыток"
            : "Показать маршруты";
    progress.textContent = n
      ? `${bandit ? "Попыток" : "Шагов"} у каждого агента: ${format(n)}`
      : "Старт с нулевыми оценками";
    boards.forEach((board, i) => {
      if (board.hidden) return;
      const a = agents[i];
      if (bandit) {
        board.querySelector("[data-arms]").innerHTML = arms
          .map((letter, j) => {
            const gradient = a.method === "reinforce";
            const known = gradient || a.counts[j] > 0;
            const value = gradient ? a.probabilities()[j] : a.values[j];
            return `<div class="ex-arm ${a.last?.action === j ? "ex-arm-selected" : ""}"><small>${known ? percent(value) : "—"}</small><div class="ex-tube"><i style="height:${100 * value}%"></i></div><b>${letter}</b><span>${format(a.counts[j])}</span></div>`;
          })
          .join("");
        board.querySelector("[data-stat]").innerHTML =
          `<b>${format(a.total)}</b><span>суммарная награда</span>`;
      } else {
        const route = a.greedyPath();
        drawBoard(board.querySelector("canvas"), a, route, playback);
        board.querySelector("[data-stat]").innerHTML =
          `<div><b>${format(a.falls)}</b><span>падений</span></div><div><b>${format(a.episodes)}</b><span>выходов</span></div>`;
      }
      board.querySelector("[data-explain]").innerHTML = bandit
        ? banditDetails(a)
        : gridDetails(a, gamma);
    });
  }
  function play() {
    if (modePlaying) {
      stop();
      render();
      return;
    }
    const from = agents[0].steps;
    modePlaying = !bandit && from >= end ? "route" : "train";
    if (modePlaying === "train" && from >= end) end += budget;

    const began = performance.now(),
      duration = matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 0
        : bandit
          ? 2200
          : 3200;
    const pathLength = bandit
      ? 0
      : Math.max(...agents.map((a) => a.greedyPath().path.length));
    const routeFrom = playback !== null && playback < pathLength ? playback : 0;
    playback = modePlaying === "route" ? routeFrom : null;
    if (modePlaying === "train") verdict.textContent = "";
    form.querySelectorAll("input,button").forEach((v) => (v.disabled = true));
    let lastPaint = -Infinity;
    function tick(now) {
      if (el.hidden || document.hidden) {
        stop();
        render();
        return;
      }
      if (now - lastPaint < 65) {
        frame = requestAnimationFrame(tick);
        return;
      }
      lastPaint = now;
      const t = duration ? Math.min(1, (now - began) / duration) : 1;
      if (modePlaying === "train") {
        const target = from + Math.floor((end - from) * t * t);
        while (agents[0].steps < target) step();
      } else playback = routeFrom + Math.floor(t * (pathLength - routeFrom));
      if (t >= 1) {
        stop();
        verdict.textContent = outcome();
      } else frame = requestAnimationFrame(tick);
      render();
    }
    render();
    frame = requestAnimationFrame(tick);
  }
  if (bandit)
    el.querySelector("[data-references]").onchange = (event) => {
      boards.slice(2).forEach((b) => (b.hidden = !event.target.checked));
      if (verdict.textContent) verdict.textContent = outcome();
      render();
    };
  primary.onclick = play;
  form.onsubmit = (e) => {
    e.preventDefault();
    handleSettings();
  };
  function manual(count) {
    if (!form.reportValidity()) return;
    if (
      Number(form.elements.seed.value) !== initialSeed ||
      Number(form.elements.epsilon.value) !== epsilon ||
      (!bandit && Number(form.elements.gamma.value) !== gamma)
    )
      form.requestSubmit();
    playback = null;
    for (let i = 0; i < count; i++) step();
    if (agents[0].steps >= end) {
      end = agents[0].steps;
      verdict.textContent = outcome();
    }
    render();
  }
  el.querySelector("[data-single]").onclick = () => manual(1);
  el.querySelector("[data-batch]").onclick = () => manual(budget);
  if (!bandit && typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => {
      if (!el.hidden) render();
    }).observe(el.querySelector(".ex-boards"));
  }
  handleSettings();
}
