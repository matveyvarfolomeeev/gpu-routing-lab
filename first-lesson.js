const HOME = "home",
  GARDEN = "garden";
const cafes = { home: "У дома", garden: "У сада" };
const prior = { home: [2, 3, 4], garden: [] };

// Potential ratings are fixed by café and calendar day, including unobserved visits.
export const menus = {
  first: { home: [5, 2, 3, 3], garden: [4, 5, 4, 4] },
  other: { home: [4, 3, 5, 4], garden: [1, 5, 5, 4] },
};

const mean = (samples) =>
  samples.length
    ? samples.reduce((sum, n) => sum + n, 0) / samples.length
    : -Infinity;

function nextCafe(history) {
  return mean(history.garden) > mean(history.home) ? GARDEN : HOME;
}

export function playLunches(menu, firstCafe) {
  const history = { home: prior.home.slice(), garden: prior.garden.slice() };
  const visits = [];
  let total = 0;
  let cafe = firstCafe;
  for (let day = 0; day < menu.home.length; day++) {
    const points = menu[cafe][day];
    history[cafe].push(points);
    total += points;
    const next = nextCafe(history);
    visits.push({ cafe, points, total, next });
    cafe = next;
  }
  return visits;
}

export function packetPoints(delivered, express) {
  return (delivered ? 5 : 0) - Number(express);
}

function storefront(cafe) {
  return `<span class="fl-shop fl-shop-${cafe}" aria-hidden="true">
    <i class="fl-sun"></i><i class="fl-pavement"></i>
    <span class="fl-building"><i class="fl-roof"></i><i class="fl-window"></i><i class="fl-door"></i></span>
    <i class="fl-shrub"></i></span>`;
}

function choice(cafe) {
  const familiar = cafe === HOME;
  return `<button type="button" class="fl-choice" data-cafe="${cafe}">
    ${storefront(cafe)}<span class="fl-choice-text"><strong>«${cafes[cafe]}»</strong>
    <span>${familiar ? "Ваши прошлые оценки" : "Вы здесь ещё не ели"}</span>
    <span class="fl-marks">${familiar ? prior.home.map((n) => `<i>${n}</i>`).join("") : '<i class="fl-mystery">?</i>'}</span>
    <b>${familiar ? "В знакомое кафе" : "Попробовать новое"} <span aria-hidden="true">→</span></b></span></button>`;
}

function comparison(menu) {
  const paths = [playLunches(menu, HOME), playLunches(menu, GARDEN)];
  return `<div class="fl-table-wrap"><table class="fl-table">
    <caption>Баллы за обед по дням</caption><thead><tr><th scope="col">Первый выбор</th>
    ${[1, 2, 3, 4].map((n) => `<th scope="col">${n}</th>`).join("")}<th scope="col">Всего</th></tr></thead>
    <tbody>${paths
      .map(
        (
          path,
          i,
        ) => `<tr><th scope="row">${i ? "Новое кафе" : "Знакомое кафе"}</th>
      ${path.map((v) => `<td class="fl-${v.cafe}" title="Кафе «${cafes[v.cafe]}»"><span aria-hidden="true">${v.points}</span><span class="fl-sr">«${cafes[v.cafe]}», ${v.points} из 5</span></td>`).join("")}
      <td class="fl-sum">${path.at(-1).total}</td></tr>`,
      )
      .join("")}</tbody></table>
    <div class="fl-key"><span class="fl-home">«У дома»</span><span class="fl-garden">«У сада»</span></div></div>`;
}

function decision() {
  return `<div class="fl-opening"><div class="fl-copy"><h1 tabindex="-1">Где пообедать сегодня?</h1>
    <p>Вы сделаете первый выбор, а затем увидите, как программа учится на вашем опыте. Впереди четыре обеда. За вкус каждого можно получить от 1 до 5 баллов. Цель — набрать побольше за все четыре дня.</p>
    <p class="fl-instruction">Выберите кафе для первого обеда.</p></div>
    <div class="fl-choices">${choice(HOME)}${choice(GARDEN)}</div></div>`;
}

function receipt(pick) {
  const first = playLunches(menus.first, pick)[0];
  const tried = pick === GARDEN;
  return `<div class="fl-reading"><h1 tabindex="-1">Первый обед в «${cafes[pick]}»</h1>
    <div class="fl-receipt"><strong>${first.points}<small> из 5</small></strong><span>Ваша оценка сегодня</span></div>
    <p>${tried ? "У нового кафе появилась первая оценка — 4. Это выше среднего знакомого кафе (3)." : "Знакомое кафе получило 5. Теперь его средняя оценка — 3,5. О кафе «У сада» вы по-прежнему ничего не знаете."}</p>
    <p>Следующие три дня за вас выбирает <strong>агент</strong>. Оценка обеда — его награда. Правило простое: идти туда, где средняя оценка среди посещённых кафе выше. Завтра он пойдёт в «${cafes[first.next]}».</p>
    <button class="fl-next" data-fl="compare">Сравнить оба пути за четыре дня <span aria-hidden="true">→</span></button></div>`;
}

function totals(pick) {
  const paths = [
    playLunches(menus.first, HOME),
    playLunches(menus.first, GARDEN),
  ];
  const other = [
    playLunches(menus.other, HOME),
    playLunches(menus.other, GARDEN),
  ];
  const delta = paths[1].at(-1).total - paths[0].at(-1).total;
  return `<div class="fl-reading"><h1 tabindex="-1">Что дала одна проба?</h1>
    <p>Ваш первый выбор — «${cafes[pick]}». Посмотрим, что было бы при другом выборе. Для каждого кафе в каждый из четырёх дней мы заранее задали оценку. В обоих прогонах они одинаковы.</p>
    ${comparison(menus.first)}
    <p>В первый день проба стоила одного балла. Зато агент узнал о кафе «У сада» и вернулся туда. За четыре дня путь с пробой принёс на <strong>${delta} балла больше</strong>.</p>
    <details class="fl-other"><summary>А если первый обед в новом кафе не понравился?</summary>
    <p>Проверим на другом меню. В новом кафе первый обед получил 1. По тому же правилу агент вернулся в знакомое кафе на все оставшиеся дни.</p>
    ${comparison(menus.other)}
    <p>Теперь путь с пробой дал ${other[1].at(-1).total} баллов, а путь через знакомое кафе — ${other[0].at(-1).total}. После оценки 1 агент больше не зашёл в новое кафе. Он так и не узнал, какими оказались бы следующие обеды там.</p></details>
    <button class="fl-next" data-fl="quiz">Проверить идею в другой задаче <span aria-hidden="true">→</span></button></div>`;
}

function transfer() {
  return `<div class="fl-reading"><h1 tabindex="-1">Осталась одна передача</h1>
    <p>Теперь вы в радиорубке. Канал уже выбран. Доставка последнего пакета принесёт 5 баллов. Обычная квитанция придёт в конце смены, ускоренная стоит 1 балл и придёт сразу. На саму доставку скорость квитанции не влияет.</p>
    <h2>Как получить больше баллов?</h2>
    <div class="fl-answers"><button type="button" data-packet="normal">Дождаться обычной квитанции</button><button type="button" data-packet="fast">Купить ускоренную квитанцию</button></div></div>`;
}

function finish(express) {
  return `<div class="fl-reading"><h1 tabindex="-1">Когда информация окупается?</h1>
    <p><strong>${express ? "Вы заплатили за быстрый ответ." : "Вы сэкономили балл."}</strong> Допустим, пакет дошёл. Обычная квитанция дала бы ${packetPoints(true, false)} баллов, ускоренная — ${packetPoints(true, true)}. Если пакет потерялся, итог был бы ${packetPoints(false, false)} или −1. Новых отправок уже нет: использовать ранний ответ больше негде.</p>
    <p>В опыте с обедами впереди оставались три выбора. Поэтому новая оценка могла изменить дальнейший путь. В этом и смысл <strong>разведки</strong> в обучении с подкреплением: иногда стоит испытать неизвестное действие ради следующих решений.</p>
    <p>Попробуйте теперь три автомата. Выберите один сами, затем посмотрите, какой выбрал бы агент и почему.</p>
    <a class="fl-next" href="#bandit-basics">Попробовать три автомата <span aria-hidden="true">→</span></a>
    <div class="fl-links"><button type="button" data-fl="restart">Пройти обеды ещё раз</button><a href="#bandit">Полная миссия в радиорубке</a></div></div>`;
}

const mounted = new WeakSet();
export function mountFirstLesson(el) {
  if (mounted.has(el)) return;
  mounted.add(el);
  el.classList.add("lunch-lesson");
  let pick = null;
  function show(view, focus = true) {
    el.innerHTML = view;
    if (focus) {
      const title = el.querySelector("h1");
      title.focus({ preventScroll: true });
      if (el.getBoundingClientRect().top < -12) {
        el.scrollIntoView({ block: "start" });
      }
    }
  }
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || !el.contains(b)) return;
    if ([HOME, GARDEN].includes(b.dataset.cafe)) {
      pick = b.dataset.cafe;
      show(receipt(pick));
    } else if (b.dataset.fl === "compare" && pick) {
      show(totals(pick));
    } else if (b.dataset.fl === "quiz") {
      show(transfer());
    } else if (b.dataset.packet) {
      show(finish(b.dataset.packet === "fast"));
    } else if (b.dataset.fl === "restart") {
      pick = null;
      show(decision());
    }
  });
  show(decision(), false);
}
