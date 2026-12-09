import {
  Bandit,
  Grid,
  moves,
  cols,
  rows,
  start,
  goal,
} from "./environments.mjs";
const fmt = (v) =>
  Number(v).toLocaleString("ru-RU", { maximumFractionDigits: 2 });
const arms = ["A", "B", "C"];
const bar = (id, label, min, max, step, value) =>
  `<label>${label}<input required type="number" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
export function environmentPage(el, mode) {
  const bandit = mode === "bandit";
  el.innerHTML = `<a href="#home">← Все среды</a><h1>${bandit ? "Три автомата" : "Тропа у обрыва"}</h1>
   <p>${bandit ? "Как найти лучший автомат, когда о наградах известно только из собственных попыток? Сравните жадный выбор и ε-жадную стратегию." : "Цель — добраться со старта до выхода. Каждый шаг стоит −1. Падение даёт −100 и возвращает на старт. Сравните, как Q-learning и SARSA учатся на рискованном коротком пути."}</p>
   <section><div class="bar">${bar(mode + "seed", "Seed", 0, 2147483647, 1, 42)}${bar(mode + "eps", "Вероятность разведки ε", 0, 1, 0.05, 0.1)}${bandit ? "" : bar("discount", "Дисконт γ", 0, 1, 0.05, 1)}<button data-reset>Начать заново</button></div>
   <div class="bar"><button class="primary" data-n="1">Один шаг</button><button data-n="${bandit ? 100 : 1000}">+${bandit ? 100 : 1000} шагов</button>${bandit ? "" : '<button data-n="10000">+10 000 шагов</button>'}</div><p class="experiment-hint">${bandit ? "Гипотеза: какая стратегия соберёт больше награды за 100 попыток? Проверьте несколько seed." : "Гипотеза: какая стратегия после 10 000 шагов проложит маршрут дальше от обрыва при ε = 0,1?"}</p></section>
   <div class="env-pair"></div><details><summary>${bandit ? "Открыть истинные вероятности" : "Почему стратегии учатся по-разному?"}</summary><p>${bandit ? "Вероятности единичной награды: A — 35%, B — 55%, C — 75%. Эти числа знает среда. Агент оценивает их по наблюдениям. При равных оценках обе стратегии выбирают случайно." : "Q-learning подставляет в цель лучшее доступное Q следующей клетки. SARSA подставляет Q действия, которое агент действительно собирается выполнить с учётом разведки. Вблизи обрыва случайный шаг опасен, поэтому оценки и маршруты могут различаться."}</p></details>
   <a class="next-env" href="${bandit ? "#grid" : "#course"}">${bandit ? "Следующая среда: тропа у обрыва" : "Перенести идею в планировщик GPU"} →</a>`;
  let agents;
  function reset() {
    const seed = Number(el.querySelector("#" + mode + "seed").value);
    agents = bandit
      ? [new Bandit(seed), new Bandit(seed)]
      : ["Q-learning", "SARSA"].map((m) => new Grid(m, seed));
    render();
  }
  function card(a, i) {
    if (bandit) {
      const last = a.last;
      return `<section><h2>${i ? "ε-жадная стратегия" : "Жадная стратегия"}</h2><p>${a.steps} попыток · награда ${a.total}</p><table><tr><th>Автомат</th><th>Попытки</th><th>Оценка Q</th></tr>${arms.map((name, j) => `<tr><th>${name}</th><td>${a.counts[j]}</td><td>${fmt(a.values[j])}</td></tr>`).join("")}</table><p>${last ? `${last.explore ? "Случайная проба" : "Выбор максимума Q"} → ${arms[last.action]}. Награда ${last.reward}. Новая оценка: ${fmt(last.before)} + (${last.reward} − ${fmt(last.before)}) / ${a.counts[last.action]} = ${fmt(a.values[last.action])}.` : "Все оценки начинаются с нуля."}</p></section>`;
    }
    const route = a.greedyPath(),
      last = a.last;
    return `<section><h2>${a.method}</h2><p>${a.steps} шагов · выходов ${a.episodes} · падений ${a.falls}</p><div class="env-grid" role="img" aria-label="Маршрут ${a.method}: ${route.status}, агент в клетке ${a.state + 1}">${Array.from({ length: rows * cols }, (_, s) => `<span class="${s > start && s < goal ? "cliff" : route.path.includes(s) ? "path" : ""} ${s === a.state ? "agent" : ""}">${s === a.state ? "●" : s === goal ? "В" : s === start ? "С" : s > start && s < goal ? "×" : route.path.includes(s) ? moves[a.q[s].indexOf(Math.max(...a.q[s]))] : "·"}</span>`).join("")}</div><small>● агент · С старт · В выход · × обрыв. Стрелки — жадный маршрут со старта (${route.status}). При равенстве на схеме берётся первая стрелка.</small><h3>Последний переход</h3><p>${last ? `Клетка ${last.state + 1}, действие ${moves[last.action]} (${last.explore ? "разведка" : "по оценке"}). Награда ${last.reward}. ${last.done ? "Достигнут выход." : a.method === "SARSA" ? "Следующее действие " + moves[last.nextAction] + "." : "Для цели берётся максимум Q."} Цель: ${last.reward} + ${fmt(Number(el.querySelector("#discount").value))} × ${fmt(last.future)} = ${fmt(last.target)}. Обновление: ${fmt(last.old)} + 0,2 × (${fmt(last.target)} − ${fmt(last.old)}) = ${fmt(last.updated)}.` : "Сделайте шаг, чтобы увидеть изменение одной оценки."}</p></section>`;
  }
  function render() {
    el.querySelector(".env-pair").innerHTML = agents.map(card).join("");
  }
  for (const input of el.querySelectorAll("input"))
    input.onchange = () => {
      if (input.reportValidity()) reset();
    };
  el.querySelector("[data-reset]").onclick = reset;
  for (const b of el.querySelectorAll("[data-n]"))
    b.onclick = () => {
      for (const input of el.querySelectorAll("input"))
        if (!input.reportValidity()) return;
      const eps = Number(el.querySelector("#" + mode + "eps").value);
      for (let n = 0; n < Number(b.dataset.n); n++)
        agents.forEach((a, i) =>
          a.step(
            bandit && !i ? 0 : eps,
            bandit ? 0 : Number(el.querySelector("#discount").value),
          ),
        );
      render();
    };
  reset();
}
