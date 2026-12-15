import {
  lunches,
  lunchStudy,
  menus,
  packetPoints,
  prior,
} from "./lunch-model.mjs?v=635aeac41e47";
import { downloadStudy } from "./study-export.js?v=635aeac41e47";

export { menus, packetPoints, playLunches } from "./lunch-model.mjs?v=635aeac41e47";

const cafes = { home: "У дома", garden: "У сада" };
const fmt = (n) => n.toLocaleString("ru-RU", { maximumFractionDigits: 2 });
const arrow = `<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 10h15m-6-6 6 6-6 6"/></svg>`;

function choice(cafe, visits) {
  const values = [
    ...prior[cafe],
    ...visits.filter((v) => v.cafe === cafe).map((v) => v.points),
  ];
  const average = values.length
    ? fmt(values.reduce((a, b) => a + b) / values.length)
    : null;
  const label = cafe === "home" ? "В знакомое кафе" : "Попробовать новое";
  return `<button type="button" class="fl-choice fl-${cafe}" data-cafe="${cafe}">
    <span class="fl-shop" aria-hidden="true"></span>
    <span class="fl-choice-text"><strong>${cafes[cafe]}</strong>
    <span class="fl-rating">${average === null ? "Пока нет оценок" : `В среднем ${average} из 5`}</span>
    <span class="fl-marks">${values.length ? values.map((n) => `<i>${n}</i>`).join("") : '<i class="fl-mystery">?</i>'}</span>
    <b>${visits.length ? "Выбрать" : label} ${arrow}</b></span></button>`;
}

function calendar(visits) {
  return `<div class="fl-calendar" aria-label="Результаты по дням">${[
    1, 2, 3, 4,
  ]
    .map((day) => {
      const visit = visits[day - 1];
      return `<div ${day === visits.length + 1 ? 'aria-current="step"' : ""}>
      <span>День ${day}</span>${visit ? `<b>${visit.points} из 5</b>` : ""}</div>`;
    })
    .join("")}</div>`;
}

function decision(visits) {
  const last = visits.at(-1);
  const title = last
    ? `Обед ${visits.length + 1} из 4`
    : "Где сегодня <em>пообедать?</em>";
  const intro = last
    ? `<p>Вчера в «${cafes[last.cafe]}» вы получили <strong>${last.points} из 5</strong>. За все обеды у вас ${last.total} из ${visits.length * 5}.</p>
       <p>Ваш агент выбрал бы «${cafes[last.next]}». ${last.garden === null ? "Он доверяет только знакомым местам." : last.home === last.garden ? "Средние оценки равны, при ничьей он идёт в «У дома»." : "Там выше средняя оценка."} А вы?</p>`
    : `<p>У вас четыре дня и два кафе. В одном вы уже бывали, в другом ещё нет. За каждый обед вы получите от 1 до 5 баллов.</p>
       <p class="fl-instruction">Выберите кафе. Сможете набрать больше баллов, чем алгоритм?</p>`;
  return `<div class="fl-opening"><div class="fl-copy"><h1 tabindex="-1">${title}</h1>
    ${intro}${calendar(visits)}
    ${last ? '<button class="fl-skip" data-fl="compare">Доверить остальные дни агенту</button>' : ""}</div>
    <div class="fl-choices">${choice("home", visits)}${choice("garden", visits)}</div></div>`;
}

function comparison(menu, player) {
  const rows = [
    ["Без пробы", lunches(menu, ["home"])],
    ["С пробой", lunches(menu, ["garden"])],
  ];
  if (player) rows.unshift(["Ваш путь", player]);
  return `<div class="fl-table-wrap"><table class="fl-table">
    <caption>Баллы за обед по дням</caption><thead><tr><th scope="col">Стратегия</th>
    ${[1, 2, 3, 4].map((n) => `<th scope="col">${n}</th>`).join("")}<th scope="col">Итог</th></tr></thead>
    <tbody>${rows
      .map(
        ([name, path]) => `<tr><th scope="row">${name}</th>
      ${path.map((v) => `<td class="fl-${v.cafe}" title="Кафе «${cafes[v.cafe]}»">${v.points}<small>${cafes[v.cafe]}</small></td>`).join("")}
      <td class="fl-sum">${path.at(-1).total}</td></tr>`,
      )
      .join("")}</tbody></table></div>`;
}

function totals(actions) {
  const player = lunches(menus.first, actions);
  const score = player.at(-1).total;
  const baseline = lunches(menus.first, []).at(-1).total;
  const probe = lunches(menus.first, ["garden"]).at(-1).total;
  const result =
    score === probe
      ? "Вы сыграли вничью с агентом, который рискнул."
      : score > probe
        ? "Вы обошли обе стратегии агента."
        : "Агент, который рискнул, набрал больше.";
  return `<div class="fl-reading"><h1 tabindex="-1">Ваш итог — ${score} из 20</h1>
    <p>${actions.length < 4 ? `Начиная со дня №${actions.length + 1} за вас играл агент. ` : ""}${result} Сравним на одном и том же меню. Агент ходит в кафе с лучшей средней оценкой. В варианте с пробой он сначала заглядывает в «У сада».</p>
    ${comparison(menus.first, player)}
    <p>За первый обед в «У сада» агент получил на балл меньше. Зато он узнал, что там вкусно, и вернулся. За четыре дня проба принесла <strong>ещё ${probe - baseline} балла</strong> по сравнению с привычным выбором.</p>
    <details class="fl-other"><summary>А если первое впечатление обманет?</summary>
      <p>Меняем меню. В «У сада» агент получает единицу и больше туда не заходит. Так он пропускает две пятёрки подряд.</p>
      ${comparison(menus.other)}
    </details>
    <div class="fl-links"><button class="fl-next" data-fl="study">Проверить на 256 меню ${arrow}</button>
    <button class="fl-skip" data-fl="quiz">Перейти к задаче на связь</button>
    <button class="fl-skip" data-fl="restart">Сыграть заново</button></div></div>`;
}

function experiment() {
  return `<div class="fl-reading"><h1 tabindex="-1">Сколько дней отдать на пробу?</h1>
    <p>Настройте агента. Первые несколько дней он ходит в «У сада», затем выбирает кафе с лучшей средней оценкой. Сравним его с тем, кто всегда обедает в «У дома».</p>
    <div class="fl-controls">
      <label>Дней всего <output for="fl-days"></output><input id="fl-days" type="range" min="1" max="30" value="4"></label>
      <label>Из них на пробу <output for="fl-trials"></output><input id="fl-trials" type="range" min="0" max="4" value="1"></label>
    </div>
    <div class="fl-results" role="status" aria-atomic="true"></div>
    <details class="fl-other"><summary>Как устроена проверка</summary><p>Для каждого из 256 меню равновероятно выбираем среднее «У сада» — 2 или 4. У «У дома» оно всегда равно 3. Оценка за день равновероятно совпадает со средним или отличается на единицу вверх или вниз. Это учебная модель.</p>
    <p>Начальные оценки «У дома» — 2, 3 и 4. При равенстве агент идёт туда же. Оба правила получают одни и те же меню по дням, но видят только свои оценки. Начальное число генератора — 42. Двигая ползунки, вы меняете правила и срок, меню остаются прежними.</p>
    <button data-fl="download">Скачать результаты в JSON</button></details>
    <button class="fl-next" data-fl="quiz">Проверить идею в радиорубке ${arrow}</button></div>`;
}

function updateStudy(el) {
  const days = el.querySelector("#fl-days");
  const trials = el.querySelector("#fl-trials");
  trials.max = days.value;
  for (const input of [days, trials]) {
    input.parentElement.querySelector("output").value = input.value;
  }
  const study = lunchStudy(days.valueAsNumber, trials.valueAsNumber);
  const { controlMean, agentMean, wins, losses, ties } = study;
  const delta = agentMean - controlMean;
  let lesson =
    "Меняйте число проб. Иногда агент получает плохую первую оценку и слишком рано уходит из хорошего кафе.";
  if (!study.trials)
    lesson =
      "Без пробы агент ни разу не увидит оценку второго кафе. Оба правила совпадают.";
  else if (study.days === study.trials)
    lesson =
      "После проб не осталось ни одного решения. Разницу создали сами обеды. Информацией агент воспользоваться не успел.";
  el.querySelector(".fl-results").innerHTML = `<h2>В среднем за весь срок</h2>
    <div class="fl-means"><span>Ваш агент <strong>${fmt(agentMean)}</strong></span>
    <span>Всегда «У дома» <strong>${fmt(controlMean)}</strong></span>
    <span>Разница <strong>${delta > 0 ? "+" : ""}${fmt(delta)}</strong></span></div>
    <div class="fl-bar" aria-hidden="true"><i style="flex:${wins}"></i><i style="flex:${ties}"></i><i style="flex:${losses}"></i></div>
    <div class="fl-outcomes"><span>Победы ${wins}</span><span>Ничьи ${ties}</span><span>Поражения ${losses}</span></div>
    <p>${lesson}</p>`;
  return study;
}

function transfer() {
  return `<div class="fl-reading"><h1 tabindex="-1">Осталась одна передача</h1>
    <p>Вы в радиорубке. Канал уже выбран. Доставка последнего пакета принесёт 5 баллов. Обычная квитанция придёт в конце смены, ускоренная стоит 1 балл и придёт сразу. На саму доставку скорость квитанции не влияет.</p>
    <h2>Как получить больше баллов?</h2>
    <div class="fl-answers"><button type="button" data-packet="normal">Дождаться обычной квитанции</button><button type="button" data-packet="fast">Купить ускоренную квитанцию</button></div></div>`;
}

function finish(express) {
  return `<div class="fl-reading"><h1 tabindex="-1">${express ? "Быстрый ответ стоил лишний балл" : "Вы сэкономили балл"}</h1>
    <p>Если пакет дошёл, обычная квитанция дала бы ${packetPoints(true, false)} баллов, ускоренная — ${packetPoints(true, true)}. Если потерялся, итог был бы 0 или −1. Других отправок нет, использовать ранний ответ больше негде.</p>
    <p>С обедами всё иначе. После первой пробы оставалось три выбора. В обучении с подкреплением такую пробу называют <strong>разведкой</strong>. Агент жертвует частью возможной награды сейчас, если новые сведения могут улучшить его будущие решения.</p>
    <p>Дальше попробуйте обыграть агента, у которого есть история выигрышей трёх автоматов.</p>
    <a class="fl-next" href="#bandit-basics">Попробовать три автомата ${arrow}</a>
    <div class="fl-links"><button class="fl-skip" data-fl="restart">Пройти обеды ещё раз</button><a href="#bandit">Полная миссия в радиорубке</a></div></div>`;
}

export function mountFirstLesson(el) {
  el.classList.add("lunch-lesson");
  let actions = [];
  let study;
  function show(view) {
    el.innerHTML = view;
    el.querySelector("h1").focus({ preventScroll: true });
    if (el.getBoundingClientRect().top < 0)
      el.scrollIntoView({ block: "start" });
  }
  el.addEventListener("input", (e) => {
    if (e.target.matches('input[type="range"]')) study = updateStudy(el);
  });
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || !el.contains(b)) return;
    if (Object.hasOwn(cafes, b.dataset.cafe)) {
      actions.push(b.dataset.cafe);
      if (actions.length === 4) show(totals(actions));
      else
        show(decision(lunches(menus.first, actions).slice(0, actions.length)));
    } else if (b.dataset.fl === "compare") {
      show(totals(actions));
    } else if (b.dataset.fl === "study") {
      show(experiment());
      study = updateStudy(el);
    } else if (b.dataset.fl === "download") {
      downloadStudy("cafes", study);
    } else if (b.dataset.fl === "quiz") {
      show(transfer());
    } else if (b.dataset.packet) {
      show(finish(b.dataset.packet === "fast"));
    } else if (b.dataset.fl === "restart") {
      actions = [];
      show(decision([]));
    }
  });
  el.innerHTML = decision([]);
}
