import { panelTabs, sheet } from "./ui.js?v=f6eaa61482c8";
import { downloadStudy } from "./study-export.js?v=f6eaa61482c8";
import { missionMetrics } from "./challenge.mjs?v=f6eaa61482c8";
import {
  RadioMission,
  WindDispatch,
  radioNames,
  radioPolicies,
  radioScenarios,
  windActions,
  windSites,
  windScenarios,
  windPolicies,
  contract,
  shortageFee,
  windPreview,
  SCANS,
  CAPACITY,
  scanFee,
  WIND_HOURS,
  replayPolicy,
  batchStudy,
  pairedInterval,
  pairedStudyData,
} from "./uncertainty-model.mjs?v=f6eaa61482c8";

const fmt = (x, n = 1) =>
  Number(x).toLocaleString("ru-RU", { maximumFractionDigits: n });
const pc = (x) => fmt(100 * x, 0) + "%";
const signed = (x) => (x > 0 ? "+" : "") + fmt(x);
const radioLabels = ["Низкая", "Средняя", "Высокая"];
const radioIds = ["ucb", "ts", "pool"],
  windIds = ["plan", "near"];
const slot = (i, n) =>
  `<div class="um-progress" role="progressbar" aria-valuenow="${i}" aria-valuemin="0" aria-valuemax="${n}" aria-label="Пройдено ${i} из ${n}"><span style="width:${(100 * i) / n}%"></span></div>`;
const radioAct = (a) => radioLabels[a % 3] + (a >= 3 ? " · экспресс" : "");
function dataTable(title, headers, rows) {
  return `<div class="um-table" tabindex="0"><table><caption>${title}</caption><thead><tr>${headers.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows
    .map(
      (r) =>
        `<tr><th scope="row">${r[0]}</th>${r
          .slice(1)
          .map((v) => `<td>${v}</td>`)
          .join("")}</tr>`,
    )
    .join("")}</tbody></table></div>`;
}
const inks = ["#e6b07f", "#9fc8bb", "#d0ca85"];
function distance(a, b) {
  return (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}
function contextMap(g, current) {
  const X = (x) => 24 + (x + 1) * 137,
    Y = (y) => 98 - (y + 1) * 43;
  return `<svg class="um-context-map" viewBox="0 0 328 118" role="img" aria-label="Подтверждённые пакеты на плоскости рельефа и помех; плюс показывает текущий контекст">
 <path d="M24 12V98H298 M24 55H298 M161 12V98" fill="none" stroke="#667f6f" stroke-width=".8"/>
 <text x="298" y="113" text-anchor="end">Рельеф →</text><text x="24" y="9">Помехи ↑</text>
 ${g.acks.map((a) => `<circle cx="${X(a.x[1])}" cy="${Y(a.x[2])}" r="3" fill="${a.ack ? inks[a.arm] : "#1d3930"}" stroke="${inks[a.arm]}" stroke-width="1.5"/>`).join("")}
 <path d="M${X(current[1]) - 6} ${Y(current[2])}h12 M${X(current[1])} ${Y(current[2]) - 6}v12" fill="none" stroke="#fff9df" stroke-width="2.6"/></svg>`;
}
function radioStation(g) {
  const shown = g.result?.t ?? g.turn,
    x = g.context(shown);
  return `<figure class="um-instrument radio-map"><figcaption><strong>Условия передачи</strong><span>Передача ${shown + 1} / ${g.length}</span></figcaption>
 <div class="um-context-head"><span>Рельеф <b>${signed(x[1])}</b></span><span>Помехи <b>${signed(x[2])}</b></span></div>
 ${contextMap(g, x)}
 <div class="um-context-legend"><span>Плюс — текущий контакт</span><span>● Доставка · ○ Потеря</span></div>
 <div class="um-near">${radioLabels
   .map((label, i) => {
     const nearest = g.acks
       .filter((p) => p.arm === i)
       .sort((a, b) => distance(a.x, x) - distance(b.x, x))
       .slice(0, 3);
     return `<div><i style="background:${inks[i]}"></i>${label}<b>${nearest.filter((p) => p.ack).length}/${nearest.length}</b></div>`;
   })
   .join(
     "",
   )}</div><small class="um-near-note">Успешные доставки в трёх самых похожих условиях.</small>
 <div class="um-ledger"><span>Квитанции <b>${g.acks.length - 12}</b></span><span>В пути <b>${g.pending.length}</b></span><span>Экспресс <b>${3 - g.used} / 3</b></span></div></figure>`;
}
function radioEvidence(g) {
  const rows = g.arms.map((arm, i) => [
    radioLabels[i],
    arm.n,
    arm.success,
    pc(arm.success / Math.max(1, arm.n)),
  ]);
  return `<div class="um-log">${dataTable("Полученные ответы, включая 12 калибровочных", ["Канал", "Ответы", "Доставки", "Доля"], rows)}
 ${
   g.pending.length
     ? dataTable(
         "Ожидаемые квитанции",
         ["Передача", "Канал", "После передачи"],
         g.pending.map((r) => [r.from + 1, radioLabels[r.arm], r.due]),
       )
     : "<p>Все отправленные пакеты уже получили квитанции.</p>"
 }
 ${dataTable(
   "Последние подтверждения",
   ["Передача", "Рельеф", "Помехи", "Канал", "Ответ"],
   g.acks
     .slice(-8)
     .reverse()
     .map((v) => [
       v.from < 0 ? "Калибровка" : v.from + 1,
       signed(v.x[1]),
       signed(v.x[2]),
       radioLabels[v.arm],
       v.ack ? "Доставлен" : "Потерян",
     ]),
 )}</div>`;
}
function radioInput(g) {
  const due = g.turn + g.delay();
  const when =
    due >= g.length ? "после последнего выбора" : `перед передачей №${due + 1}`;
  const hint =
    g.turn === 0
      ? "Смотрите на три ближайших наблюдения по каждой частоте. Одинаковая доля побед означает, что по этому признаку лидера пока нет."
      : g.pending.length
        ? `В пути ${g.pending.length} квитанций. Пока они не пришли, их результаты неизвестны.`
        : "Все прошлые квитанции уже пришли.";
  return `<div class="um-input"><h2 data-um-focus tabindex="-1">Какой канал выбрать?</h2><p>Обычный ответ увидите <b>${when}</b>. Экспресс меняет только время получения ответа.</p>
 ${g.availableFast ? '<label class="um-boost"><input data-um-fast type="checkbox"> Получить ответ к следующему ходу за 1 балл</label>' : ""}
 <div class="um-buttons">${radioNames.map((name, i) => `<button data-um-action="${i}">${name} <span>→</span></button>`).join("")}</div>
 ${sheet(
   "signals",
   "Как читать график",
   `<p>Плюс — условия сейчас. Чем ближе к нему точка, тем больше совпадают рельеф и помехи. Цвет обозначает частоту, пустой кружок — потерю пакета.</p><p>${hint}</p>
 ${
   g.pending.length
     ? dataTable(
         "Когда узнаем результат",
         ["Пакет", "Частота", "После передачи"],
         g.pending.map((v) => [
           v.from + 1,
           radioLabels[v.arm],
           v.due >= g.length ? "в конце смены" : v.due,
         ]),
       )
     : ""
 }`,
   { symbol: "help", title: `Как читать точки и задержку?` },
 )}</div>`;
}
function radioReadout(g) {
  const r = g.result;
  const received = r.arrived.length
    ? r.arrived
        .map(
          (v) =>
            `№${v.from + 1}, ${radioLabels[v.arm].toLowerCase()}: ${v.ack ? "доставлен (+5)" : "потерян (0)"}`,
        )
        .join("; ")
    : "На этой отметке ответов ещё нет.";
  return `<div class="um-readout"><h3 data-um-focus tabindex="-1">Пакет №${r.t + 1} передан</h3><p>Ваш выбор — ${radioAct(r.action).toLowerCase()}. ${r.express ? "Списан 1 балл за ускорение. " : ""}${g.done ? "После закрытия станции дождались последних ответов. " : ""}${r.arrived.length ? "Ответы станции: " : ""}${received}</p>
 <div class="um-voices">${r.replies.map((v, i) => `<article><h4>${v.name}</h4><b>${radioAct(v.action)}</b><p>${i === 0 ? `Линейная оценка ${fmt(v.preds[v.arm].mu, 2)} + бонус ${fmt(0.65 * v.preds[v.arm].sd, 2)} за неопределённость. Итоговый индекс ${fmt(v.scores[v.arm], 2)}.` : i === 1 ? `Выборка линейного отклика ${fmt(v.scores[v.arm], 2)} оказалась наибольшей. Средняя оценка канала ${fmt(v.preds[v.arm].mu, 2)}, масштаб разброса ${fmt(0.42 * v.preds[v.arm].sd, 2)}.` : `Сглаженная доля успехов ${pc(v.scores[v.arm])} по всем прошлым типам местности. Контекст в этой оценке отсутствует.`}</p></article>`).join("")}</div>
 ${dataTable(
   "Оценки перед отправкой на вашем журнале",
   [
     "Канал",
     "Прогноз μ",
     "Неопределённость σ",
     "Индекс LinUCB",
     "Выборка Томпсона",
   ],
   r.replies[0].preds.map((v, i) => [
     radioLabels[i],
     fmt(v.mu, 2),
     fmt(v.sd, 2),
     fmt(r.replies[0].scores[i], 2),
     fmt(r.replies[1].scores[i], 2),
   ]),
 )}</div>`;
}
function windStation(g) {
  const t = g.result?.hour ?? g.hour;
  const c = contract(Math.min(t, WIND_HOURS - 1), g.scenario);
  const prior = g.result?.prior ?? g.belief;
  return `<figure class="um-instrument wind-console"><figcaption><strong>Баланс энергосистемы</strong><span>Час ${Math.min(t + 1, WIND_HOURS)} / ${WIND_HOURS}</span></figcaption>
 <div class="um-instrument-body"><div class="um-demand"><b>Поставка (МВт·ч) и цена излишка по часам</b><div class="um-columns">${Array.from({ length: WIND_HOURS }, (_, i) => `<div class="${i === t ? "active" : ""}"><span class="um-hourbars"><i style="height:${contract(i, g.scenario).demand * 14}px"></i><i style="height:${contract(i, g.scenario).price * 14}px"></i></span><small>${i + 1}</small></div>`).join("")}</div><small>Зелёный — обязательная поставка, медный — цена излишка.</small></div>
 <div class="um-energy"><div class="um-charge" role="meter" aria-valuemin="0" aria-valuemax="4" aria-valuenow="${g.soc}" aria-label="Заряд ${g.soc} из 4">${Array.from({ length: CAPACITY }, (_, i) => `<i class="${i < g.soc ? "full" : ""}"></i>`).join("")}</div><b>${g.soc} / 4 МВт·ч</b></div></div>
 <div class="um-ledger"><span>Обязательство <b>${c.demand} МВт·ч</b></span><span>Цена излишка <b>${c.price} / МВт·ч</b></span><span>Радар <b>${g.scans} / ${SCANS}</b></span></div></figure>
 <div class="um-belief"><b>До выбора: ветер на берегу ${pc(prior)}</b><div><i style="width:${100 * prior}%"></i></div></div>`;
}
function windInput(g) {
  const outlook = windPreview(g);
  return `<div class="um-input"><h2 data-um-focus tabindex="-1">Где запустить турбину?</h2><p>${g.last === null ? "Первое подключение бесплатно." : `Подключена площадка «${windSites[g.last]}». Смена площадки стоит 0,8.`} Поставка даёт 3 балла за МВт·ч, дефицит стоит ${shortageFee(g.hour, g.scenario)}. Остаток можно сохранить или продать.</p>
  <div class="um-outlook"><b>Шанс получить 3 МВт·ч</b><span>Хребет ${pc(outlook[0].chance)}</span><span>Берег ${pc(outlook[1].chance)}</span></div>
 <div class="um-buttons wind">${windActions
   .slice(0, 4)
   .map(
     (name, i) =>
       `<button data-um-action="${i}">${name} <span>→</span></button>`,
   )
   .join("")}</div>
 ${g.scans > 0 && !g.scanned ? `<button class="um-scan" data-um-action="4">Радар · точность 89% · −${fmt(scanFee, 2)}</button>` : ""}
 ${sheet(
   "weather-pay",
   "Сравнить исходы",
   `<p>Ниже — прибыль за этот час и остаток в батарее. Турбина даст либо 0, либо 3 МВт·ч. Продажа забирает весь избыток, в том числе из батареи. Радар уточняет прогноз без потери часа.</p>
 ${dataTable(
   "Возможные исходы · баллы / заряд",
   ["Выбор", "Если 0", "Если 3", "Средний балл"],
   outlook.map((v) => [
     v.name,
     ...[v.still, v.windy].map((x) => signed(x.profit) + " / " + x.stored),
     fmt(v.mean, 2),
   ]),
 )}
 <p>Самый выгодный ход на один час может оставить вас без запаса перед пиком.</p>`,
   {
     symbol: "compare",
     title: `Что получится при ветре и без него?`,
     wide: true,
   },
 )}</div>`;
}
function windReadout(g) {
  const r = g.result,
    probe = r.action === 4;
  const intro = probe
    ? `Радар указывает на ${r.reading ? "берег" : "хребет"}. Вероятность берегового режима изменилась с ${pc(r.prior)} до ${pc(r.post)}. Час и заряд сохранены, плата ${fmt(scanFee, 2)} списана.`
    : `${windSites[r.site]}: получено ${r.generated} МВт·ч. В контракт ушло ${r.delivered}, продано ${r.sold}, в аккумуляторе ${r.stored}, сброшено ${r.spill}. Недопоставка ${r.shortage}. Прибыль за час ${signed(r.profit)}: поставка +${3 * r.delivered}, дефицит −${r.penalty}, продажа +${contract(r.hour, g.scenario).price * r.sold}, смена площадки −${fmt(0.8 * r.switching)}, конечный резерв +${r.salvage}. Вероятность берегового режима после замера ${pc(r.post)}, к следующему часу ${pc(r.nextBelief)}.`;
  return `<div class="um-readout"><h3 data-um-focus tabindex="-1">${probe ? "Поступила радиограмма" : "Баланс часа закрыт"}</h3><p>${intro}</p>
 <div class="um-voices">${r.replies
   .map(
     (reply, i) =>
       `<article><h4>${reply.name}</h4><b>${windActions[reply.action]}</b><p>${
         reply.action === 4
           ? `Цена разведки −${fmt(scanFee, 2)}; ожидаемая ценность лучшего решения после сигнала ${fmt(reply.choice.future, 2)}.`
           : i === 0
             ? `Ожидаемая прибыль часа ${fmt(reply.choice.immediate, 2)}, ценность будущих решений ${fmt(reply.choice.future, 2)}. Сумма ${fmt(reply.choice.total, 2)}.`
             : `Максимальная ожидаемая прибыль текущего часа ${fmt(reply.choice.total, 2)}. Будущая ценность резерва в этот расчёт не входит.`
       }</p></article>`,
   )
   .join("")}</div>
 ${dataTable(
   "Оценки действий на общей исходной вероятности",
   ["Ход", "Ближайшая поставка", "До конца смены"],
   r.replies[0].estimates.map((v, i) => [
     windActions[v.action],
     fmt(r.replies[1].estimates[i].total, 2),
     fmt(v.total, 2),
   ]),
 )}</div>`;
}
function methods(radio) {
  return radio
    ? `<p>У каждого канала своя линейная модель по признакам [1, рельеф, помехи]. Начальная точность I и средний отклик 0,5. После получения квитанции обновляются A ← A + xxᵀ и b ← b + rx по контексту отправки. LinUCB использует xᵀA⁻¹b + 0,65√(xᵀA⁻¹x). Томпсон берёт случайную нормальную оценку с тем же центром и масштабом 0,42√(xᵀA⁻¹x). Это гауссовская аппроксимация бинарного отклика; линейный индекс может выходить за диапазон 0–1.</p><p>Общее правило экспресс-запроса у советников: в этом канале есть квитанция в пути, неопределённость больше 0,46, есть свободный запрос и ускорение позволяет учиться дальше. Сценарий «Прямой ответ» меняет только задержку. Все измерения в этой смене синтетические.</p><p><a href="https://arxiv.org/abs/1003.0146" target="_blank" rel="noopener">Li et al. · LinUCB ↗</a> · <a href="https://arxiv.org/abs/1209.3352" target="_blank" rel="noopener">Agrawal &amp; Goyal · линейный Томпсон ↗</a> · <a href="https://proceedings.mlr.press/v28/joulani13.html" target="_blank" rel="noopener">Joulani et al. · задержка наблюдений ↗</a></p>`
    : `<p>У ветра два скрытых режима. Вероятность сохранить режим в следующий час 85%. На благоприятной площадке вероятность получить 3 МВт·ч равна 86%, на другой — 22%; иначе выработка нулевая. Радар верно определяет текущий режим в 89% случаев. После наблюдения обновляем вероятность по Байесу, затем учитываем возможную смену ветра.</p><p>Доставка приносит 3 за МВт·ч, недопоставка стоит 5, а в часы пикового спроса в испытании «Два пика спроса» — 9. Смена площадки — 0,8. Исполнение обеспечивают генерация и аккумулятор. При полной батарее избыток в режиме запаса сбрасывается. В конце резерв оценивается по 1 за МВт·ч. Планировщик решает уравнение Беллмана назад на сетке из 33 значений вероятности с интерполяцией. Второй советник планирует только текущий час. Обеим политикам известен закон среды; фактический ветер и будущие измерения скрыты.</p><p><a href="https://cs.brown.edu/research/pubs/techreports/reports/CS-96-08.html" target="_blank" rel="noopener">Kaelbling, Littman &amp; Cassandra · планирование при частичной наблюдаемости ↗</a></p>`;
}

function studyView(radio, study) {
  const [first, second] = study.rows;
  const [lo, hi] = pairedInterval(first.scores, second.scores);
  const paired = first.scores.map((v, i) => v - second.scores[i]);
  const avg = paired.reduce((s, v) => s + v, 0) / paired.length;
  const wins = paired.filter((x) => x > 1e-8).length,
    losses = paired.filter((x) => x < -1e-8).length;
  const main =
    dataTable(
      `32 независимых прогона каждой политики · seed ${study.base}–${study.base + 31}`,
      [
        "Политика",
        "Средний счёт",
        radio ? "Псевдосожаление" : "Средняя недопоставка",
      ],
      study.rows.map((r) => [r.name, fmt(r.score, 2), fmt(r.secondary, 2)]),
    ) +
    `<p>На парных трассах «${first.name}» опередила «${second.name}» ${wins} раз, уступила ${losses} раз. Средняя разность ${signed(avg)}; парный 95% бутстрэп-интервал [${fmt(lo, 2)}; ${fmt(hi, 2)}] по 2 000 перевыборкам смен. ${radio ? "Псевдосожаление — потеря ожидаемых баллов относительно выбора лучшего канала при известной модели, включая цену экспресс-квитанций." : "Каждая политика видела показания только своей площадки и купленного радара."}</p>`;
  const alternate = study.alternate.scenario;
  const alt = study.alternate;
  return (
    main +
    dataTable(
      "Смена одного условия на тех же 32 seed",
      [
        "Политика",
        (radio ? radioScenarios : windScenarios)[study.scenario],
        (radio ? radioScenarios : windScenarios)[alternate],
        "Разность",
      ],
      study.rows.map((r, i) => [
        r.name,
        fmt(r.score, 2),
        fmt(alt.rows[i].score, 2),
        signed(alt.rows[i].score - r.score),
      ]),
    ) +
    `<p>${radio ? "В обоих сценариях одинаковы контексты, качество каналов и возможные доставки. Меняется срок получения обратной связи." : "В обоих протоколах одинаковая погода и точность радара. Меняется весь объявленный контракт: почасовые обязательства и цены излишка."}</p><button type="button" data-um-download>Скачать данные серии</button>`
  );
}

export function mountUncertaintyMission(
  el,
  route,
  { seed = 42, scenario, actions = [] } = {},
) {
  const radio = route === "bandit",
    Factory = radio ? RadioMission : WindDispatch;
  const scenarios = radio ? radioScenarios : windScenarios;
  let game = new Factory(Number(seed) >>> 0, scenario),
    played = [],
    emitted = false,
    study = null;
  function snapshot() {
    return { seed: game.seed, scenario: game.scenario, actions: [...played] };
  }
  el.rlSnapshot = snapshot;
  function conclusion() {
    if (radio) {
      const stale = game.history.filter((h) => h.due > h.t + 1).length;
      return `Из ${game.length} пакетов доставлено ${game.totalWins}. ${stale} отправок ждали ответа дольше одного такта. Вы купили ${game.used} экспресс-квитанций.`;
    }
    const probes = game.history.filter((h) => h.action === 4).length;
    return `Суммарная недопоставка ${fmt(game.shortage)} МВт·ч; использовано ${probes} измерений радара. В конце осталось ${game.soc} МВт·ч в резерве.`;
  }
  function auditLog() {
    const table = radio
      ? dataTable(
          "Модель доставки, открытая после смены",
          [
            "Пакет",
            "Ваш канал",
            "P доставки",
            "Лучший канал по модели",
            "Максимальная P",
          ],
          game.history.map((r) => {
            const probs = radioNames.map((_, i) => game.probability(r.t, i));
            const b = probs.indexOf(Math.max(...probs));
            return [
              r.t + 1,
              radioLabels[r.arm],
              pc(probs[r.arm]),
              radioLabels[b],
              pc(probs[b]),
            ];
          }),
        )
      : dataTable(
          "Скрытый ветер, открытый после смены",
          [
            "Час",
            "Режим",
            "P берега до пуска",
            "Команда",
            "Выработка",
            "Запас",
          ],
          game.history
            .filter((r) => r.action !== 4)
            .map((r) => [
              r.hour + 1,
              windSites[game.tape[r.hour].regime],
              pc(r.prior),
              windActions[r.action],
              r.generated,
              r.stored,
            ]),
        );
    return `<div class="um-audit">${table}</div>`;
  }
  function criticalTurn() {
    let best = 0,
      biggest = -1;
    game.history.forEach((v, i) => {
      const gap = radio
        ? 5 *
            (Math.max(...radioNames.map((_, a) => game.probability(v.t, a))) -
              game.probability(v.t, v.arm)) +
          Number(v.express)
        : v.replies[0].choice.total -
          v.replies[0].estimates.find((c) => c.action === v.action).total;
      if (gap > biggest) {
        biggest = gap;
        best = i;
      }
    });
    const row = game.history[best];
    return `<p>${
      radio
        ? `Наибольшая потеря ожидаемых баллов в передаче №${row.t + 1}: ${fmt(biggest, 2)} с учётом цены квитанции. Эта оценка использует скрытые параметры каналов после окончания смены.`
        : `Наибольший разрыв прогноза планировщика в час ${row.hour + 1}: ${fmt(biggest, 2)} балла между лучшей оценкой и оценкой вашего решения. Это ожидаемый эффект по модели.`
    }</p>
       <button data-um-fork="${best}">Переиграть с этого решения</button>`;
  }
  function complete() {
    if (!game.done || emitted) return;
    emitted = true;
    el.dispatchEvent(
      new CustomEvent("rl:result", {
        bubbles: true,
        detail: {
          ...snapshot(),
          metrics: missionMetrics(route, game),
          conclusion: conclusion(),
        },
      }),
    );
  }
  function uncertaintyPanels(independent) {
    const panels = [];
    if (game.done) {
      panels.push({
        id: "result",
        label: "Итог",
        icon: "target",
        html: `<section class="um-debrief"><h3>Разбор вашей смены</h3><p>${conclusion()}</p>${dataTable("Независимые прогоны целиком на вашей трассе", ["Участник", "Баллы"], [["Вы", fmt(game.score, 2)], ...independent])}${radio ? `<p>Потеря ожидаемых баллов относительно лучшего канала: ${fmt(game.regret, 2)}. Результат случайной доставки и ожидаемая потеря измеряют разные свойства решений.</p>` : ""}${criticalTurn()}</section>`,
      });
      panels.push({
        id: "hidden",
        label: "Скрытые данные",
        icon: "book",
        html: auditLog(),
      });
    }
    if (game.result)
      panels.push({
        id: "step",
        label: "Разбор хода",
        icon: "compare",
        html: radio ? radioReadout(game) : windReadout(game),
      });
    if (radio)
      panels.push({
        id: "log",
        label: "Журнал",
        icon: "history",
        html: radioEvidence(game),
      });
    panels.push({
      id: "setup",
      label: "Условия",
      icon: "adjust",
      html: `<div class="mission-config"><div class="nm-lab-controls"><label>Условия<select data-um-scenario>${Object.entries(
        scenarios,
      )
        .map(
          ([v, n]) =>
            `<option value="${v}" ${v === game.scenario ? "selected" : ""}>${n}</option>`,
        )
        .join(
          "",
        )}</select></label><label>Начальное число<input data-um-seed type="number" min="0" max="2147483647" step="1" value="${game.seed}"></label><button class="lab-main" data-um-reset>Начать заново</button></div>
      ${sheet("station-method", "Модель и источники", methods(radio), { wide: true })}</div>`,
    });
    panels.push({
      id: "benchmark",
      label: "Сравнение",
      icon: "series",
      html: `<div class="um-benchmark"><p>Каждый агент проживает смену от начала до конца со своими действиями и наблюдениями. Общие случайные условия фиксируются заранее.</p>
  ${study ? studyView(radio, study) : '<button class="lab-main" type="button" data-um-study>Сравнить на 32 трассах</button>'}</div>`,
    });
    return panelTabs("station", "Работа со сменой", panels);
  }
  function draw(focus = false) {
    const turn = radio ? game.turn : game.hour,
      max = radio ? game.length : WIND_HOURS;
    const title = radio ? "Радиорубка" : "Диспетчер ветропарка";
    const explanation = radio
      ? "Отправьте 16 пакетов. За доставку дают 5 баллов. Выбирайте частоту по рельефу и помехам. Квитанции приходят с задержкой."
      : "За 10 часов заработайте как можно больше на поставках энергии. Замеры ветра платные, а в батарее всего 4 МВт·ч.";
    const independent = game.done
      ? (radio ? radioIds : windIds).map((id, i) => [
          (radio ? radioPolicies : windPolicies)[i],
          fmt(replayPolicy(route, id, game.seed, game.scenario).score, 2),
        ])
      : [];
    el.innerHTML = `<article class="um-mission"><div class="um-heading"><h1>${title}</h1><p>${explanation}</p>${game.scenario === "blackout" ? '<p class="um-rule-note">После передач 5–11 обычных ответов не будет. Задержанные квитанции придут после 12-й передачи. Экспресс работает всё время.</p>' : game.scenario === "peaks" ? '<p class="um-rule-note">В часы 3–4 и 7–8 спрос поднимется до 3 МВт·ч, а штраф за недопоставку — до 9 за МВт·ч. Решите, сколько оставить в резерве.</p>' : ""}</div>
  <div class="um-position"><b>${scenarios[game.scenario]}</b><span>${turn} / ${max} · ${fmt(game.score, 2)} баллов</span></div>${slot(turn, max)}
  <div class="um-stage"><div>${radio ? radioStation(game) : windStation(game)}</div>
  <div>${!game.result ? (radio ? radioInput(game) : windInput(game)) : `<div class="um-summary"><h2>${game.done ? "Смена завершена" : radio ? "Пакет отправлен" : game.result.action === 4 ? "Радар уточнил прогноз" : "Поставка завершена"}</h2><p>${game.done ? conclusion() : radio ? `Канал — ${radioLabels[game.result.arm].toLowerCase()} частота. ${game.result.arrived.length ? `Пришло квитанций — ${game.result.arrived.length}. Из них успешных — ${game.result.arrived.filter((v) => v.ack).length}.` : "Новых квитанций пока нет."} ${game.result.express ? "За ускорение списан балл." : ""}` : game.result.action === 4 ? `Оценка вероятности ветра на берегу изменилась с ${pc(game.result.prior)} до ${pc(game.result.post)}. Час не потрачен.` : `Прибыль ${signed(game.result.profit)}. В батарее ${game.soc} из 4 МВт·ч. Дефицит за смену ${game.shortage} МВт·ч.`}</p><button class="primary" data-um-next>${game.done ? "Повторить на той же трассе" : "Следующее решение"} →</button></div>`}</div></div>
  ${uncertaintyPanels(independent)}</article>`;
    if (focus) {
      const field = el.querySelector(
        ".um-stage [data-um-focus], [data-panel]:not([hidden]) [data-um-focus],.um-debrief h3",
      );
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: "nearest" });
    }
  }
  function play(a) {
    if (!game.choose(a)) return;
    played.push(a);
    draw(true);
    if (game.done) complete();
    else el.dispatchEvent(new Event("rl:progress"));
  }
  // Replay links reconstruct only the prefix actually chosen by the visitor.
  for (const a of Array.isArray(actions) ? actions : []) {
    if (
      game.done ||
      !Number.isInteger(a) ||
      a < 0 ||
      a > (radio ? 5 : 4) ||
      (radio && a >= 3 && !game.availableFast) ||
      (!radio && a === 4 && (game.scanned || game.scans === 0))
    )
      break;
    if (game.result) game.next();
    if (!game.choose(a)) break;
    played.push(a);
  }
  el.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b || !el.contains(b)) return;
    if (b.hasAttribute("data-um-action")) {
      let a = Number(b.dataset.umAction);
      if (radio && el.querySelector("[data-um-fast]")?.checked) a += 3;
      play(a);
    } else if (b.hasAttribute("data-um-fork")) {
      const prefix = played.slice(0, Number(b.dataset.umFork));
      game = new Factory(game.seed, game.scenario);
      played = [];
      emitted = false;
      for (const a of prefix) {
        game.choose(a);
        played.push(a);
        game.next();
      }
      el.dispatchEvent(new Event("rl:progress"));
      draw(true);
    } else if (b.hasAttribute("data-um-next")) {
      if (game.done) {
        game = new Factory(game.seed, game.scenario);
        played = [];
        emitted = false;
        el.dispatchEvent(new Event("rl:progress"));
      } else game.next();
      draw(true);
    } else if (b.hasAttribute("data-um-study")) {
      study = batchStudy(route, game.scenario);
      study.scenario = game.scenario;
      const alternate = radio
        ? game.scenario === "relay"
          ? "direct"
          : "relay"
        : game.scenario === "evening"
          ? "stable"
          : "evening";
      study.alternate = batchStudy(route, alternate);
      const parent = b.closest("[data-panel]");
      b.replaceWith(
        document
          .createRange()
          .createContextualFragment(studyView(radio, study)),
      );
      parent.querySelector("table")?.scrollIntoView({ block: "nearest" });
    } else if (b.hasAttribute("data-um-download") && study) {
      downloadStudy(route, pairedStudyData(route, study));
    } else if (b.hasAttribute("data-um-reset")) {
      const input = el.querySelector("[data-um-seed]");
      if (!input.reportValidity() || input.value === "") return;
      game = new Factory(
        Number(input.value),
        el.querySelector("[data-um-scenario]").value,
      );
      played = [];
      emitted = false;
      study = null;
      el.dispatchEvent(new Event("rl:progress"));
      draw(true);
    }
  };
  draw();
}
