import { sheet, icon } from "./ui.js?v=f6eaa61482c8";
import { LongBandit, rounds, evidence } from "./long-bandit.mjs?v=f6eaa61482c8";
import { downloadStudy } from "./study-export.js?v=f6eaa61482c8";

const letters = ["A", "B", "C"];
const fmt = (n) =>
  Number(n).toLocaleString("ru-RU", { maximumFractionDigits: 2 });

// Ticks show the observed share of wins. An untried arm has no needle.
const ticks = Array.from(
  { length: 21 },
  (_, i) =>
    `<path transform="rotate(${(i - 10) * 7} 80 82)" d="M80 18v${i % 5 ? 4 : 8}" stroke-width="${i % 5 ? 1 : 1.75}"/>`,
).join("");

export function armDial(letter, wins, attempts) {
  const ratio = attempts ? wins / attempts : null;
  return `<span class="arm-dial" aria-hidden="true">
    <strong>${letter}</strong>
    <svg viewBox="0 0 160 94" fill="none">
      <path d="M4 86V79a76 76 0 0 1 152 0v7Z" stroke="#ad8253" stroke-width="2.5" fill="#efe9d4"/>
      <path d="M9 85v-6a71 71 0 0 1 142 0v6" stroke="#fff9eb" stroke-width="3"/>
      <g stroke="#35584a">${ticks}</g>
      <g fill="#344b3b" font-size="12" font-weight="550" text-anchor="middle">
        <text x="20" y="79">0</text><text x="80" y="15">50</text><text x="139" y="79">100</text>
      </g>
      ${ratio === null ? "" : `<path transform="rotate(${(ratio - 0.5) * 140} 80 82)" d="M77 81 80 20 83 81Z" stroke="#903b24" stroke-linejoin="round" fill="#b14b29"/>`}
      <circle cx="80" cy="82" r="9" stroke="#cfac76" stroke-width="3" fill="#264837"/>
    </svg>
    <b>${ratio === null ? "—" : Math.round(ratio * 100) + "%"}</b>
  </span>`;
}

export function armKey(letter) {
  return `<span class="arm-key"><span>Выбрать ${letter}</span>${icon("arrow")}</span>`;
}

function outcome(game) {
  const r = game.report();
  const players = [
    ["Вы", game],
    ["Вся история", game.baseline("all")],
    ["Последние 7 ходов с разведкой", game.baseline("recent")],
  ];
  const rows = players.map(([name, run]) => ({
    name,
    ...run.report(),
    history: run.history,
  }));
  const hit =
    r.lag < 0
      ? "Вы ни разу не проверили нового лидера после смены."
      : r.lag === 0
        ? "Вы выбрали нового лидера сразу после смены."
        : `Прежде чем проверить нового лидера, вы сделали ещё ${r.lag} ходов.`;
  return {
    rows,
    html: `<h2 tabindex="-1" data-end>Итог — ${r.score} из ${rounds + 2}</h2>
    <p>Перед ходом ${r.at + 1} автоматы ${letters[r.first]} и ${letters[r.last]} поменялись шансами. Сначала у ${letters[r.first]} было 80%, затем 20%. ${hit}</p>
    <div class="lb-reveal"><b>До смены · ${letters[r.first]}</b><span>После · ${letters[r.last]}</span></div>
    <div class="lb-history">${game.history.map((v, i) => `<button data-lb-rewind="${i}" class="${i === r.at ? "switch" : ""}" aria-label="Вернуться к ходу ${i + 1}, автомат ${letters[v.arm]}, очков ${v.points}"><small>${i + 1}</small>${letters[v.arm]}<b>${v.boost ? "×2 · " : ""}+${v.points}</b></button>`).join("")}</div>
    <small>Нажмите на ход, чтобы переиграть с него. Теперь вы знаете момент смены, поэтому повторная игра будет с подсказкой.</small>
    <div class="scroll" tabindex="0"><table><caption>Одни и те же условия, у каждого своя история</caption>
    <thead><tr><th>Игрок</th><th>Очки</th><th>По шансам</th></tr></thead>
    <tbody>${rows.map((v) => `<tr><th>${v.name}</th><td>${v.score}</td><td>${fmt(v.expected)}</td></tr>`).join("")}</tbody></table></div>
    <p>«По шансам» — сумма реальных вероятностей на выбранных вами ходах с учётом удвоений. Разница с очками показывает влияние удачи в этом эпизоде. ${game.remaining ? `Осталось удвоений — ${game.remaining}. В следующей игре используйте их до финиша.` : "Оба удвоения использованы."}</p>
    <div class="lb-actions"><button data-lb-new>Новая игра</button><button data-lb-repeat>Те же условия</button>
    <button data-lb-export>Скачать результаты</button><a href="#bandit">В радиорубку</a></div>`,
  };
}

export function mountLongBandit(el) {
  let game = new LongBandit();
  let result;
  function draw() {
    const t = game.history.length;
    const last = game.history.at(-1);
    result = game.done ? outcome(game) : null;
    el.innerHTML = `<div class="lb">
      <div class="turn-topline"><span>${game.done ? "Финиш" : `Ход ${t + 1} из ${rounds}`}</span><b>Очки · ${game.score}</b></div>
      <div class="lb-meter"><i style="width:${(t / rounds) * 100}%"></i></div>
      ${
        game.done
          ? result.html
          : `<p>Шансы на очко — 80%, 50% и 20%. Какой из них у кого, вы не знаете. Между 8-м и 14-м ходом лучший и худший автоматы поменяются шансами.</p>
      <div class="lb-status" role="status">${last ? `Ход ${t} · ${letters[last.arm]} ${last.boost ? "с удвоением" : ""} принёс ${last.points}. ${last.hit ? "Зафиксирован выигрыш." : "Один промах ещё не означает, что лидер поменялся."}` : "Начните с любого автомата. Стрелка покажет долю побед по вашим попыткам."}</div>
      <label class="lb-boost"><input data-lb-boost type="checkbox" ${game.remaining ? "" : "disabled"}>Удвоить очки следующего хода · осталось ${game.remaining} из 2</label>
      <div class="lb-machines">${letters
        .map((name, i) => {
          const stats = evidence(game.history, i);
          const recent = evidence(game.history.slice(-7), i);
          return `<button data-lb-arm="${i}" aria-label="${name}. Выигрышей ${stats.wins} из ${stats.count}, за 7 ходов ${recent.wins} из ${recent.count}">
          ${armDial(name, stats.wins, stats.count)}
          <span class="arm-stats">
            <b>${stats.count ? `${stats.wins} из ${stats.count}` : "Нет проб"}</b>
            <span class="lb-dots" aria-hidden="true">${stats.observations.map((v) => `<i class="${v.hit ? "hit" : ""}"></i>`).join("")}</span>
            <span class="arm-window">За 7 ходов <b>${recent.count ? `${recent.wins} из ${recent.count}` : "—"}</b></span>
          </span>${armKey(name)}</button>`;
        })
        .join("")}</div>
      <p class="lb-legend">Стрелка учитывает все ваши попытки. Нижняя строка — только последние 7 ходов игры. Полная точка означает выигрыш, пустая — промах. Удвоение тратится при любом исходе.</p>
      <div class="lb-actions"><button data-lb-rewind="${t - 1}" ${t ? "" : "disabled"}>Шаг назад</button><button data-lb-new>Новая игра</button></div>`
      }
      ${sheet(
        "bandit-rules",
        "Правила сравнения",
        `<p>Выплаты заданы заранее для каждого автомата и номера хода. Оба соперника знают только исходы своих нажатий. Первый выбирает максимальную сглаженную долю (победы + 1) / (попытки + 2). Второй берёт последние 7 ходов и добавляет бонус √(ln(1 + длина окна) / (2 × (попытки + 1))). При равенстве выбирают первый автомат.</p>
       <p>Оба удваивают очки, если за их период наблюдения у выбранного автомата хотя бы 3 пробы и не меньше 70% побед. Оставшиеся удвоения используют в конце. После игры можно открыть момент смены и проверить решения на одном и том же расписании.</p>`,
        { symbol: "book", title: `Как сравниваем игроков · seed ${game.seed}` },
      )}
    </div>`;
  }
  el.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-lb-export") && result) {
      downloadStudy("changing-bandit", {
        seed: game.seed,
        rounds,
        players: result.rows,
        schedule: game.schedule,
      });
      return;
    }
    if (b.hasAttribute("data-lb-arm")) {
      if (
        !game.play(
          Number(b.dataset.lbArm),
          el.querySelector("[data-lb-boost]").checked,
        )
      )
        return;
    } else if (b.hasAttribute("data-lb-new"))
      game = new LongBandit(crypto.getRandomValues(new Uint32Array(1))[0]);
    else if (b.hasAttribute("data-lb-repeat")) game = new LongBandit(game.seed);
    else if (b.hasAttribute("data-lb-rewind"))
      game.rewind(Number(b.dataset.lbRewind));
    else return;
    draw();
    el.querySelector(
      game.done ? "[data-end]" : `[data-lb-arm="${b.dataset.lbArm ?? 0}"]`,
    )?.focus({ preventScroll: true });
    if (game.done || !b.hasAttribute("data-lb-arm"))
      el.scrollIntoView({ block: "start" });
  };
  draw();
}
