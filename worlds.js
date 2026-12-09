import {
  LighthouseGame,
  WindGame,
  stations,
  trainingVoyages,
  voyageDays,
} from "./worlds-model.mjs?v=d1c45fa993da";

const sites = ["Хребет", "Берег"];
const fmt = (n, digits = 2) =>
  Number(n).toLocaleString("ru-RU", { maximumFractionDigits: digits });
const signed = (n) => (n > 0 ? "+" : "") + fmt(n);
const tally = (now, count) =>
  Array.from(
    { length: count },
    (_, i) => `<i class="${i < now ? "past" : ""}" aria-hidden="true"></i>`,
  ).join("");
const actionTitle = (action, station) =>
  action === 0
    ? "Заказ на месте"
    : station === 2
      ? "Доставка к маяку"
      : "Переход по морю";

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
    <figcaption><strong>Путь к маяку</strong><span>в море · 3 перехода</span></figcaption>
    <div class="sea-map" role="img" aria-label="Судно в точке ${stations[g.station]}. Маршрут: порт, буй, мыс и маяк.">
      <div class="sea-rays" aria-hidden="true"></div><div class="sea-beacon" aria-hidden="true"><i></i></div>
      <div class="sea-route">${[...stations, "Маяк"].map((name, i) => `<i class="${i === g.station ? "ship-at" : ""} ${i === 3 && delivered ? "just-docked" : ""}" title="${name}"></i>`).join("")}</div>
    </div><div class="sea-stations">${[...stations, "Маяк"].map((s) => `<span>${s}</span>`).join("")}</div>
    <small>Доставка к маяку даёт +${g.cargo.delivery}. Следующий день начинается в порту.</small>
  </figure>`;
}

function windReadout(g) {
  const r = g.result;
  return `<div class="world-verdict"><h3 tabindex="-1">Что выбрали агенты</h3><p>Для этого часа стратегии выбирали по одному журналу. После вашего хода в нём появился общий замер: ${sites[r.site]}, ${r.energy} МВт·ч.</p></div>
  <div class="world-voices">${["Среднее за всю историю", "Постоянный шаг"]
    .map((name, j) => {
      const choice = r.choices[j],
        rate = j === 0 ? 1 / r.count : 0.5;
      return `<article><h4>${name}</h4><b>${sites[choice]}</b><p>До хода оценки: хребет ${fmt(r.before[j][0])}, берег ${fmt(r.before[j][1])} МВт·ч. ${r.before[j][0] === r.before[j][1] ? "При равенстве правило выбирает хребет." : "Выбрана площадка с большей оценкой."}</p><small>После вашего замера оценка площадки «${sites[r.site]}» изменилась с ${fmt(r.before[j][r.site])} до <b>${fmt(r.after[j])}</b>. Вес замера ${j === 0 ? `1/${r.count}` : "1/2"} (${fmt(100 * rate, 1)}%).</small></article>`;
    })
    .join("")}</div>`;
}

function voyageReadout(g) {
  const r = g.result,
    s = r.step;
  const landing = s.delivered
    ? "Маяк принял груз. Корабль вернулся в порт."
    : r.action === 0
      ? `Заказ выполнен. Корабль остался в точке «${stations[s.station]}».`
      : `Корабль перешёл из точки «${stations[r.from]}» в точку «${stations[s.station]}».`;
  return `<div class="world-verdict"><h3 tabindex="-1">Что выбрали агенты</h3><p>${landing} ${s.days ? "Осталось дней: " + s.days + "." : "Смена завершена."}</p></div>
  <div class="world-voices">${r.replies
    .map(
      (
        a,
      ) => `<article><h4>Q-learning · γ = ${fmt(a.gamma)}</h4><b>${actionTitle(a.action, r.from)}</b><p>В начале дня оценка Q заказа равнялась ${fmt(a.values[0])}, оценка выхода в море — ${fmt(a.values[1])}. Агент выбрал действие с большей оценкой${r.daysBefore === 1 ? " с учётом последнего дня" : ""}.</p>
    <small>Цель для выбранного агентом хода: ${fmt(a.step.reward)} + ${fmt(a.gamma)} × ${fmt(a.nextBest)} = <b>${fmt(a.step.reward + a.gamma * a.nextBest)}</b>.</small></article>`,
    )
    .join("")}</div>`;
}

function finale(g, wind) {
  if (wind) {
    const changed = g.hours - g.agreements;
    const second = g.history.slice(20 + g.changeHour - 1);
    const n = second.filter((v) => v.site === 1).length;
    return `<section class="world-finale"><h3>Смена закончена</h3><p>Вы передали ${g.energy} МВт·ч за ${g.hours} часов. С четвёртого часа ветер усилился на берегу и ослаб на хребте. После смены ветра вы проверили берег в ${n} из ${second.length} часов.</p><div class="world-scores"><div><small>Среднее за всю историю</small><b>${g.independentEnergy(false)} МВт·ч</b></div><div><small>Постоянный шаг</small><b>${g.independentEnergy(true)} МВт·ч</b></div></div><p>Для итога обе стратегии самостоятельно отработали смену с той же погодой. Каждая наблюдала выработку только подключённой ею турбины.</p><p>На вашей истории рекомендации разошлись в ${changed} из ${g.hours} ходов. Постоянный шаг сразу отдаёт половину веса новому замеру, поэтому быстрее реагирует и на смену ветра, и на случайный порыв.</p></section>`;
  }
  const scores = g.agents.map((a) => g.independentScore(a));
  return `<section class="world-finale"><h3>Смена закончена</h3><p>Вы набрали ${fmt(g.score)} очков. Доставок на маяк: ${g.deliveries}.</p><div class="world-scores">${scores.map((s, i) => `<div><small>Агент с γ = ${fmt(g.agents[i].gamma)}</small><b>${fmt(s.score)} очков</b><span>Доставок: ${s.deliveries}</span></div>`).join("")}</div>
  <p>Для итога каждый агент отдельно прошёл восемь дней из порта, следуя своей политике. В таблице — сумма реальных наград за рейс. При выборе хода агент оценивал их с дисконтом.</p></section>`;
}

function protocol(g, wind) {
  return `<details class="world-how"><summary>Как устроен опыт</summary>${
    wind
      ? `<p>Перед сменой на хребте и берегу сделано по десять замеров, по очереди. Смена длится двенадцать часов. За час можно подключить к линии одну турбину. Выработка в другом месте остаётся неизвестной.</p><p>Оба агента выбирают максимум своей оценки и получают одну историю ваших замеров. Среднее обновляется с шагом 1/N, где N — число замеров площадки. Второе правило использует шаг 0,5. При равенстве выбирают хребет. Один seed фиксирует погоду на обеих площадках для каждого часа.</p>`
      : `<p>У вас ${voyageDays} дней. Заказ на месте приносит ${g.cargo.local.join(", ")} очка в порту, у буя и на мысе соответственно. Переход к следующей точке стоит 1 очко. На последнем переходе вместо расхода начисляется ${g.cargo.delivery} очков за доставку и корабль возвращается в порт.</p>
  <p>Два табличных Q-learning агента обучились на одних и тех же ${fmt(trainingVoyages, 0)} разведочных сменах со случайными действиями. Источник различий — дисконт γ. Состояние задают положение корабля и остаток дней, шаг обновления равен 0,2. Во время игры агенты выбирают максимум выученного Q, при равенстве — заказ на месте.</p>`
  }
  <p>Seed ${g.seed}. Повтор той же смены сохраняет исходные условия.</p></details>`;
}

export function initWorld(el, route) {
  if (el.dataset.worldReady === route) return;
  if (!["drift", "horizon"].includes(route)) throw Error("Неизвестная среда");
  el.dataset.worldReady = route;
  const wind = route === "drift",
    Game = wind ? WindGame : LighthouseGame;
  let game = new Game();
  el.classList.add("learning-world");
  function paint() {
    const g = game,
      r = g.result;
    const index = wind ? g.turn : voyageDays - g.days,
      length = wind ? g.hours : voyageDays;
    const title = wind ? "Смена ветра" : "Маяк";
    const prompt = wind
      ? "Какую площадку подключить?"
      : "Что сделать за один день?";
    const choices = wind
      ? sites
      : [
          `Взять заказ · +${g.cargo.local[g.station]}`,
          g.station === 2
            ? `Доставить груз · +${g.cargo.delivery}`
            : "Выйти в море · −1",
        ];
    const pick = `<h3 tabindex="-1" data-world-prompt>${prompt}</h3>
      <div class="world-choices">${choices.map((name, i) => `<button data-world-choice="${i}" type="button">${name}<span aria-hidden="true">→</span></button>`).join("")}</div>
      <small>${wind ? "После подключения станет известна выработка этой турбины." : "Оба агента оценят тот же день в той же точке пути."}</small>`;
    el.innerHTML = `<a class="world-back" href="#home">← Все среды</a>
      <div class="world-heading"><h1>${title}</h1><p>${wind ? "Одна линия и две турбины. Подключайте одну турбину в час, чтобы передать больше энергии. В течение смены ветер может изменить направление." : "У вас восемь дней и корабль. Можно зарабатывать на местных заказах или потратить два дня на путь и доставить груз к маяку на третий."}</p></div>
      <div class="world-turn"><b>${wind ? "Час" : "День"} ${Math.min(length, index + (r ? 0 : 1))} из ${length}</b><div class="world-ticks">${tally(index, length)}</div><span>${wind ? `Передано ${fmt(g.energy)} МВт·ч` : `Счёт ${signed(g.score)}`}</span></div>
      <div class="world-stage">${wind ? windFigure(g) : lighthouseFigure(g)}
      <div class="world-prompt">${r ? (wind ? `<h3>Ваш замер</h3><p>Площадка «${sites[r.site]}» передала <b>${r.energy} МВт·ч</b> за час.</p>` : `<h3>Ваш ход</h3><p>${actionTitle(r.action, r.from)} · <b>${signed(r.step.reward)}</b>. Сейчас корабль в точке «${stations[g.station]}».</p>`) : `<p class="world-state">${wind ? `В журнале ${g.history.length} замеров. Последняя запись: ${sites[g.history.at(-1).site].toLowerCase()}, ${g.history.at(-1).energy} МВт·ч.` : `Сейчас корабль в точке «${stations[g.station]}». До доставки ${3 - g.station} ${3 - g.station === 1 ? "переход" : "перехода"}.`}</p>${pick}`}</div></div>
      ${
        r
          ? `<div data-world-reveal>${wind ? windReadout(g) : voyageReadout(g)}</div>${g.done ? finale(g, wind) : ""}
      <div class="world-actions">${g.done ? '<button class="primary" data-world-reset>Повторить смену</button><button data-world-new>Новые условия</button>' : `<button class="primary" data-world-next>${wind ? "Следующий час" : "Следующий день"} →</button>`}</div>`
          : ""
      }
      ${protocol(g, wind)}`;
  }
  el.onclick = (event) => {
    const button = event.target.closest("button");
    if (!button || !el.contains(button)) return;
    if (button.hasAttribute("data-world-choice")) {
      game.choose(Number(button.dataset.worldChoice));
      paint();
      const focus = el.querySelector(".world-verdict h3");
      focus?.focus({ preventScroll: true });
      focus?.scrollIntoView({ block: "nearest" });
    } else if (
      button.hasAttribute("data-world-next") ||
      button.hasAttribute("data-world-reset") ||
      button.hasAttribute("data-world-new")
    ) {
      if (button.hasAttribute("data-world-next")) game.next();
      else
        game = new Game(
          button.hasAttribute("data-world-new")
            ? (Math.imul(game.seed, 1664525) + 1013904223) >>> 0
            : game.seed,
        );
      paint();
      el.querySelector("[data-world-prompt]")?.focus({ preventScroll: true });
      el.querySelector(".world-turn").scrollIntoView({ block: "start" });
    }
  };
  paint();
}
