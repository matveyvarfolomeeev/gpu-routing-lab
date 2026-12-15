import { sheet } from "./ui.js?v=f6eaa61482c8";
import {
  LighthouseGame,
  WindGame,
  stations,
  trainingVoyages,
  voyageDays,
  voyageStep,
  localOffer,
} from "./worlds-model.mjs?v=f6eaa61482c8";

const sites = ["Хребет", "Берег"];
const fmt = (n, digits = 2) =>
  Number(n).toLocaleString("ru-RU", { maximumFractionDigits: digits });
const signed = (n) => (n > 0 ? "+" : "") + fmt(n);
const tally = (now, count) =>
  Array.from(
    { length: count },
    (_, i) => `<i class="${i < now ? "past" : ""}" aria-hidden="true"></i>`,
  ).join("");
function windFigure(g) {
  const history = g.history.slice(-20);
  const latest = sites.map((name, i) => {
    const entry = g.history.findLast((v) => v.site === i);
    return `<span>${name} · ${entry.energy}</span>`;
  });
  return `<figure class="world-instrument wind-instrument">
    <figcaption><strong>Журнал выработки</strong><span>МВт·ч за час</span></figcaption>
    <div class="wind-legend">${latest.join("")}</div>
    <div class="wind-graph" role="img" aria-label="Последние двадцать наблюдений: ${history.map((v) => sites[v.site] + " " + v.energy).join(", ")}"><div class="wind-ruler"><span>10</span><span>5</span><span>0</span></div><div class="wind-samples">
    ${history.map((v) => `<i class="${v.site ? "coast" : "ridge"}" style="--pct:${v.energy * 10}%" title="${sites[v.site]} · ${v.energy} МВт·ч"></i>`).join("")}</div></div>
    <div class="world-scale"><span>20 часов назад</span><span>Последний замер</span></div>
  </figure>`;
}

function lighthouseFigure(g) {
  const delivered = g.result?.step.delivered;
  return `<figure class="world-instrument sea-instrument">
    <figcaption><strong>Путь к маяку</strong><span>из порта · 3 дня</span></figcaption>
    <div class="sea-map" role="img" aria-label="Судно в точке ${stations[g.station]}. Маршрут: порт, буй, мыс и маяк.">
      <div class="sea-rays" aria-hidden="true"></div><div class="sea-beacon" aria-hidden="true"><i></i></div>
      <div class="sea-route">${[...stations, "Маяк"].map((name, i) => `<i class="${i === g.station ? "ship-at" : ""} ${i === 3 && delivered ? "just-docked" : ""}" title="${name}"></i>`).join("")}</div>
    </div><div class="sea-stations">${[...stations, "Маяк"].map((s) => `<span>${s}</span>`).join("")}</div>
    <small>Доставка к маяку даёт +${g.cargo.delivery}. Следующий день начинается в порту.</small>
  </figure>`;
}

function windReadout(g) {
  const r = g.result;
  return `<div class="world-verdict"><h2 tabindex="-1">Что выбрали агенты</h2><p>Для этого часа стратегии выбирали по одному журналу. После вашего хода в нём появился общий замер: ${sites[r.site]}, ${r.energy} МВт·ч.</p></div>
  <div class="world-voices">${["Среднее за всю историю", "Постоянный шаг"]
    .map((name, j) => {
      const choice = r.choices[j],
        rate = j === 0 ? 1 / r.count : 0.5;
      return `<article><h3>${name}</h3><b>${sites[choice]}</b><p>До хода оценки: хребет ${fmt(r.before[j][0])}, берег ${fmt(r.before[j][1])} МВт·ч. ${r.before[j][0] === r.before[j][1] ? "При равенстве правило выбирает хребет." : "Выбрана площадка с большей оценкой."}</p><small>После вашего замера оценка площадки «${sites[r.site]}» изменилась с ${fmt(r.before[j][r.site])} до <b>${fmt(r.after[j])}</b>. Вес замера ${j === 0 ? `1/${r.count}` : "1/2"} (${fmt(100 * rate, 1)}%).</small></article>`;
    })
    .join("")}</div>`;
}

const places = ["в порту", "у буя", "у мыса"];
const destinations = ["Плыть к бую", "Плыть к мысу", "Доставить груз"];

function planRewards(cargo, days, station, action, horizon) {
  const rewards = [];
  for (let i = 0; i < horizon; i++) {
    const step = voyageStep(cargo, days, station, action);
    rewards.push(step.reward);
    ({ days, station } = step);
  }
  return rewards;
}

function amount(rewards) {
  return rewards.reduce((sum, reward) => sum + reward, 0);
}

function arithmetic(rewards) {
  if (rewards.length === 1) return signed(rewards[0]);
  return rewards.map(signed).join(" ") + " = " + signed(amount(rewards));
}

function voyageReadout(g) {
  const r = g.result;
  const horizon = Math.min(r.daysBefore, 3 - r.from);
  const local = planRewards(g.cargo, r.daysBefore, r.from, 0, horizon);
  const sail = planRewards(g.cargo, r.daysBefore, r.from, 1, horizon);
  return `<div class="voyage-ledger" aria-label="Сравнение двух планов">
    <h2>Если считать ${horizon === 1 ? "только этот день" : horizon === 2 ? "два дня" : "три дня"} от вашего решения</h2>
    <dl><div><dt>Брать местный заказ каждый день</dt><dd>${arithmetic(local)}</dd></div>
    <div><dt>${horizon >= 3 - r.from ? "Идти до доставки" : "Идти к маяку каждый день"}</dt><dd>${arithmetic(sail)}</dd></div></dl>
    <small>Оба плана начинаются ${places[r.from]}. ${g.days ? "В свой следующий день вы можете передумать." : "Игра учитывает только награды, полученные до конца смены."}</small>
  </div>`;
}

function adviserNotes(g) {
  const r = g.result;
  return `${sheet(
    "voyage-advice",
    "Оценки двух агентов",
    `<p>Оба учились на одних рейсах. Первый придавал больше веса сегодняшней награде, второй сильнее учитывал и будущие. Перед ходом они видели ту же точку пути и тот же остаток дней.</p>
  <div class="world-voices">${r.replies
    .map(
      (
        a,
      ) => `<article><h3>${a.gamma < 0.5 ? "Короткий горизонт" : "Длинный горизонт"} · γ = ${fmt(a.gamma)}</h3><b>${a.action === 0 ? "Взять заказ" : destinations[r.from]}</b>
  <p>Оценка заказа — ${fmt(a.values[0])}, движения — ${fmt(a.values[1])}. ${a.values[0] === a.values[1] ? "Оценки равны. При равенстве правило выбирает местный заказ." : "Выбрано действие с большей оценкой."}</p>
  <small>Цель обновления Q для этого хода: ${fmt(a.step.reward)} + ${fmt(a.gamma)} × ${fmt(a.nextBest)} = ${fmt(a.step.reward + a.gamma * a.nextBest)}.</small></article>`,
    )
    .join("")}</div>`,
    {
      symbol: "series",
      title: `Почему обученные агенты выбрали свои ходы?`,
      wide: true,
    },
  )}`;
}

function lessonCheck(g, choice) {
  const days = g.log[0].action === 1 ? 1 : 2;
  const task = { ...g.cargo, offers: null };
  const local = planRewards(task, days, 1, 0, days);
  const sail = planRewards(task, days, 1, 1, days);
  const sailingPays = amount(sail) > amount(local);
  return `<section class="world-finale"><h2>Проверим на другом рейсе</h2><p>Корабль у буя. До маяка два перехода, а до конца смены ${days === 1 ? "один день" : "два дня"}. Местный заказ даёт +${g.cargo.local[1]} за день, доставка — +${g.cargo.delivery}. Какой план принесёт больше?</p>
  <div class="world-choices">${["Остаться у буя и брать заказы", "Идти к маяку"].map((v, i) => `<button data-voyage-answer="${i}" aria-pressed="${choice === i}">${v}</button>`).join("")}</div>
  ${
    choice === null
      ? ""
      : `<div class="voyage-answer" tabindex="-1" role="status"><strong>${Number(sailingPays) === choice ? "Верно." : "Посчитаем."}</strong> Заказы дадут ${arithmetic(local)}. Путь к маяку даст ${arithmetic(sail)}. ${days === 1 ? "Если бы осталось два дня, корабль успел бы доставить груз." : "Останься всего один день, корабль закончил бы смену у мыса без оплаты за груз."}<p>Чтобы оценить сегодняшний ход, проверьте, где окажетесь завтра и сколько решений успеете принять.</p></div>
  <a class="atlas-start" href="#horizon">Применить в задаче снабжения →</a>`
  }</section>`;
}

function priceTable(g) {
  if (!g.calendar) return "";
  const today = voyageDays - g.days + Number(!g.result);
  return `<div class="scroll" tabindex="0"><table class="voyage-offers"><caption>Оплата местного заказа по дням</caption>
    <thead><tr><th>Точка</th>${g.cargo.offers.map((_, i) => `<th scope="col" ${i + 1 === today ? 'aria-current="date"' : ""}>${i + 1}</th>`).join("")}</tr></thead>
    <tbody>${stations.map((name, i) => `<tr><th scope="row">${name}</th>${g.cargo.offers.map((row, j) => `<td class="${j + 1 === today ? "today" : ""}">${row[i] > g.cargo.local[i] ? `<strong>${row[i]}</strong>` : row[i]}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function voyageReview(g) {
  const { best, gap, index } = g.debrief();
  return `<div class="voyage-review"><h2>Ваш счёт ${g.score} из ${best} возможных</h2>
    ${
      gap
        ? `<p>Самый дорогой выбор — день ${index + 1}. Если бы вы выбрали другое действие и дальше шли оптимально, с этого места можно было получить на ${gap} больше, чем при выбранном действии и лучшем продолжении.</p>
    <button data-day="${index}">Переиграть с этого дня</button>`
        : "<p>Ваш план принёс максимально возможную сумму за восемь дней.</p>"
    }</div>`;
}

function variant(enabled, normal, hard) {
  return `<div role="group" class="turn-mode" aria-label="Условия игры">
    <button data-variant="0" aria-pressed="${!enabled}">${normal}</button>
    <button data-variant="1" aria-pressed="${enabled}">${hard}</button></div>`;
}

function voyageLesson(el) {
  let game = new LighthouseGame();
  let answer = null;
  function paint() {
    const g = game,
      r = g.result;
    const day = voyageDays - g.days + (r ? 0 : 1);
    const landing = !r
      ? ""
      : r.step.delivered
        ? "Груз доставлен. Корабль вернулся в порт."
        : r.action === 0
          ? `Заказ выполнен, вы остались ${places[g.station]}.`
          : `Корабль теперь ${places[g.station]}.`;
    el.innerHTML = `<div class="world-heading"><h1>Стоит ли выйти в море сегодня?</h1>
    <p>За восемь дней заработайте как можно больше очков. За местный заказ очки начисляются сразу. До маяка три перехода: первые два стоят по одному очку, за третий платят ${g.cargo.delivery}.</p></div>
    ${g.log.length === 0 || g.done ? variant(g.calendar, "Обычный рейс", "Меняющиеся цены") : ""}
    ${g.calendar ? '<p class="world-notice">Во 2-й, 4-й и 7-й дни есть дорогой заказ. Нужна ли ради него остановка в пути?</p>' : ""}
    ${priceTable(g)}
    <div class="world-turn"><b>День ${day} из ${voyageDays}</b><div class="world-ticks">${tally(voyageDays - g.days, voyageDays)}</div><span>Счёт ${signed(g.score)}</span></div>
    <div class="world-stage">${lighthouseFigure(g)}<div class="world-prompt">
    ${
      !r
        ? `<p class="world-state">Вы ${places[g.station]}. До конца смены дней — ${g.days}. До маяка осталось переходов — ${3 - g.station}.</p><h2 tabindex="-1" data-world-prompt>Как потратить этот день?</h2>
    <div class="world-choices"><button data-world-choice="0">Взять местный заказ · ${signed(localOffer(g.cargo, g.days, g.station))}</button>
    <button data-world-choice="1">${destinations[g.station]} · ${g.station === 2 ? signed(g.cargo.delivery) : "−1"}</button></div>`
        : `<div class="world-verdict"><h2 tabindex="-1">${landing}</h2><p>За сегодня <b>${signed(r.step.reward)}</b>. ${g.done ? "Смена окончена. Доставок: " + g.deliveries + "." : "Осталось дней: " + g.days + "."}</p></div>`
    }
    </div></div>
    ${
      r
        ? `<div data-world-reveal>${voyageReadout(g)}</div>
      ${g.done ? voyageReview(g) + lessonCheck(g, answer) : '<div class="world-actions"><button class="primary" data-world-next>Следующий день →</button></div>'}
      ${adviserNotes(g)}`
        : ""
    }
    ${g.done ? `<div class="world-scores-wrap">${finale(g, false)}${protocol(g, false)}<div class="world-actions"><button data-world-reset>Повторить смену</button><button data-world-new>Новые условия</button></div></div>` : ""}`;
  }
  function focus(selector) {
    const next = el.querySelector(selector);
    next?.focus({ preventScroll: true });
    next?.scrollIntoView({ block: "nearest" });
  }
  el.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b || !el.contains(b)) return;
    if (b.hasAttribute("data-variant")) {
      if (Boolean(Number(b.dataset.variant)) === game.calendar) return;
      game = new LighthouseGame(game.seed, !game.calendar);
      answer = null;
      paint();
      focus("[data-world-prompt]");
    } else if (b.hasAttribute("data-day")) {
      game.rewind(Number(b.dataset.day));
      answer = null;
      paint();
      focus("[data-world-prompt]");
    } else if (b.hasAttribute("data-world-choice")) {
      game.choose(Number(b.dataset.worldChoice));
      paint();
      focus(".world-verdict h2");
    } else if (b.hasAttribute("data-world-next")) {
      game.next();
      paint();
      focus("[data-world-prompt]");
    } else if (b.hasAttribute("data-voyage-answer")) {
      answer = Number(b.dataset.voyageAnswer);
      paint();
      focus(".voyage-answer");
    } else if (
      b.hasAttribute("data-world-reset") ||
      b.hasAttribute("data-world-new")
    ) {
      const seed = b.hasAttribute("data-world-new")
        ? (Math.imul(game.seed, 1664525) + 1013904223) >>> 0
        : game.seed;
      game = new LighthouseGame(seed, game.calendar);
      answer = null;
      paint();
      focus("[data-world-prompt]");
    }
  };
  paint();
}

function finale(g, wind) {
  if (wind) {
    const changed = g.hours - g.agreements;
    const second = g.history.slice(
      20 + g.changeHour - 1,
      g.returnHour ? 20 + g.returnHour - 1 : undefined,
    );
    const n = second.filter((v) => v.site === 1).length;
    return `<section class="world-finale"><h2>Смена закончена</h2><p>Вы передали ${g.energy} МВт·ч за ${g.hours} часов. В час ${g.changeHour} ветер усилился на берегу.${g.returnHour ? ` В час ${g.returnHour} ветер вернулся на хребет.` : ""} Пока ветер был сильнее на берегу, вы выбирали эту площадку в ${n} из ${second.length} часов.</p><div class="world-scores"><div><small>Среднее за всю историю</small><b>${g.independentEnergy(false)} МВт·ч</b></div><div><small>Постоянный шаг</small><b>${g.independentEnergy(true)} МВт·ч</b></div></div><p>Для итога обе стратегии самостоятельно отработали смену с той же погодой. Каждая наблюдала выработку только подключённой ею турбины.</p><p>На вашей истории рекомендации разошлись в ${changed} из ${g.hours} ходов. Постоянный шаг сразу отдаёт половину веса новому замеру, поэтому быстрее реагирует и на смену ветра, и на случайный порыв.</p></section>`;
  }
  const scores = g.agents.map((a) => g.independentScore(a));
  return `<section class="world-finale"><h2>Смена закончена</h2><p>Итоговый счёт: ${fmt(g.score)}. Доставок на маяк: ${g.deliveries}.</p><div class="world-scores">${scores.map((s, i) => `<div><small>Агент с γ = ${fmt(g.agents[i].gamma)}</small><b>Счёт ${fmt(s.score)}</b><span>Доставок: ${s.deliveries}</span></div>`).join("")}</div>
  <p>Для итога каждый агент отдельно прошёл восемь дней из порта, следуя своей политике. В таблице — сумма реальных наград за рейс. При выборе хода агент оценивал их с дисконтом.</p></section>`;
}

function protocol(g, wind) {
  return `${sheet(
    "world-method",
    "Правила и расчёт",
    `${
      wind
        ? `<p>Перед сменой на хребте и берегу сделано по десять замеров, по очереди. Смена длится двенадцать часов. За час можно подключить к линии одну турбину. Выработка в другом месте остаётся неизвестной.</p><p>Оба агента выбирают максимум своей оценки и получают одну историю ваших замеров. Среднее обновляется с шагом 1/N, где N — число замеров площадки. Второе правило использует шаг 0,5. При равенстве выбирают хребет. Один seed фиксирует погоду на обеих площадках для каждого часа.</p>`
        : `<p>У вас ${voyageDays} дней. ${g.calendar ? "Цена заказа на месте показана в расписании." : `Заказ на месте приносит ${g.cargo.local.join(", ")} очка в порту, у буя и на мысе соответственно.`} Переход к следующей точке стоит 1 очко. На последнем переходе вместо расхода начисляется ${g.cargo.delivery} очков за доставку и корабль возвращается в порт.</p>
  <p>Два табличных Q-learning агента обучились на одних и тех же ${fmt(trainingVoyages, 0)} разведочных сменах со случайными действиями. Источник различий — дисконт γ. Состояние задают положение корабля и остаток дней, шаг обновления равен 0,2. Во время игры агенты выбирают максимум выученного Q, при равенстве — заказ на месте.</p>`
    }
  <p>Seed ${g.seed}. Повтор той же смены сохраняет исходные условия.</p>`,
    { symbol: "book", title: `Как устроен опыт` },
  )}`;
}

export function initWorld(el, route) {
  if (el.dataset.worldReady === route) return;
  if (!["drift", "horizon"].includes(route)) throw Error("Неизвестная среда");
  el.dataset.worldReady = route;
  el.classList.add("learning-world");
  if (route === "horizon") {
    el.classList.add("voyage-lesson");
    voyageLesson(el);
    return;
  }
  let game = new WindGame();
  function paint() {
    const g = game,
      r = g.result;
    const index = g.turn,
      length = g.hours;
    const title = "Смена ветра";
    const prompt = "Какую площадку подключить?";
    const choices = sites;
    const pick = `<h2 tabindex="-1" data-world-prompt>${prompt}</h2>
      <div class="world-choices">${choices.map((name, i) => `<button data-world-choice="${i}" type="button">${name}<span aria-hidden="true">→</span></button>`).join("")}</div>
      <small>После подключения станет известна выработка этой турбины.</small>`;
    el.innerHTML = `<a class="world-back" href="#home">← Все среды</a>
      <div class="world-heading"><h1>${title}</h1><p>Одна линия и две турбины. Подключайте одну турбину в час, чтобы передать больше энергии. В течение смены ветер может изменить направление.</p></div>
      ${!index || g.done ? variant(g.unstable, "Один разворот", "Два разворота") : ""}
      ${g.unstable ? '<p class="world-notice">Направление сменится дважды. Точные часы станут известны на финише. Наблюдайте за свежими замерами.</p>' : ""}
      <div class="world-turn"><b>Час ${Math.min(length, index + (r ? 0 : 1))} из ${length}</b><div class="world-ticks">${tally(index, length)}</div><span>Передано ${fmt(g.energy)} МВт·ч</span></div>
      <div class="world-stage">${windFigure(g)}
      <div class="world-prompt">${r ? `<h2>Ваш замер</h2><p>Площадка «${sites[r.site]}» передала <b>${r.energy} МВт·ч</b> за час.</p>` : `<p class="world-state">В журнале ${g.history.length} замеров. Последняя запись: ${sites[g.history.at(-1).site].toLowerCase()}, ${g.history.at(-1).energy} МВт·ч.</p>${pick}`}</div></div>
      ${
        r
          ? `<div data-world-reveal>${windReadout(g)}</div>${g.done ? finale(g, true) : ""}
      <div class="world-actions">${g.done ? '<button class="primary" data-world-reset>Повторить смену</button><button data-world-new>Новые условия</button>' : `<button class="primary" data-world-next>Следующий час →</button>`}</div>`
          : ""
      }
      ${protocol(g, true)}`;
  }
  el.onclick = (event) => {
    const button = event.target.closest("button");
    if (!button || !el.contains(button)) return;
    if (button.hasAttribute("data-variant")) {
      if (Boolean(Number(button.dataset.variant)) === game.unstable) return;
      game = new WindGame(game.seed, !game.unstable);
      paint();
      el.querySelector("[data-world-prompt]").focus({ preventScroll: true });
    } else if (button.hasAttribute("data-world-choice")) {
      game.choose(Number(button.dataset.worldChoice));
      paint();
      const focus = el.querySelector(".world-verdict h2");
      focus?.focus({ preventScroll: true });
      focus?.scrollIntoView({ block: "nearest" });
    } else if (
      button.hasAttribute("data-world-next") ||
      button.hasAttribute("data-world-reset") ||
      button.hasAttribute("data-world-new")
    ) {
      if (button.hasAttribute("data-world-next")) game.next();
      else
        game = new WindGame(
          button.hasAttribute("data-world-new")
            ? (Math.imul(game.seed, 1664525) + 1013904223) >>> 0
            : game.seed,
          game.unstable,
        );
      paint();
      el.querySelector("[data-world-prompt]")?.focus({ preventScroll: true });
      el.querySelector(".world-turn").scrollIntoView({ block: "start" });
    }
  };
  paint();
}
