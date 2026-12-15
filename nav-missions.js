import { panelTabs, sheet, icon } from "./ui.js?v=f6eaa61482c8";
import {
  Expedition,
  navigationStudyData,
  GRID_W,
  GRID_H,
  ports,
  chart,
  distances,
  gridOffset,
  gridScenarios,
  seaScenarios,
  convoyDays,
  highWater,
  fastestRoute,
} from "./nav-model.mjs?v=f6eaa61482c8";
import { missionMetrics } from "./challenge.mjs?v=f6eaa61482c8";

const names = {
  exact: "Обратное планирование",
  offline: "Fitted Q по журналу",
  contracts: "Оба контракта",
  schedule: "План без срывов",
};
const fmt = (n, d = 1) =>
  Number(n).toLocaleString("ru-RU", { maximumFractionDigits: d });
const coord = (p) =>
  String.fromCharCode(65 + (p % GRID_W)) + (1 + Math.floor(p / GRID_W));
const weather = (s) => (s.gust ? "Сильный ветер" : "Тихий ветер");
const label = (d, a) => d.names[a];
const eventText = {
  walk: "Переход пройден.",
  rest: "Вы переждали один шаг. Положение и снаряжение сохранились.",
  key: "На станции взяли лебёдку. Теперь доступен мост, а при срыве регистратор останется с вами.",
  find: "Регистратор у вас. Доставьте его в лагерь.",
  return: "Регистратор доставлен в лагерь!",
  lost: "Порыв сорвал переход. Регистратор потерян и снова находится у станции.",
  slip: "Порыв остановил переход. Вы остались на прежнем берегу.",
  sail: "Переход завершён.",
  delay: "Из-за волнения судно вернулось в тот же порт. Топливо израсходовано.",
  fuel: "Бак заполнен.",
  load: "Контракт принят. Трюм занят до доставки.",
  deliver: "Груз сдан в срок.",
  late: "Груз сдан после срока за 40% тарифа с округлением вниз.",
  local: "Выполнены портовые работы.",
  tow: "Буксир вернул судно в Гавань.",
};

function pencil(ctx, x, y, r, color) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}
function rounded(ctx, x, y, w, h, r, color) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = color;
  ctx.fill();
}
function board(canvas, game, showPlan) {
  const d = game.domain,
    g = d.kind === "grid",
    s = d.decode(game.state);
  const { width, height: h } = canvas.getBoundingClientRect();
  if (!width || !h) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(h * dpr);
  const c = canvas.getContext("2d");
  c.scale(dpr, dpr);
  c.fillStyle = g ? "#e9ecdf" : "#dceae3";
  c.fillRect(0, 0, width, h);
  c.textAlign = "center";
  c.textBaseline = "middle";
  if (g) {
    const gap = 2,
      margin = 18,
      cw = (width - 2 * margin) / GRID_W,
      ch = (h - 2 * margin) / GRID_H;
    const center = (pos) => [
      margin + ((pos % GRID_W) + 0.5) * cw,
      margin + (Math.floor(pos / GRID_W) + 0.5) * ch,
    ];
    const map = d.map;
    c.font = "11px Golos, sans-serif";
    c.fillStyle = "#4a5947";
    for (let i = 0; i < GRID_W; i++)
      c.fillText(String.fromCharCode(65 + i), center(i)[0], 10);
    for (let i = 0; i < GRID_H; i++)
      c.fillText(i + 1, 9, center(i * GRID_W)[1]);
    const neighbors = game.done
      ? []
      : d
          .options(game.state)
          .filter((a) => a !== 4)
          .map((a) => s.pos + gridOffset[a]);
    canvas.onclick = (e) => {
      const bounds = canvas.getBoundingClientRect();
      const xx = Math.floor((e.clientX - bounds.left - margin) / cw),
        yy = Math.floor((e.clientY - bounds.top - margin) / ch);
      if (xx < 0 || xx >= GRID_W || yy < 0 || yy >= GRID_H) return;
      const offset = xx + yy * GRID_W - s.pos;
      const a = gridOffset.indexOf(offset);
      if (a >= 0 && neighbors.includes(s.pos + offset))
        canvas
          .closest(".nm")
          .querySelector('[data-nav-action="' + a + '"]')
          ?.click();
    };
    for (let i = 0; i < GRID_W * GRID_H; i++) {
      const [x, y] = center(i),
        bad = map.rocks.has(i),
        ford = i === map.ford,
        gate = i === map.bridge;
      rounded(
        c,
        x - cw / 2 + gap / 2,
        y - ch / 2 + gap / 2,
        cw - gap,
        ch - gap,
        3,
        bad ? "#6c796a" : ford ? "#e6b692" : gate ? "#c2af8c" : "#f5f4e9",
      );
      if (neighbors.includes(i)) {
        c.strokeStyle = "#657e61";
        c.lineWidth = 1.5;
        c.strokeRect(x - cw / 2 + 2, y - ch / 2 + 2, cw - 4, ch - 4);
      }
      if (bad) {
        c.strokeStyle = "#869382";
        for (let k = 1; k < 5; k++) {
          c.beginPath();
          c.moveTo(x - cw * 0.45, y - ch * 0.4 + k * ch * 0.14);
          c.lineTo(x + cw * 0.42, y - ch * 0.32 + k * ch * 0.14);
          c.stroke();
        }
      }
      if (showPlan && !bad && !game.done) {
        const id = (game.state & 1) + 2 * (i + GRID_W * (s.key + 2 * s.box));
        const a = game.plans[0].scores(id, game.left);
        if (a.length) {
          const b = a.reduce((l, r) => (r.value > l.value ? r : l));
          c.fillStyle = "#7d9180";
          c.font = Math.round(cw * 0.28) + "px sans-serif";
          c.fillText(["↑", "→", "↓", "←", "·"][b.a], x, y);
        }
      }
      const marks = [
        [map.camp, "Л"],
        [map.cache, "Лб"],
        [map.target, "Р"],
        [map.ford, "Б"],
        [map.bridge, "М"],
      ];
      const mark = marks.find(([p]) => i === p);
      if (mark && !(i === map.cache && s.key) && !(i === map.target && s.box)) {
        c.fillStyle = "#304436";
        c.font = "600 " + Math.max(11, Math.round(cw * 0.3)) + "px sans-serif";
        c.fillText(mark[1], x, y);
      }
    }
    c.strokeStyle = "#a65c3a";
    c.lineWidth = Math.max(2, cw * 0.055);
    c.lineJoin = "round";
    c.beginPath();
    const trail = game.history.map((v) => d.decode(v.id).pos).concat(s.pos);
    trail.forEach((v, i) => {
      const [x, y] = center(v);
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    });
    c.stroke();
    const [x, y] = center(s.pos);
    pencil(c, x, y, cw * 0.17, "#aa5433");
    pencil(c, x, y, cw * 0.075, "#fff8df");
  } else {
    const xy = chart.map(([x, y]) => [x * width, y * h]);
    // Bathymetric contours, then the routes and their fuel cost.
    c.strokeStyle = "#bed1c4";
    c.lineWidth = 1;
    for (let k = 0; k < 8; k++) {
      c.beginPath();
      for (let x = 0; x <= width; x += 4) {
        const y =
          h * (0.12 + k * 0.125) +
          Math.sin((x / width) * 8 + k * 0.7) * h * 0.065;
        if (x) c.lineTo(x, y);
        else c.moveTo(0, y);
      }
      c.stroke();
    }

    for (let i = 0; i < xy.length; i++) {
      const [x, y] = xy[i],
        radius = Math.max(14, width * 0.045);
      for (const [scale, color] of [
        [1.38, "#c8d8c6"],
        [1.13, "#b6c4a4"],
        [0.92, "#d4d7b4"],
      ]) {
        c.fillStyle = color;
        c.beginPath();
        for (let j = 0; j <= 32; j++) {
          const theta = (j * Math.PI) / 16,
            r =
              radius *
              scale *
              (0.95 +
                0.13 * Math.cos(3 * theta + i) +
                0.09 * Math.sin(5 * theta + 2 * i));
          const px = x + r * Math.cos(theta),
            py = y + r * 0.69 * Math.sin(theta);
          if (j) c.lineTo(px, py);
          else c.moveTo(px, py);
        }
        c.fill();
      }
    }
    canvas.onclick = (e) => {
      if (game.done) return;
      const box = canvas.getBoundingClientRect(),
        x = e.clientX - box.left,
        y = e.clientY - box.top;
      const port = xy.findIndex(([px, py]) => Math.hypot(px - x, py - y) < 20);
      if (port >= 0)
        canvas
          .closest(".nm")
          .querySelector('[data-nav-action="' + port + '"]')
          ?.click();
    };
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++) {
        const [x, y] = xy[i],
          [xx, yy] = xy[j];
        c.strokeStyle = i === s.port || j === s.port ? "#678678" : "#aabbb0";
        c.lineWidth = 1.5;
        c.setLineDash([4, 3]);
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(xx, yy);
        c.stroke();
        c.setLineDash([]);
        const t = i === 0 && j === 2 ? 0.35 : i === 1 && j === 3 ? 0.64 : 0.5;
        const mx = x + (xx - x) * t,
          my = y + (yy - y) * t;
        rounded(c, mx - 8, my - 8, 16, 16, 5, "#f1f0df");
        c.fillStyle = "#374c3f";
        c.font = "11px sans-serif";
        c.fillText(distances[i][j], mx, my);
      }
    const route = game.history.map((v) => d.decode(v.id).port).concat(s.port);
    c.beginPath();
    route.forEach((p, i) => {
      if (i) c.lineTo(...xy[p]);
      else c.moveTo(...xy[p]);
    });
    c.lineWidth = 3;
    c.strokeStyle = "#ad6747";
    c.stroke();
    xy.forEach(([x, y], i) => {
      pencil(c, x, y, 10, i === s.port ? "#ad5636" : "#66816e");
      pencil(c, x, y, 5, "#f8f3e3");
      c.font = "600 " + (width < 360 ? 11 : 13) + "px sans-serif";
      const tw = c.measureText(ports[i]).width;
      rounded(c, x - tw / 2 - 3, y + 13, tw + 6, 18, 3, "#f4f2e7");
      c.fillStyle = "#293d30";
      c.fillText(ports[i], x, y + 22);
    });
  }
}

function stateText(game) {
  const d = game.domain,
    s = d.decode(game.state);
  if (d.kind === "grid") {
    return [
      [coord(s.pos), "ваша клетка"],
      [s.key ? "Есть" : "Нет", "лебёдка"],
      [s.box ? "У вас" : "На станции", "регистратор"],
    ];
  }
  return [
    [ports[s.port], "ваш порт"],
    [s.fuel + " / 6", "топливо"],
    [s.hold ? d.contracts[s.hold - 1].name : "Свободен", "трюм"],
  ];
}

function brief(game) {
  const d = game.domain;
  if (d.kind === "grid")
    return `Заберите регистратор в ${coord(d.map.target)} и вернитесь в ${coord(d.map.camp)}. В запасе ${d.days} шагов. Брод короче, но опасен. Лебёдка в ${coord(d.map.cache)} открывает мост и защищает груз.`;
  return `Доставьте два груза. На весь рейс ${d.days} дней. Сначала возьмите груз в порту, затем отправляйтесь в пункт назначения. Числа на карте показывают расход топлива.`;
}

function conditions(game) {
  const d = game.domain;
  const day = d.days - game.left + 1;
  if (game.done) return "";
  if (d.scenario === "flood") {
    const water = highWater(day);
    return `<p class="nm-calendar">${water ? "Вода поднялась. Без лебёдки риск срыва от 72 до 90%." : day < 9 ? "Вода поднимется на девятом шаге." : "Вода спала. Риск снова обычный."} Паводок длится с 9-го по 16-й шаг. Ожидание стоит один шаг.</p>`;
  }
  if (d.scenario === "convoy") {
    const upcoming = convoyDays.find((n) => n > day);
    return `<p class="nm-calendar">${convoyDays.includes(day) ? "Сегодня конвой. Любой переход без риска." : upcoming ? `Следующий конвой в день ${upcoming}. С ним любой переход безопасен.` : "Все конвои ушли. Оценивайте риск каждого перехода."} Погрузка и заправка занимают по дню.</p>`;
  }
  return "";
}

function navigatorHint(game) {
  if (game.done) return "";
  const d = game.domain,
    s = d.decode(game.state);
  if (d.kind === "grid") {
    if (s.box)
      return `Груз у вас. Возвращайтесь в лагерь ${coord(d.map.camp)}.${s.key ? "" : " При срыве на броде придётся снова идти за грузом."}`;
    return s.key
      ? `Мост в ${coord(d.map.bridge)} открыт. Ваша цель — ${coord(d.map.target)}.`
      : `К регистратору в ${coord(d.map.target)} можно пройти через брод ${coord(d.map.ford)} или взять лебёдку в ${coord(d.map.cache)}.`;
  }
  if (!s.fuel && s.port > 1)
    return "В баке пусто. Буксир вернёт вас в Гавань, груз сохранится.";
  if (s.hold) {
    const c = d.contracts[s.hold - 1],
      day = d.days - game.left + 1;
    return `Везите груз в порт «${ports[c.to]}». ${day > c.deadline ? "Срок прошёл, оплата снижена до " + Math.floor(c.fee * 0.4) + "." : "Полный тариф до конца дня " + c.deadline + "."}`;
  }
  if (s.done === 3)
    return "Оба груза сданы. Остаток смены можно потратить на портовые заказы.";
  if (d.options(game.state).some((a) => a === 5 || a === 6))
    return "На причале есть груз. Нажмите «Взять», иначе уйдёте с пустым трюмом.";
  return "Трюм пуст. Заберите груз в порту отправления, указанном под картой.";
}

function itinerary(game) {
  if (game.done) return "";
  const path = fastestRoute(game.domain, game.state);
  if (!path?.length) return "";
  return `<div class="nm-plan"><h3>Успеваю ли я закончить?</h3><p>Осталось ходов — ${game.left}. Кратчайший путь без срывов занимает ${path.length}. ${path.length > game.left ? "Времени на всю задачу уже не хватит." : `Запас на задержки — ${game.left - path.length}.`}</p>
    <p>Если повезёт, можно пройти так. ${path.map((a) => game.domain.names[a]).join(" → ")}.</p>
    <small>Здесь учитываются снаряжение, груз и топливо. Маршрут минимизирует число действий. Погода, тариф и штрафы могут изменить лучший ход по баллам.</small></div>`;
}

function instruments(game) {
  const d = game.domain,
    s = d.decode(game.state);
  if (d.kind === "grid")
    return `<div class="nm-legend"><span>Л · лагерь</span><span>Лб · лебёдка</span><span>Р · регистратор</span><span>М · мост</span><span>Б · брод</span></div>`;
  return `<div class="nm-contracts">${d.contracts.map((c, i) => `<div><b>${c.name}</b><span>${ports[c.from]} → ${ports[c.to]} · до дня ${c.deadline}</span><strong>${s.done & (1 << i) ? "Доставлен" : s.hold === i + 1 ? "На борту" : "Тариф " + c.fee}</strong></div>`).join("")}</div>`;
}
function actionHint(game, a) {
  const { domain: d, state: id, left } = game,
    s = d.decode(id);
  const risk = probFailure(d, id, a, left);
  if (d.kind === "grid") {
    if (a === 4) return "−1 балл";
    const dest = s.pos + gridOffset[a];
    const label =
      dest === d.map.target && !s.box
        ? " · взять груз"
        : dest === d.map.cache && !s.key
          ? " · лебёдка"
          : dest === d.map.camp && s.box
            ? " · финиш"
            : "";
    return coord(dest) + label + (risk ? ` · срыв ${fmt(100 * risk, 1)}%` : "");
  }
  if (a < 4) {
    const fuel = s.fuel - distances[s.port][a];
    const delivery = s.hold && d.contracts[s.hold - 1].to === a;
    return `Бак ${s.fuel} → ${fuel} · риск ${fmt(100 * risk, 0)}%${delivery ? " · сдача" : ""}`;
  }
  return a === 4
    ? "Бак до 6 · −" + (s.port === 0 ? 3 : 4)
    : a === 7
      ? "+1 балл"
      : a === 8
        ? "−8 баллов"
        : "−1 балл · → " + ports[d.contracts[a - 5].to];
}
function loggedValue(estimate) {
  if (!Number.isFinite(estimate.value)) return "нет наблюдений";
  return (
    fmt(estimate.value) +
    (estimate.support === undefined ? "" : ` · n=${estimate.support}`)
  );
}
function decision(game, rec) {
  const d = game.domain,
    opts = rec.scores[0];
  const best = Math.max(...opts.map((x) => x.value)),
    chosen = opts.find((x) => x.a === rec.a).value;
  const observed = eventText[rec.b.event];
  return `<div class="nm-result" data-nav-result>
  <div class="nm-result-head"><h3>Разбор хода ${d.days - rec.left + 1}</h3><span>${rec.earned >= 0 ? "+" : ""}${rec.earned} балл.</span></div><p>${observed}</p>
  <div class="nm-policies">${game.methods
    .map((m, i) => {
      const a = rec.picks[i],
        estimate = rec.scores[i].find((x) => x.a === a),
        score = estimate.value,
        alt = rec.alternatives[i];
      const p = probFailure(d, rec.id, a, rec.left);
      return `<div><b>${names[m]}</b><strong>${label(d, a)}</strong><small>${m === "contracts" ? "Шанс сдать оба груза " + fmt(100 * estimate.chance, 0) + "% · " : ""}${Number.isFinite(score) ? "Q = " + fmt(score) : "Первый допустимый ход: данных нет"} · риск срыва по карте ${fmt(100 * p, 0)}%${m === "offline" && estimate.support ? `<br>В журнале ${estimate.support} наблюдений этого хода ${estimate.pooled ? "за дни с одинаковыми тарифами и риском" : "при том же остатке времени"}.` : ""}</small><span>На этом порыве: ${eventText[alt.event]}</span></div>`;
    })
    .join("")}</div>
  <p class="nm-gap">Цена отклонения от оптимального хода по модели: <b>${fmt(best - chosen)} балл.</b> Это разность ожидаемых итогов Q до раскрытия погоды. В конкретной попытке может повезти даже рискованному решению.</p>
  <div class="nm-values"><div class="nm-scroll" tabindex="0"><table><thead><tr><th>Ход</th>${game.methods.map((m) => `<th>${names[m]}</th>`).join("")}</tr></thead><tbody>${opts.map((row) => `<tr><th>${label(d, row.a)}${row.a === rec.a ? " · вы" : ""}</th>${rec.scores.map((list) => `<td>${loggedValue(list.find((x) => x.a === row.a))}</td>`).join("")}</tr>`).join("")}</tbody></table></div></div>
 </div>`;
}
function probFailure(d, id, a, left) {
  return d
    .transitions(id, a, left)
    .filter((b) => ["slip", "lost", "delay"].includes(b.event))
    .reduce((n, b) => n + b.p, 0);
}
function bench(game, study) {
  return `<div class="nm-scroll" tabindex="0"><table><caption>32 отдельных потока погоды на той же карте и с теми же правилами</caption><thead><tr><th>Политика</th><th>Средний итог</th><th>Мин. … макс.</th><th>Успехи¹</th></tr></thead><tbody>${study
    .map(
      (r) =>
        `<tr><th>${names[r.method]}</th><td>${fmt(r.mean)}</td><td>${r.min} … ${r.max}</td><td>${r.wins} / ${r.count}</td></tr>`,
    )
    .join(
      "",
    )}</tbody></table></div><small>¹ ${game.route === "grid" ? "Доставка регистратора в лагерь." : "Доставка обоих грузов до конца смены, включая доставку по сниженному тарифу."} Средний балл учитывает также расходы и сроки. Погода открывается политикам по мере хода времени.</small>`;
}
function protocol(game) {
  const fitted = game.plans.find((p) => p.method === "offline");
  const grid = game.route === "grid";
  return `<p>${grid ? "Каждый шаг стоит 1. Возврат с регистратором даёт +60 до вычета шага. Срыв при входе на брод даёт −10, возвращает в исходную клетку. Без лебёдки регистратор при этом теряется. По истечении времени штраф −12. Вероятность срыва в тихую погоду 21%, в сильный ветер 68%; лебёдка умножает её на 0,48." : "Переход и погрузка стоят 1. Тариф контракта начисляется при входе в порт назначения. После срока платят 40% с округлением вниз. Заправка в Гавани стоит 3, на Верфи — 4. Портовый заказ приносит 1. Внешний порт без топлива вызывает буксир за 8; за груз на борту в конце смены списывают 5."}</p>
  <p>Обратное планирование считает Q точным перебором исходов: награда сейчас плюс ожидаемая лучшая ценность оставшихся ходов. ${grid ? "План без срывов использует ту же карту и предполагает успешный переход." : "Политика «Оба контракта» сначала максимизирует вероятность двух доставок, включая поздние. Среди ходов с одинаковой вероятностью она выбирает максимальную ожидаемую прибыль."}</p>
  <p>Fitted Q обучен на ${fmt(fitted.episodes, 0)} полных траекториях (${fmt(fitted.steps, 0)} записанных переходов), собранных до проверки. Сборщик следует маршрутной эвристике и в 30% решений выбирает случайное разрешённое действие. Потоки обучения и проверки разделены.</p>
  <p>На каждом остатке времени Fitted Q регрессирует цель «наблюдавшаяся награда + лучшая следующая Q» по журналу. При наличии шести наблюдений состояния и действия с точным остатком используются они, иначе объединяются дни с одинаковыми правилами оплаты и завершения. Столбец n показывает размер выборки. Ход без наблюдений исключается из сравнения оценок. Если данных нет для всех ходов, политика выбирает первый разрешённый, а при расчёте прошлых целей использует средний оставшийся доход журнала для такого горизонта.</p>
  <p>Следующий ветер зависит от текущего. При фиксированном seed все политики получают одинаковые случайные числа для каждого дня. Исход хода может отличаться из-за разного риска действий.</p>
  <a href="${grid ? "https://minigrid.farama.org/environments/minigrid/DoorKeyEnv/" : "https://gymnasium.farama.org/environments/toy_text/taxi/"}" target="_blank" rel="noopener noreferrer">${grid ? "MiniGrid · последовательность подцелей" : "Gymnasium Taxi · положение, груз, маска действий"} ↗</a>`;
}
function rightArrow(s) {
  return s === "grid" ? "шаг" : "день";
}
function logbook(game) {
  if (!game.history.length) return "";
  const { domain: d } = game;
  return `<div class="nm-log"><p>Откройте точку перед любым решением и попробуйте другую последовательность на той же погоде.</p><div class="nm-log-list">${game.history.map((r, i) => `<button data-nav-branch="${i}">${i + 1} · ${label(d, r.a)} <small>${r.earned > 0 ? "+" : ""}${r.earned}</small></button>`).join("")}</div></div>`;
}
function debrief(game) {
  if (!game.done) return "";
  const runs = game.plans.map((plan) => game.runPolicy(plan, game.seed));
  const gaps = game.history.map(
    (rec) =>
      Math.max(...rec.scores[0].map((s) => s.value)) -
      rec.scores[0].find((s) => s.a === rec.a).value,
  );
  const gap = Math.max(...gaps),
    index = gaps.indexOf(gap);
  return `<div class="nm-debrief"><h3>Один поток, самостоятельные маршруты</h3>${tableScores()}<p>${gap > 0.01 ? `Самая дорогая развилка — ${rightArrow(game.route)} ${index + 1}. Выбрано «${label(game.domain, game.history[index].a)}». По модели другой ход повышал ожидаемый итог на ${fmt(gap)} балл.` : "На каждом ходу вы выбирали действие с максимальным ожидаемым итогом по точной модели. Итоги на других потоках всё ещё зависят от погоды."}</p>${gap > 0.01 ? `<button data-nav-branch="${index}">Переиграть с развилки →</button>` : ""}</div>`;
  function tableScores() {
    return `<div class="nm-scroll" tabindex="0"><table><thead><tr><th>Маршрут</th><th>Итог</th><th>Длительность</th></tr></thead><tbody><tr><th>Вы</th><td>${game.score}</td><td>${game.history.length}</td></tr>${runs.map((r, i) => `<tr><th>${names[game.methods[i]]}</th><td>${r.score}</td><td>${r.steps}</td></tr>`).join("")}</tbody></table></div>`;
  }
}
function conclusion(game) {
  return game.route === "grid"
    ? game.history.at(-1)?.b.done
      ? "Регистратор доставлен."
      : "Время экспедиции закончилось."
    : `Сдано контрактов: ${[1, 2].filter((v) => game.domain.decode(game.state).done & v).length} из 2.`;
}
export function mountNavMission(el, route, config = {}) {
  if (!["grid", "horizon"].includes(route)) throw Error("Неизвестная миссия");
  let seed = Number.isInteger(config.seed) ? config.seed >>> 0 : 42;
  let game = new Expedition(route, seed, config.scenario),
    showPlan = false,
    showBench = false,
    study = [];
  for (const a of Array.isArray(config.actions)
    ? config.actions.slice(0, game.domain.days)
    : []) {
    if (!game.choose(a)) break;
  }
  el.rlSnapshot = () => ({
    seed: game.seed,
    scenario: game.domain.scenario,
    actions: game.history.map((r) => r.a),
  });
  function emit() {
    const metrics = missionMetrics(route, game);
    el.dispatchEvent(
      new CustomEvent("rl:result", {
        bubbles: true,
        detail: { ...el.rlSnapshot(), metrics, conclusion: conclusion(game) },
      }),
    );
  }
  function progress() {
    el.dispatchEvent(new Event("rl:progress"));
  }
  function navigationPanels(d, grid, rec, playing) {
    const panels = [];
    if (game.done)
      panels.push({
        id: "result",
        label: "Итог",
        icon: "target",
        html: debrief(game),
      });
    if (rec)
      panels.push({
        id: "step",
        label: "Разбор хода",
        icon: "compare",
        html: decision(game, rec),
      });
    panels.push({
      id: "setup",
      label: "Условия",
      icon: "adjust",
      html: `<div class="mission-config"><div class="nm-lab-controls"><label>Начальное число<input data-nav-seed type="number" value="${game.seed}" min="0" max="2147483647" required></label>
  <label>Условия<select data-nav-scenario>${Object.entries(
    grid ? gridScenarios : seaScenarios,
  )
    .map(([v, name]) => `<option value="${v}">${name}</option>`)
    .join("")}</select></label>
   <button class="lab-main" data-nav-reset type="button">Начать заново</button></div>

      ${sheet("navigation-method", "Правила и расчёты", protocol(game), { wide: true })}</div>`,
    });
    if (playing && (grid || d.decode(game.state).done !== 3))
      panels.push({
        id: "plan",
        label: "Маршрут",
        icon: "map",
        html:
          itinerary(game) +
          (grid
            ? `<label class="nm-check"><input type="checkbox" data-nav-map ${showPlan ? "checked" : ""}> Показать выбор планировщика на карте</label>`
            : ""),
      });
    if (rec)
      panels.push({
        id: "log",
        label: "История",
        icon: "history",
        html: logbook(game),
      });
    panels.push({
      id: "benchmark",
      label: "Сравнение",
      icon: "series",
      html: `<div class="nm-lab">
      ${
        showBench
          ? bench(game, study) +
            `<button type="button" class="lab-action" data-nav-export>${icon("download")}Скачать результаты JSON</button>`
          : '<p>Каждый агент пройдёт эту карту на 32 вариантах погоды. Условия в каждой паре одинаковы.</p><button class="lab-main" data-nav-benchmark type="button">Сравнить на 32 потоках</button>'
      }
      </div>`,
    });
    return panelTabs(
      "navigation",
      "Работа с маршрутом",
      panels,
      showBench ? "benchmark" : panels[0].id,
    );
  }
  function render() {
    const d = game.domain,
      grid = route === "grid",
      s = d.decode(game.state),
      rec = game.history.at(-1),
      opts = game.done ? [] : d.options(game.state);
    el.innerHTML = `<article class="nm"><div class="nm-intro"><div><h1>${grid ? "Доставка с перевала" : "Снабжение архипелага"}</h1><p>${brief(game)}</p></div><div class="nm-weather"><small>Ветер сейчас</small><strong>${weather(s)}</strong></div></div>
  ${conditions(game)}
  <div class="nm-board"><div class="nm-chart"><div class="nm-scale"><span>${grid ? "Схема перевала" : "Морская карта"}</span><b>${game.done ? "Финиш" : grid ? "Шаг" : "День"} ${game.done ? game.history.length : d.days - game.left + 1} / ${d.days}</b></div>
    <canvas aria-label="${grid ? "Карта, агент в " + coord(s.pos) : "Акватория, судно в точке " + ports[s.port]}"></canvas>${instruments(game)}
    ${game.done ? "" : `<small class="nm-controls-hint">${grid ? "Нажмите на соседнюю клетку или используйте стрелки после выбора направления." : "Можно нажать на порт на карте. При срыве перехода день и топливо всё равно тратятся."}</small>`}</div>
  <div class="nm-console"><div class="nm-status">${stateText(game)
    .map(([v, k]) => `<div><small>${k}</small><strong>${v}</strong></div>`)
    .join("")}</div>
  <h2 tabindex="-1">${game.done ? conclusion(game) : grid ? "Куда идти?" : "Как распорядиться днём?"}</h2>${game.done ? `<p>Итог <b>${game.score} балл.</b> Вернитесь на один ход или проверьте новую карту.</p>` : `<p class="nm-advice">${navigatorHint(game)}</p><div class="nm-actions">${opts.map((a) => `<button data-nav-action="${a}" type="button">${label(d, a)}<small>${actionHint(game, a)}</small></button>`).join("")}</div>`}
  ${rec && !game.done ? `<p class="nm-last" role="status">${eventText[rec.b.event]} ${rec.earned > 0 ? "+" : ""}${rec.earned} балл.</p>` : ""}
  <div class="nm-footer"><span>Счёт <b>${game.score}</b></span>${game.history.length ? `<button type="button" class="lab-tool" data-nav-rewind>${icon("undo")}Назад</button>` : ""}</div></div></div>
  ${navigationPanels(d, grid, rec, !!opts.length)}
  </article>`;
    el.querySelector("[data-nav-scenario]").value = d.scenario;
    const canvas = el.querySelector("canvas");
    board(canvas, game, showPlan);
  }
  el.onclick = async (e) => {
    const b = e.target.closest("button");
    if (!b || !el.contains(b)) return;
    if (b.hasAttribute("data-nav-action")) {
      if (!game.choose(Number(b.dataset.navAction))) return;
      showBench = false;
      showPlan = false;
      render();
      el.querySelector(".nm-console h2").focus({ preventScroll: true });
      if (game.done) emit();
      else progress();
      return;
    }
    if (b.hasAttribute("data-nav-branch")) {
      const index = Number(b.dataset.navBranch);
      if (
        Number.isInteger(index) &&
        index >= 0 &&
        index < game.history.length
      ) {
        while (game.history.length > index) game.rewind();
        progress();
        showBench = showPlan = false;
        render();
        el.querySelector(".nm-console h2").focus({ preventScroll: true });
        el.scrollIntoView({ block: "start" });
      }
      return;
    }
    if (b.hasAttribute("data-nav-rewind")) {
      game.rewind();
      progress();
      showBench = false;
      showPlan = false;
      render();
      return;
    }
    if (b.hasAttribute("data-nav-reset")) {
      const input = el.querySelector("[data-nav-seed]");
      if (!input.reportValidity()) return;
      seed = Number(input.value);
      game = new Expedition(
        route,
        seed,
        el.querySelector("[data-nav-scenario]").value,
      );
      progress();
      showPlan = showBench = false;
      render();
      return;
    }
    if (b.hasAttribute("data-nav-export") && study.length) {
      const { downloadStudy } = await import("./study-export.js?v=f6eaa61482c8");
      downloadStudy(route, navigationStudyData(game, study));
      return;
    }
    if (b.hasAttribute("data-nav-benchmark")) {
      study = game.benchmark();
      showBench = true;
      render();
    }
  };
  el.onchange = (e) => {
    if (e.target.matches("[data-nav-map]")) {
      showPlan = e.target.checked;
      board(el.querySelector("canvas"), game, showPlan);
    }
  };
  el.onkeydown = (e) => {
    if (
      route !== "grid" ||
      game.done ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      !e.target.closest(".nm-board")
    )
      return;
    const action = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"].indexOf(
      e.key,
    );
    if (action < 0) return;
    e.preventDefault();
    el.querySelector(`[data-nav-action="${action}"]`)?.click();
  };
  // The mounted section remains in the document when the user switches environment.
  if (!el._navResize) {
    let width = 0;
    el._navResize = new ResizeObserver(([entry]) => {
      if (width === entry.contentRect.width) return;
      width = entry.contentRect.width;
      if (width) el._navDraw?.();
    });
    el._navResize.observe(el);
  }
  el._navDraw = () => {
    const c = el.querySelector("canvas");
    if (c) board(c, game, showPlan);
  };
  render();
}
