import { sheet } from "./ui.js?v=f6eaa61482c8";
import {
  Bandit,
  BanditGame,
  GridGame,
  fallRisk,
  Grid,
  moves,
  cols,
  rows,
  start,
  goal,
  winRates,
} from "./environments.mjs?v=f6eaa61482c8";
import { armDial, armKey, mountLongBandit } from "./long-bandit.js?v=f6eaa61482c8";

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

function trainingPage(el, mode) {
  const bandit = mode === "bandit";
  const policies = bandit ? banditPolicies : gridPolicies;
  const budget = bandit ? 100 : 10000;
  el.innerHTML = `<div class="ex-heading"><h2>Как агенты учатся с нуля</h2>
  <p>${bandit ? "Здесь автоматы сохраняют свои шансы на протяжении всех 100 попыток. Сравните, как два агента используют прошлые выигрыши для следующих решений." : "Прямая дорога к выходу проходит вдоль обрыва. Два агента учатся ходить по одному полю. Посмотрите, кто решит отойти от края."}</p></div>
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
  <div class="ex-step"><h3>Разобрать последний шаг</h3><div data-explain></div></div></article>`,
    )
    .join("")}</div>
  <div class="ex-legend">${bandit ? "Под столбцами — сколько раз агент выбрал автомат. Рамкой отмечен последний выбор." : "● Агент &nbsp; □ Старт &nbsp; ⚑ Выход &nbsp; ▧ Обрыв. Цветная линия показывает путь по лучшим оценкам со старта; при равенстве выбирается первая стрелка."}</div>
  <div data-verdict class="ex-verdict" aria-live="polite"></div>
  <div class="ex-settings"><h3>Обучение по шагам</h3>${bandit ? '<label class="ex-references"><input data-references type="checkbox"> Показать UCB1 и жадный выбор</label>' : ""}
  <form><div class="ex-fields">${field("seed", "Начальное число", 0, 2147483647, 1, 42)}${field("epsilon", "Разведка ε", 0, 1, 0.05, 0.1)}${bandit ? "" : field("gamma", "Дисконт γ", 0, 1, 0.05, 1)}</div><button type="submit">Начать заново</button><button type="button" data-single>Один шаг</button><button type="button" data-batch>+${format(budget)} шагов</button></form>
  <p>${bandit ? `Среда выдаёт выигрыш с вероятностями A — ${percent(winRates[0])}, B — ${percent(winRates[1])}, C — ${percent(winRates[2])}. Агенты этих чисел не видят. Для каждого автомата последовательность выплат одинакова у всех стратегий. ε влияет только на ε-жадный выбор.` : "При разведке агент случайно выбирает одно из четырёх направлений. Скорость обучения равна 0,2. Параметр γ задаёт вес будущей награды. Одно и то же начальное число позволяет повторить опыт."}</p></div>
  <a class="ex-next" href="${bandit ? "#bandit" : "#course"}">${bandit ? "Исследовать каналы связи в радиорубке" : "Перейти к урокам GPU"} →</a>`;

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
      if (el.closest("[hidden]") || document.hidden) {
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
const direction = ["вверх", "вправо", "вниз", "влево"];
const labels = {
  epsilon: "ε-жадная стратегия",
  reinforce: "REINFORCE",
  ucb: "UCB1",
  greedy: "Жадная стратегия",
};
const cellName = (cell) =>
  String.fromCharCode(65 + (cell % cols)) + (rows - Math.floor(cell / cols));
const scoreText = (n) => (n > 0 ? "+" + n : String(n).replace("-", "−"));
function gridFigure(game) {
  const d = game.result;
  const next = d ? d.player.next : game.state;
  const cells = Array.from({ length: rows * cols }, (_, cell) => {
    const cliff = cell > start && cell < goal;
    const tokens = d
      ? [
          ...(next === cell ? ["вы"] : []),
          ...d.replies.flatMap((r, i) =>
            r.next === cell ? [i === 0 ? "Q" : "S"] : [],
          ),
        ]
      : [];
    const label = cell === goal ? "В" : cell === start ? "С" : "";
    const action = [-cols, 1, cols, -1].indexOf(cell - game.state);
    const adjacent =
      !d && action >= 0 && Math.abs((cell % cols) - (game.state % cols)) <= 1;
    return `<span ${adjacent ? `data-cell-move="${action}"` : ""} class="turn-square${cliff ? " hazard" : ""}${cell === game.state ? " origin" : ""}${game.visits.includes(cell) ? " visited" : ""}">
      ${label ? `<small>${label}</small>` : ""}${cell === game.state ? '<i class="pawn"></i>' : ""}
      ${tokens.length ? `<b class="landing">${tokens.join("·")}</b>` : ""}</span>`;
  }).join("");
  return `<div class="turn-grid" role="img" aria-label="Поле восемь на четыре. Точка решения ${cellName(game.state)}, выход H1, обрыв от B1 до G1. ${d ? "Ваш ход ведёт в " + cellName(next) : ""}">
    <div class="turn-columns">${Array.from("ABCDEFGH", (s) => `<span>${s}</span>`).join("")}</div>
    <div class="turn-rows">${[4, 3, 2, 1].map((n) => `<span>${n}</span>`).join("")}</div><div class="turn-squares">${cells}</div></div>
    <p class="turn-key"><i class="key-pawn"></i>Точка решения <i class="key-goal">В</i>Выход <i class="key-cliff"></i>Обрыв</p>
    ${d ? '<small class="turn-key">Метки показывают клетки после хода. Q — Q-learning, S — SARSA.</small>' : ""}`;
}
function armEvidence(game, arm) {
  const pulls = game.history.filter((h) => h.action === arm);
  return { pulls, wins: pulls.filter((h) => h.reward).length };
}

function evidenceRows(game, canChoose) {
  return `<div class="practice-arms">${arms
    .map((letter, arm) => {
      const { pulls, wins } = armEvidence(game, arm);
      const text = `Автомат ${letter}. Выигрышей ${wins} из ${pulls.length} попыток`;
      const record = `<span class="arm-stats"><b>${pulls.length ? `${wins} из ${pulls.length}` : "Нет проб"}</b><span class="tape-dots" aria-hidden="true">${pulls.map((h) => `<i class="${h.reward ? "hit" : ""}"></i>`).join("")}</span></span>`;
      const content = canChoose
        ? armDial(letter, wins, pulls.length) + record + armKey(letter)
        : `<strong>${letter}</strong>${record}<span class="practice-ratio">${pulls.length ? percent(wins / pulls.length) : "—"}</span>`;
      return canChoose
        ? `<button type="button" class="practice-arm" data-player-choice="${arm}" aria-label="Выбрать: ${text}">${content}</button>`
        : `<div class="practice-arm" aria-label="${text}">${content}</div>`;
    })
    .join("")}</div>`;
}

function banditPractice(el) {
  let game = new BanditGame();
  function draw() {
    const r = game.result;
    let body;
    if (!r) {
      body = `<h2 tabindex="-1" data-turn-prompt>Какой автомат попробуете?</h2>
        <p>Стрелка показывает долю выигрышей. Под ней — сколько раз автомат принёс очко и сколько было попыток.</p>
        ${evidenceRows(game, true)}
        <small>Закрашенная точка — выигрыш, пустая — промах. Одна победа из двух и пять из десяти дадут одинаковые 50%. Какой оценке вы доверяете больше?</small>`;
    } else {
      const { wins, pulls } = armEvidence(game, r.action);
      const reward = r.rewards[r.action];
      const best = r.replies.find((reply) => reply.method === "greedy");
      const curious = r.replies.find((reply) => reply.method === "ucb");
      const leader = armEvidence(game, best.action);
      const other = armEvidence(game, curious.action);
      body = `<div data-player-reveal class="practice-result"><h2 tabindex="-1">${arms[r.action]} ${reward ? "принёс одно очко" : "дал ноль очков"}</h2>
        <p>У выбранного автомата было ${wins} выигрышей из ${pulls.length}. С вашим ходом стало ${wins + reward} из ${pulls.length + 1} (${percent((wins + reward) / (pulls.length + 1))}).</p></div>
        <div class="practice-rule"><h3>Как рассуждали два игрока</h3>
        <p><b>Довериться опыту.</b> Игрок выбрал ${arms[best.action]}: ${leader.wins} из ${leader.pulls.length}, ${equalBest(best.values).length > 1 ? "одна из лучших долей. При равенстве сработала жеребьёвка." : "самая высокая доля прошлых выигрышей."}</p>
        <p><b>Учесть нехватку данных.</b> Второй игрок ${best.action === curious.action ? "тоже выбрал" : "выбрал"} ${arms[curious.action]}. ${other.pulls.length ? `Он добавил к доле выигрышей бонус: чем меньше попыток, тем больше бонус. У ${arms[curious.action]} после ${other.pulls.length} попыток сумма оказалась самой высокой.` : "У этого автомата пока нет наблюдений, поэтому игрок решил его проверить."}</p></div>
        ${r.done ? `<p>За шесть ситуаций вы набрали <b>${game.score} из 6</b>. Перед выбором полезно сравнить две вещи: как часто автомат приносил очко и сколько попыток вы видели. В следующем опыте ваш ход меняет ещё и то, куда можно попасть завтра.</p><a class="ex-main-action turn-next" href="#horizon-basics">Следующий урок: путь к маяку →</a>` : '<button type="button" class="ex-main-action turn-next" data-player-next>Попробовать на новой истории →</button>'}
        ${sheet(
          "bandit-methods",
          "Все четыре стратегии",
          `<p>Первое правило называется жадным выбором, второе — UCB1. Все четыре стратегии получили одну историю до вашего хода.</p>
          ${r.replies.map((reply) => banditReply(reply, r.rewards)).join("")}
          <div class="turn-protocol"><h3>Исходные наблюдения и выплаты</h3>${evidenceRows(game, false)}
          <p>Выплаты на этом ходу: ${arms.map((arm, i) => arm + " " + scoreText(r.rewards[i])).join(" / ")}.</p>
          <p>Журнал собран политикой REINFORCE. Пары «автомат и выплата» в порядке попыток: ${game.history.map((h) => arms[h.action] + "·" + h.reward).join("　")}.</p></div>
          ${r.done ? `<p>Очки за все ситуации: ${r.replies.map((reply, i) => labels[reply.method] + " " + game.scores[i]).join(" · ")}.</p>` : ""}`,
          {
            symbol: "series",
            title: `Увидеть все четыре алгоритма и их расчёты`,
            wide: true,
          },
        )}
        ${r.done ? '<button type="button" class="practice-again" data-player-next>Пройти шесть ситуаций ещё раз</button>' : ""}`;
    }
    el.innerHTML = `<div class="turn-topline"><span>Ситуация ${game.index + 1} из ${game.rounds}</span><b>Очки · ${game.score}</b></div><div class="practice-decision ${r ? "revealed" : "ready"}">${body}</div>`;
    for (const button of el.querySelectorAll("[data-player-choice]"))
      button.onclick = () => {
        game.choose(Number(button.dataset.playerChoice));
        draw();

        const heading = el.querySelector("[data-player-reveal] h2");
        heading.focus({ preventScroll: true });
        heading.scrollIntoView({ block: "nearest" });
      };
    const next = el.querySelector("[data-player-next]");
    if (next)
      next.onclick = () => {
        if (r.done) game = new BanditGame();
        else game.next();
        draw();
        const heading = el.querySelector("[data-turn-prompt]");
        heading.focus({ preventScroll: true });
        heading.scrollIntoView({ block: "nearest" });
      };
  }
  draw();
}
function equalBest(values) {
  const best = Math.max(...values);
  return values.flatMap((v, i) => (v === best ? [i] : []));
}
function gridReply(reply) {
  const best = equalBest(reply.values);
  let reason;
  if (reply.explore)
    reason = `Сработала разведка с ε = 0,1. Агент случайно выбрал ${direction[reply.action]}, оценка хода ${format(reply.values[reply.action])}.`;
  else if (best.length > 1)
    reason = `У ходов ${best.map((i) => moves[i]).join(" и ")} одинаковый максимум Q (${format(reply.values[reply.action])}). Агент выбрал один из них случайно.`;
  else
    reason = `Для хода ${moves[reply.action]} оценка Q = ${format(reply.values[reply.action])} выше, чем для остальных направлений.`;
  return `<article class="judge-row"><div><b>${reply.method}</b><strong>${moves[reply.action]} ${direction[reply.action]}</strong></div><p>${reason} После хода — ${cellName(reply.next)}, награда ${scoreText(reply.reward)}. ${reply.done ? "Выход достигнут." : `Вероятность упасть следующим ходом при этой политике: ${format(100 * reply.nextFallRisk, 1)}%.`}</p>
    <div class="q-values"><p class="judge-numbers">${moves.map((m, i) => `<span>${m} ${format(reply.values[i])}</span>`).join("")}</p><p>${reply.method === "SARSA" ? "При обучении SARSA включала в цель оценку следующего реально выбранного хода, в том числе случайного." : "При обучении Q-learning включал в цель лучшую оценку следующей клетки. Поэтому на кратчайшем пути он может предпочитать ход рядом с обрывом."}</p></div></article>`;
}
function banditReply(reply, rewards) {
  const j = reply.action,
    best = equalBest(reply.values);
  let reason;
  if (reply.method === "reinforce")
    reason = `Выбор сделан по распределению вероятностей: ${arms.map((arm, i) => arm + " " + percent(reply.probabilities[i])).join(", ")}. Предыдущие выплаты меняли предпочтения политики.`;
  else if (reply.firstVisit)
    reason =
      "У этого автомата ещё нет наблюдений. UCB1 сначала пробует каждый автомат.";
  else if (reply.bonuses)
    reason = `Средняя выплата ${format(reply.values[j])} плюс бонус за неопределённость ${format(reply.bonuses[j])} дают ${format(reply.scores[j])} — наибольшую оценку UCB1.`;
  else if (reply.explore)
    reason = `Сработала разведка с ε = 0,1. Автомат ${arms[j]} выбран случайно среди трёх.`;
  else if (best.length > 1)
    reason = `У ${best.map((i) => arms[i]).join(", ")} одинаковый максимум средней выплаты (${format(reply.values[j])}). Разрешая ничью, агент случайно выбрал ${arms[j]}.`;
  else
    reason = `У автомата ${arms[j]} наибольшая средняя выплата в общем журнале — ${format(reply.values[j])}. ${reply.method === "epsilon" ? "На этом ходу разведка не сработала." : ""}`;
  let extra = "";
  if (reply.credit) {
    const d = reply.credit;
    extra = `<div class="credit-note"><p>Последняя попытка в журнале — ${arms[d.arm]}, выплата ${d.reward}. До неё средняя награда была ${format(d.baseline)}. Преимущество ${format(d.reward - d.baseline)} изменило вероятность ${arms[d.arm]} с ${format(100 * d.before, 1)}% до ${format(100 * d.after, 1)}%.</p></div>`;
  } else if (reply.scores) {
    extra = `<div class="ucb-note"><p class="judge-numbers">${arms.map((letter, i) => `<span>${letter}: ${format(reply.values[i])} + ${format(reply.bonuses[i])} = ${format(reply.scores[i])}</span>`).join("")}</p></div>`;
  }
  return `<article class="judge-row"><div><b>${labels[reply.method]}</b><strong>${arms[j]} <small>· ${scoreText(rewards[j])}</small></strong></div><p>${reason}</p>${extra}</article>`;
}

function gridPlayPage(el) {
  let game = new GridGame();
  function draw() {
    const r = game.result;
    const final = !!r?.player.done;
    const title = `Ход ${game.steps + Number(!r)} · ${cellName(game.state)}`;
    let panel,
      details = "";
    if (!r) {
      panel = `<div class="turn-input"><h2 tabindex="-1" data-turn-prompt>В какую сторону пойти?</h2>
        <div class="move-choices">${moves
          .map((icon, i) => {
            const risk = fallRisk(game.state, i, game.slips);
            const detail = risk
              ? `Срыв ${format(risk * 100, 1)}%`
              : "Без срыва";
            return `<button data-player-choice="${i}" aria-label="Пойти ${direction[i]}. ${detail}"><b>${icon}</b><small>${direction[i]}</small><small>${detail}</small></button>`;
          })
          .join(
            "",
          )}</div><small>Выберите направление или нажмите соседнюю клетку. После первого хода можно идти стрелками на клавиатуре.</small></div>`;
    } else {
      const answer = final
        ? "Вы достигли выхода"
        : r.player.reward === -100
          ? "Вы сорвались с края"
          : r.player.next === game.state
            ? "На пути граница поля"
            : `Вы переходите в ${cellName(r.player.next)}`;
      const agreement = r.replies
        .filter((a) => a.action === r.action)
        .map((a) => a.method);
      const lost =
        r.actual === r.action
          ? ""
          : `Из-за порыва команда «${direction[r.action]}» сменилась на «${direction[r.actual]}». `;
      panel = `<div class="turn-answer" data-player-reveal><h2 tabindex="-1">${answer}</h2>
        <p>${lost}Награда за ход ${scoreText(r.player.reward)}. ${agreement.length ? "Ваш выбор совпал с " + agreement.join(" и ") + "." : "Советники предложили другие ходы."}</p>
        ${final ? `<p>Шагов — ${game.steps}, падений — ${game.falls}. Кратчайший путь из A2 без порывов занимает 8 шагов.</p>` : ""}
        <button class="ex-main-action turn-next" data-player-next>${final ? "Новый маршрут" : "Следующий ход"}</button></div>`;
      details = `<div class="turn-ruling"><div><h3>Что выбрали агенты</h3><p>Та же клетка, тот же ход.</p></div><div>${r.replies.map(gridReply).join("")}</div></div>`;
    }
    el.innerHTML = `<div class="turn-topline"><span>${title}</span><b>Награда · ${format(game.score)}</b></div>
      <div class="cliff-rule">${game.steps === 0 || final ? `<button data-wind-game>${game.slips ? "Без порывов" : "Играть с порывами"}</button>` : ""}
      <span>${game.slips ? "В 10% случаев вместо вашей команды выбирается одно из четырёх направлений наугад. Рядом с краем даже движение вдоль обрыва может привести к падению." : "Вы управляете точно. У агентов каждый десятый ход в среднем случаен."}</span></div>
      <div class="turn-stage"><div class="turn-art">${gridFigure(game)}</div>
      <div class="turn-prompt"><p>Дойдите из A2 до выхода в H1. Шаг стоит один балл, падение стоит 100 и возвращает в A1.</p>${panel}</div></div>${details}
      ${sheet(
        "sarsa",
        "Почему SARSA уходит от края?",
        `<p>Q-learning оценивает ход по лучшему продолжению. SARSA использует фактически выбранное продолжение, в том числе случайные действия. Поэтому риск падения в следующих клетках может сделать длинный путь выгоднее.</p>
       <p>Агенты прошли по 10 000 шагов с одинаковым начальным числом ${game.seed}. У обоих вероятность разведки 10%. Советник смотрит из вашей клетки. Случайные действия агентов и ваши порывы разыгрываются отдельно.</p>
       <p>На краю при безопасной команде риск падения за один шаг — 10% × 1/4 = 2,5%. Штраф за одно падение намного дороже обхода.</p>`,
        { symbol: "book", title: `Почему SARSA может уйти от края?` },
      )}`;
  }
  function focus() {
    const title = el.querySelector(
      "[data-turn-prompt],[data-player-reveal] h2",
    );
    title.focus({ preventScroll: true });
    el.querySelector(".turn-stage").scrollIntoView({ block: "nearest" });
  }
  function move(action) {
    if (game.result?.player.done) return;
    if (game.result) game.next();
    game.choose(action);
    draw();
    focus();
  }
  el.onclick = (e) => {
    const choice = e.target.closest("[data-player-choice],[data-cell-move]");
    if (choice) {
      move(Number(choice.dataset.playerChoice ?? choice.dataset.cellMove));
      return;
    }
    if (e.target.closest("[data-wind-game]"))
      game = new GridGame(42, !game.slips);
    else if (e.target.closest("[data-player-next]")) {
      if (game.result.player.done)
        game = new GridGame(game.seed + 1, game.slips);
      else game.next();
    } else return;
    draw();
    focus();
  };
  el.onkeydown = (e) => {
    if (
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.repeat ||
      !e.target.closest(".turn-stage")
    )
      return;
    const a = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"].indexOf(
      e.key,
    );
    if (a < 0) return;
    e.preventDefault();
    move(a);
  };
  draw();
}

export function environmentPage(el, mode) {
  if (mode === "bandit") {
    el.innerHTML = `<div class="ex-heading"><h1>Три автомата</h1><p data-bandit-intro></p></div>
      <div class="turn-mode" role="group" aria-label="Длительность игры">
        <button data-bandit="short" aria-pressed="true">6 ситуаций</button>
        <button data-bandit="long" aria-pressed="false">20 ходов</button>
        <button data-bandit="learn" aria-pressed="false">Обучение</button>
      </div>
      <div data-turn-game></div><div data-long hidden></div><div hidden data-training-lab><div data-turn-training></div></div>`;
    const lab = el.querySelector("[data-training-lab]");
    const training = el.querySelector("[data-turn-training]");
    const short = el.querySelector("[data-turn-game]"),
      long = el.querySelector("[data-long]");
    function selectMode(selected) {
      lab.hidden = selected !== "learn";
      short.hidden = selected !== "short";
      long.hidden = selected !== "long";
      el.querySelector("[data-bandit-intro]").textContent = {
        short:
          "За выигрыш дают одно очко, за промах — ноль. В каждой из шести ситуаций одна попытка.",
        long: "Наблюдения накапливаются. Поймайте момент, когда сменится лучший автомат.",
        learn:
          "Сравните, как агенты ищут лучший автомат на одной последовательности выплат.",
      }[selected];
      for (const b of el.querySelectorAll("[data-bandit]"))
        b.setAttribute("aria-pressed", String(b.dataset.bandit === selected));
      if (!long.hidden && !long.childElementCount) mountLongBandit(long);
      if (!lab.hidden && !training.childElementCount)
        trainingPage(training, mode);
    }
    for (const b of el.querySelectorAll("[data-bandit]"))
      b.onclick = () => selectMode(b.dataset.bandit);
    selectMode("short");
    banditPractice(short);
    return;
  }
  el.innerHTML = `<a href="#home" class="ex-back">← Все среды</a>
    <div class="ex-heading"><h1>Тропа у обрыва</h1><p>Сначала решаете вы. Затем Q-learning и SARSA показывают, куда пошли бы из той же клетки и почему.</p></div>
    <div class="turn-mode" role="group" aria-label="Режим опыта"><button data-turn-mode="play" aria-pressed="true">Мой ход</button><button data-turn-mode="train" aria-pressed="false">Обучение агентов</button></div>
    <div data-turn-game></div><div data-turn-training hidden></div>`;
  const game = el.querySelector("[data-turn-game]"),
    training = el.querySelector("[data-turn-training]");
  gridPlayPage(game);
  for (const btn of el.querySelectorAll("[data-turn-mode]"))
    btn.onclick = () => {
      training.hidden = btn.dataset.turnMode !== "train";
      game.hidden = !training.hidden;
      if (!training.hidden && !training.childElementCount)
        trainingPage(training, mode);
      el.querySelectorAll("[data-turn-mode]").forEach((b) =>
        b.setAttribute("aria-pressed", String(b === btn)),
      );
    };
}
