import { textPieces, END, sampleInterval } from "./decoder.mjs?v=f6eaa61482c8";
import { icon, sheet, panelTabs, choices } from "./ui.js?v=f6eaa61482c8";

export const prompts = [
  ["Робот и маяк", "Придумай историю про робота и маяк."],
  ["Награда", "Что такое награда?"],
  ["GRPO", "Как работает GRPO?"],
  ["PPO", "Как работает PPO?"],
  ["Обратная связь", "Что такое RLHF?"],
  ["Исследование", "Зачем агент пробует новое?"],
  ["Кот в дороге", "Однажды кот нашёл"],
  ["Сказка в космосе", "Придумай историю про сову и космос."],
];

const ratingNames = ["Плохо", "Слабо", "Приемлемо", "Хорошо", "Отлично"];
const names = { before: "До обучения", ppo: "PPO", grpo: "GRPO" };
const fmt = (n, d = 2) =>
  Number(Math.abs(n) < 1e-8 ? 0 : n).toLocaleString("ru-RU", {
    maximumFractionDigits: d,
  });
const sign = (n, d = 2) => (n > 1e-8 ? "+" : "") + fmt(n, d);
const pct = (p) =>
  p > 0 && p < 0.00001
    ? "<0,001%"
    : p < 1 && p > 0.99999
      ? ">99,999%"
      : fmt(100 * p, 3) + "%";
const diff = (a, b) =>
  Math.abs(a - b) < 0.00001 ? "≈ 0 п. п." : sign(100 * (a - b), 3) + " п. п.";
const escapeText = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const tokenLabel = (vocab, id) => (id === END ? "Стоп" : escapeText(vocab[id]));
const badge = (key) => `<span class="st-model ${key}">${names[key]}</span>`;
const num = (n) => String(n).padStart(2, "0");
const words = (vocab, tokens) => textPieces(vocab, tokens).join("");

export function gradeChoices(s, index, value) {
  const prior = s.report.ratings[index];
  const options = [1, 2, 3, 4, 5].map((k) => [k, String(k), k === prior]);
  const label = `Новая оценка вместо ${prior}`;
  return choices(
    "counterGrade",
    label,
    options,
    value ?? (prior === 3 ? 5 : 3),
  );
}

function warning(unknown) {
  if (!unknown.length) return "";
  return `<p class="st-warning">Незнакомые фрагменты заменены на &lt;unk&gt; — ${unknown.map(escapeText).join(", ")}.</p>`;
}

export function header(tab, ready) {
  const menu = [
    ["ballot", "Оценки"],
    ["compare", "Ответы"],
    ["tokens", "Токены"],
  ];
  return `<div class="st-tabs" role="group" aria-label="Этапы опыта">
    ${menu.map(([key, title], i) => `<button data-tab="${key}" aria-pressed="${tab === key}" ${i !== 0 && !ready ? "disabled" : ""}><span>${i + 1}</span>${title}</button>`).join("")}</div>`;
}

export function ballot(s) {
  const { config, batch, ratings, settings } = s;
  const list = batch.responses
    .map((tokens, i) => {
      const repeat = batch.responses.findIndex(
        (ids) => ids.join(".") === tokens.join("."),
      );
      const rating = ratings[i];
      return `<div class="st-paper-row" data-answer-row="${i}">
      <span class="st-order">${num(i + 1)}</span>
      <div class="st-answer-copy">${escapeText(words(config.vocab, tokens)) || "Модель сразу закончила ответ."}
      ${tokens.at(-1) !== END ? "<small>Достигнут предел в 40 токенов.</small>" : ""}
      ${repeat === i ? "" : `<small>Точная копия ответа ${num(repeat + 1)}. Оценка общая.</small>`}</div>
      <div class="st-stars" role="group" aria-label="Оценка ответа ${i + 1}">
        ${ratingNames.map((desc, j) => `<button data-index="${i}" data-score="${j + 1}" aria-label="${j + 1} из 5 · ${desc}" title="${desc}" aria-pressed="${rating === j + 1}">${j + 1}</button>`).join("")}
      </div></div>`;
    })
    .join("");
  const examples = prompts
    .map(
      ([topic, prompt], i) =>
        `<button type="button" class="st-example" data-prompt-id="${i}" data-dismiss><span>${topic}</span><b>${prompt}</b>${icon("arrow")}</button>`,
    )
    .join("");
  const parameters = [
    [
      "epochs",
      "Проходы по группе",
      [1, 2, 4, 6],
      "Сколько раз обновить веса по одним и тем же ответам.",
    ],
    [
      "rate",
      "Шаг Adam",
      [0.0001, 0.00025, 0.0005],
      "Слишком большой шаг может испортить связность текста.",
    ],
    [
      "epsilon",
      "Ограничение PPO-Clip",
      [0.1, 0.2, 0.3],
      "Ширина коридора для отношения вероятностей в обоих алгоритмах.",
    ],
    [
      "beta",
      "Штраф за расхождение KL",
      [0, 0.06, 0.2],
      "Чем больше значение, тем дороже уход от исходной модели.",
    ],
  ]
    .map(([key, title, values, help]) =>
      choices(
        key,
        title,
        values.map((v) => [v, fmt(v, 5)]),
        settings[key],
        help,
      ),
    )
    .join("");
  const settingsDialog = sheet(
    "training",
    "Параметры",
    `<div id="training-options">${parameters}</div><div class="lab-actions"><button class="lab-main" data-dismiss>Готово</button><button type="button" class="lab-tool" data-action="defaults">Вернуть исходные</button></div>`,
    { title: "Параметры обучения", symbol: "adjust" },
  );
  return `<div class="st-row"><h1 tabindex="-1">Обучите <em>свою модель</em></h1>${header("ballot", !!s.report)}</div>
    <div class="st-layout">
      <div class="st-brief">
        <div class="st-sketch"><img src="./loupe.webp?v=f6eaa61482c8" alt="" width="760" height="506"></div>
        <div class="st-a-head"><h2>Задание</h2>${sheet("examples", "Примеры", `<div class="st-examples">${examples}</div>`, { title: "Выберите тему", symbol: "book" })}</div>
        <form id="generation">
          <div class="st-editor">
            <textarea rows="3" maxlength="225" required id="prompt" aria-label="Задание модели" placeholder="Напишите свой запрос…" spellcheck="false">${escapeText(batch.prompt)}</textarea>
            <div class="st-editor-tools"><span id="word-count"></span><button type="button" class="st-link" data-action="same" hidden>Отменить правку</button></div>
          </div>
          <div class="st-group-options">
            ${choices(
              "groupSize",
              "Ответов",
              [
                [4, "4"],
                [6, "6"],
              ],
              batch.size,
            )}
            <label class="st-seed">Начальное число<span><input id="seed" aria-label="Начальное число" type="number" step="1" min="0" max="2147483647" required value="${batch.seed}"><button type="button" data-action="shuffle" aria-label="Случайное начальное число" title="Случайное начальное число">${icon("shuffle")}</button></span></label>
          </div>
          <button type="submit" id="generate" class="lab-action">${icon("redo")}<span>Другие ответы</span></button>
        </form>
        <p class="st-small st-hint">Пишите о коротких историях и понятиях RL. Модель ещё может путать факты. <a href="./llm.html">Как работает RLHF</a></p>
      </div>
      <div class="st-ballot">
        <div class="st-b-head"><h2>Оцените ответы</h2><div class="st-meter"><span id="rating-count" role="status"></span><span class="st-progress" aria-hidden="true">${batch.responses.map(() => "<i></i>").join("")}</span></div></div>
        <p class="st-small">Выберите свой критерий, например связность. 1 — плохо, 5 — отлично.</p>
        ${warning(batch.unknown)}
        <div id="st-answers">${list}</div>
        <p id="equal-note" class="st-warning" hidden>Все баллы одинаковы. У GRPO нет относительного сигнала. Оставьте так для проверки или выделите понравившийся ответ.</p>
        <div class="st-actions st-go"><button class="st-primary" id="train-model" data-action="train" disabled>Обучить PPO и GRPO ${icon("arrow")}</button>
        ${settingsDialog}
        <span class="st-small" id="remaining"></span></div>
      </div>
    </div>`;
}

const probAt = (s, row, t) => {
  if (s.tab === "compare") {
    const paths = s.preview.rows[row].paths;
    return { before: paths.before[t], ppo: paths.ppo[t], grpo: paths.grpo[t] };
  }
  return {
    before: s.report.rows[row].before[t].p,
    ppo: s.report.ppo.final.rows[row][t].p,
    grpo: s.report.grpo.final.rows[row][t].p,
  };
};

export function selectedPath(s) {
  const { row } = s.pick;
  return s.tab === "compare"
    ? s.preview.rows[row].tokens
    : s.report.rows[row].tokens;
}

export function chooseToken(s) {
  if (s.tab === "compare" && s.preview.fork) {
    const { at, intervals } = s.preview.fork;
    return {
      row: intervals.ppo.id !== intervals.before.id ? "ppo" : "grpo",
      t: at,
    };
  }
  let best = -1;
  let pick;
  const rows =
    s.tab === "compare"
      ? Object.entries(s.preview.rows)
      : Object.entries(s.report.rows);
  for (const [key, item] of rows) {
    if (key === "before") continue;
    item.tokens.forEach((id, t) => {
      const p = probAt(s, key, t);
      let value =
        Math.max(Math.abs(p.ppo - p.before), Math.abs(p.grpo - p.before)) +
        0.6 * Math.abs(p.ppo - p.grpo);
      const word = s.config.vocab[id];
      if (id === END || !/[a-zа-яё]/.test(word)) value *= 0.25;
      else if (word.length <= 2) value *= 0.55;
      if (value > best) {
        best = value;
        pick = { row: key, t };
      }
    });
  }
  return pick;
}

function tokensView(s, tokens, row) {
  const vocab = s.config.vocab;
  const pieces = textPieces(vocab, tokens);
  const direction = (a, b) =>
    Math.abs(a - b) < 0.001 ? "flat" : a > b ? "up" : "down";
  return `<div class="st-tokens" role="group" aria-label="Токены ответа ${names[row] || Number(row) + 1}">${tokens
    .map((id, t) => {
      const p = probAt(s, row, t);
      const label = pieces[t].trim() || "Стоп";
      const title = `${t + 1}. ${label} · до ${pct(p.before)}, PPO ${pct(p.ppo)}, GRPO ${pct(p.grpo)}`;
      const active = s.pick.row === row && s.pick.t === t;
      const tone = (v) => Math.min(0.38, 0.09 + Math.abs(v - p.before) * 1.6);
      return `<button type="button" data-position="${t}" data-row="${row}" aria-label="${escapeText(title)}" title="${escapeText(title)}" aria-pressed="${active}" tabindex="${active || (s.pick.row !== row && t === 0) ? 0 : -1}" class="${id === END ? "is-end" : ""}" data-ppo="${direction(p.ppo, p.before)}" data-grpo="${direction(p.grpo, p.before)}" style="--ppo:${tone(p.ppo)};--grpo:${tone(p.grpo)}">${escapeText(label)}</button>`;
    })
    .join("")}</div>`;
}

function newAnswers(s) {
  const { preview } = s;
  const rows = preview.rows;
  const same = (a, b) => rows[a].tokens.join(".") === rows[b].tokens.join(".");
  let note =
    "Случайные числа общие. Когда тексты расходятся, меняется и контекст следующих слов.";
  if (same("before", "ppo") && same("before", "grpo"))
    note =
      "Тексты совпали. Посмотрите, изменились ли вероятности, или попробуйте другую выборку.";
  else if (same("ppo", "grpo"))
    note =
      "PPO и GRPO выдали одинаковый текст. Нажмите на токен, чтобы сравнить вероятности.";
  return `<div class="st-completions">
    <form id="evaluate" class="st-eval"><label for="eval-prompt">Проверить на запросе</label>
      <div class="st-actions"><input id="eval-prompt" maxlength="225" required value="${escapeText(preview.prompt)}"><button type="submit">Сравнить</button></div>
      <div class="st-actions"><button class="st-link" type="button" data-action="sample">Новая выборка</button>
      ${preview.prompt !== s.batch.prompt ? '<button class="st-link" type="button" data-action="original">Вернуть исходный запрос</button>' : ""}
      <small>Начальное число ${preview.seed}</small></div>
    </form>${warning(preview.unknown)}
    ${preview.fork ? `<button data-action="fork" class="st-link">Первое расхождение · токен ${preview.fork.at + 1}</button>` : ""}
    ${Object.entries(rows)
      .map(
        ([row, item]) => `<div class="st-answer">
        <div class="st-a-head">${badge(row)}<small>${item.tokens.length} ток. ${item.tokens.at(-1) !== END ? "· предел длины" : ""}</small></div>
        ${tokensView(s, item.tokens, row)}</div>`,
      )
      .join("")}
    <p class="st-small">${note}</p>
    <div class="st-actions"><button class="st-subtle" data-tab="tokens">Разобрать мои оценки</button>
      <button data-action="blind">${s.blind.length ? "Вернуться к слепой проверке" : "Слепое сравнение"}</button></div>
  </div>`;
}

function ratedAnswers(s) {
  return `<div><h2>Ответы, которые вы оценили</h2>
    <p>${escapeText(s.batch.prompt)}</p>
    ${s.report.rows
      .map(
        (row, i) => `<div class="st-answer"><div class="st-a-head">
      <b>Ответ ${num(i + 1)}</b><span>Ваша оценка <b>${s.report.ratings[i]} из 5</b> · награда ${sign(row.reward)}</span></div>
      ${tokensView(s, row.tokens, String(i))}</div>`,
      )
      .join("")}
    <p class="st-small">Вклад разных слов связан общими весами. У одного слова вероятность может уменьшиться даже в ответе с высокой оценкой.</p>
  </div>`;
}

export function results(s) {
  const rated = s.tab === "tokens";
  const { report } = s;
  return `<div class="st-row"><h1 tabindex="-1">${rated ? "Что изменило <em>слово?</em>" : "Как изменились <em>ответы?</em>"}</h1>${header(s.tab, true)}</div>
    <p class="st-intro">${rated ? "Выберите токен. Можно заменить одну оценку и повторить оба обучения, сохранив все остальные условия." : "Обе копии прошли обучение на ваших оценках. Выберите слово и увидите, насколько вероятным оно было при том же начале фразы."}</p>
    ${
      report.ppo.distance === 0 && report.grpo.distance === 0
        ? '<p class="st-warning">Веса обеих копий остались прежними. В этой группе нет сигнала для обновления. Попробуйте дать ответам разные оценки.</p>'
        : report.grpo.distance === 0
          ? '<p class="st-warning">Веса GRPO не изменились. При одинаковых наградах все преимущества нулевые. Для PPO ориентиром служит прогноз критика.</p>'
          : ""
    }
    <div class="st-key">
      <div class="lab-switch" role="group" aria-label="Подсветка изменений">${["ppo", "grpo"].map((method) => `<button data-heat="${method}" aria-pressed="${s.heat === method}">${names[method]}</button>`).join("")}</div>
      <span class="up">Чаще</span><span class="down">Реже</span><span class="flat">Почти без изменений</span></div>
    <div class="st-layout results" data-heat="${s.heat}">
      ${rated ? ratedAnswers(s) : newAnswers(s)}
      <aside class="st-inspector" id="inspector" aria-label="Разбор выбранного токена"></aside>
    </div>
    ${
      rated
        ? `<div class="st-repeat">
      <div><h2>А если бы вы оценили иначе?</h2>
      <p>Сравним с тем же раундом, изменив одну оценку. Веса на старте, ответы и параметры обучения останутся прежними.</p></div>
      <form id="counter-form">
        <div id="counter-index">${choices(
          "counterAnswer",
          "Ответ",
          report.rows.map((_, i) => [i, num(i + 1)]),
          s.counter?.index ?? Number(s.pick.row),
        )}</div>
        <div id="counter-grade"></div>
        <button type="submit" class="st-primary">Пересчитать ${icon("redo")}</button>
      </form>
      <div id="counter-result" aria-live="polite"></div></div>`
        : ""
    }
    <div id="blind" hidden></div>
    <div class="st-next">
      <div><h2>Что взять в следующий раунд?</h2>
      <p>Выбранная модель останется в этом браузере. В следующем раунде обе копии начнут с её весов. Скачайте обе версии, если хотите сохранить каждую.</p></div>
      <div class="st-branches">${["ppo", "grpo"].map((method) => `<div><button class="st-primary" data-choose="${method}">Продолжить с ${names[method]}</button><button class="st-link" data-download="${method}">Скачать ${names[method]} · .rlm</button></div>`).join("")}</div>
    </div>
    <div class="st-actions"><button data-action="export">Скачать протокол JSON</button>
    <button data-tab="ballot" class="st-link">Вернуться к оценкам</button>
    <small>${report.length} ток. в группе · ${report.cfg.epochs} прох. · ε ${fmt(report.cfg.epsilon)} · β ${fmt(report.cfg.beta)}</small></div>`;
}

function probabilities(p) {
  return `<div class="st-bars">${Object.keys(names)
    .map(
      (
        key,
      ) => `<div><div>${badge(key)}<strong>${pct(p[key])}</strong>${key === "before" ? "" : `<small>${diff(p[key], p.before)}</small>`}</div>
    <div class="st-track"><i class="${key}" style="width:${Math.min(100, p[key] * 100)}%"></i></div></div>`,
    )
    .join("")}</div>`;
}

const influence = (a) =>
  Math.abs(a) < 1e-8 ? "нейтральный" : a > 0 ? "усилить" : "ослабить";
function reason(s, p) {
  const { row, t } = s.pick,
    { report } = s;
  const r = report.rows[row];
  const a = r.reward - r.forecasts[t],
    b = r.relative;
  const bothFlat = Math.abs(a) < 1e-8 && Math.abs(b) < 1e-8;
  const summary = bothFlat
    ? "У токена нет своего сигнала от награды. Другие токены и штраф KL всё ещё могут менять общие веса."
    : a * b < 0
      ? "У алгоритмов противоположные сигналы для одного слова. У них разные ориентиры."
      : [a * (p.ppo - p.before), b * (p.grpo - p.before)].some((v) => v < -1e-6)
        ? "Итог пошёл против одного из сигналов. Слово участвует в общем обновлении вместе с остальными примерами и штрафом KL."
        : "Это сигналы одного примера. На итоговую вероятность влияют все ответы, ограничение вклада и штраф KL.";
  return `<h3>Откуда взялся сигнал</h3>
    <p>Оценка ${report.ratings[row]} даёт награду <b>${sign(r.reward)}</b>. Вычитаем 3 и делим на 2.</p>
    <p><b>PPO</b> · прогноз критика ${fmt(r.forecasts[t], 3)}. Преимущество <b>${sign(a, 3)}</b>, сигнал — ${influence(a)}.</p>
    <p><b>GRPO</b> · среднее ${fmt(report.relative.center, 3)}, разброс ${fmt(report.relative.spread, 3)}. Преимущество <b>${sign(b, 3)}</b>, сигнал — ${influence(b)}.</p>
    <p class="st-small">${summary}</p>`;
}

function transition(s, method, i) {
  const { row, t } = s.pick,
    { passes, final } = s.report[method];
  return {
    start: passes[i].rows[row][t],
    end: (passes[i + 1] ?? final).rows[row][t],
  };
}

export function updateDetail(s, step) {
  const { epsilon } = s.report.cfg;
  return ["ppo", "grpo"]
    .map((method) => {
      const { start, end } = transition(s, method, step - 1);
      const bound = start.advantage > 0 ? 1 + epsilon : 1 - epsilon;
      const why = start.clipped
        ? `ρ = ${fmt(start.ratio, 3)}. Сработала граница ${fmt(bound)}. Прямой сигнал от награды отсечён.`
        : Math.abs(start.advantage) < 1e-8
          ? "Преимущество нулевое. Собственного сигнала от награды нет."
          : `ρ = ${fmt(start.ratio, 3)}. Сигнал ${start.advantage > 0 ? "увеличить" : "снизить"} вероятность действует.`;
      return `<div class="st-step-value">${badge(method)} <b>${pct(start.p)} → ${pct(end.p)}</b><p>${why}</p></div>`;
    })
    .join("");
}

function learningCurve(s) {
  const n = s.report.cfg.epochs;
  const rows = Array.from({ length: n }, (_, i) =>
    ["ppo", "grpo"].map((method) => transition(s, method, i).end.p),
  );
  const baseline = transition(s, "ppo", 0).start.p;
  const max = Math.min(1, Math.max(baseline, ...rows.flat()) * 1.12) || 1;
  return `<div class="st-curve">
    <div class="st-curve-key"><span>${badge("ppo")}${badge("grpo")}</span><small>Шкала 0 … ${pct(max)}</small></div>
    <div class="st-curve-steps" role="group" aria-label="Вероятность после каждого обновления">
      <i class="st-baseline" style="--fraction:${baseline / max}"></i>
      ${rows
        .map(
          (
            [ppo, grpo],
            i,
          ) => `<button type="button" data-update="${i + 1}" aria-pressed="${i === 0}" aria-label="Шаг ${i + 1}. PPO ${pct(ppo)}, GRPO ${pct(grpo)}">
          <span><i style="height:${(100 * ppo) / max}%"></i><i style="height:${(100 * grpo) / max}%"></i></span>
          ${i + 1}</button>`,
        )
        .join("")}
    </div>
    <small>Пунктир — старт раунда, ${pct(baseline)}.${n > 1 ? " Выберите шаг." : ""}</small>
    <div id="step-values" aria-live="polite">${updateDetail(s, 1)}</div>
  </div>`;
}

function stepTrace(s) {
  const { row, t } = s.pick,
    { report } = s;
  const r = report.rows[row];
  return `
      <p>Как менялась вероятность выбранного токена после каждого шага Adam.</p>
      ${learningCurve(s)}
      <p class="st-small">ρ сравнивает шанс слова перед шагом со стартом раунда. Даже при отсечении действуют другие слова, штраф KL и накопленная история градиентов Adam.</p>
      ${["ppo", "grpo"]
        .map((method) => {
          const { passes, final } = report[method];
          return `<div class="scroll" tabindex="0"><table><caption>${names[method]} · токен ${t + 1}</caption><thead><tr><th>Шаг</th><th>До</th><th>После</th><th>ρ</th><th>Clip</th><th>Вклад</th></tr></thead>
          <tbody>${passes
            .map((pass, i) => {
              const token = pass.rows[row][t];
              const next = (passes[i + 1] ?? final).rows[row][t];
              return `<tr data-pass="${i + 1}" class="${i === 0 ? "is-chosen" : ""}"><th>${i + 1}</th><td>${pct(token.p)}</td><td>${pct(next.p)}</td><td>${fmt(token.ratio, 3)}</td><td>${token.clipped ? "Да" : "Нет"}</td><td>${sign(token.contribution, 3)}</td></tr>`;
            })
            .join("")}</tbody></table></div>`;
        })
        .join("")}
      <p>«Вклад» — значение ограниченной цели до усреднения и штрафа KL. Оно может быть ненулевым даже на плоском участке. Шанс токена у исходной модели — ${pct(r.before[t].reference)}. Все числа на экране округлены.</p>
    `;
}

function forkExplanation(s) {
  const fork = s.preview.fork;
  if (!fork || s.pick.t !== fork.at) return "";
  const { draw, intervals } = fork;
  return `<div class="st-fork"><h3>Почему тексты разошлись</h3>
    <p>${fork.at === 0 ? "У всех версий один запрос." : "До этого места все три версии написали одно и то же."} Одно случайное число <b>${fmt(draw, 6)}</b> попало в разные интервалы. ${Object.entries(
      intervals,
    )
      .map(
        ([key, v]) => `${names[key]} — «${tokenLabel(s.config.vocab, v.id)}»`,
      )
      .join(", ")}.</p>
    <button class="lab-tool" data-action="draw">${icon("adjust")}Проверить другое число</button></div>`;
}

function drawPanel(s) {
  const shared = !s.preview.fork || s.pick.t <= s.preview.fork.at;
  return `<div class="st-draw">
    <p>${shared ? "У всех трёх версий совпадает начало." : "У исходных ответов уже разное начало. Для опыта берём только выбранное начало и даём его трём моделям."} Делим шкалу от 0 до 1 между токенами. Чем выше вероятность, тем длиннее отрезок.</p>
    <label for="draw-number">Общее число <output id="draw-value" for="draw-number"></output></label>
    <input id="draw-number" type="range" min="0" max="1" step="any" disabled>
    <div id="draw-preview" aria-live="polite">Готовим распределения…</div>
    <button type="button" class="lab-tool" id="draw-reset" disabled>${icon("undo")}Вернуть число из опыта</button>
    <p class="st-small">Двигайте ползунок. Черта отмечает общее число, цвет — отрезок выпавшего слова. Записанные ответы и веса сохраняются.</p>
  </div>`;
}

export function drawPreview(vocab, edges, u) {
  return Object.entries(edges)
    .map(([name, scores]) => {
      const { id, left, right } = sampleInterval(scores, u);
      return `<div class="st-draw-row" data-distribution="${name}" data-id="${id}">
      <div>${badge(name)}<b>${tokenLabel(vocab, id)}</b><span>${pct(right - left)}</span></div>
      <div class="st-distribution" aria-hidden="true"><i class="${name}" style="left:${left * 100}%;width:${(right - left) * 100}%"></i><b style="left:${u * 100}%"></b></div>
      <small>Границы ${fmt(left, 6)} … ${fmt(right, 6)}</small>
    </div>`;
    })
    .join("");
}

export function inspectToken(s) {
  const { row, t } = s.pick,
    path = selectedPath(s),
    vocab = s.config.vocab;
  const before = words(vocab, path.slice(0, t));
  const p = probAt(s, row, t),
    label = tokenLabel(vocab, path[t]);
  const context = before
    ? `После «${escapeText(before)}»`
    : "Сразу после запроса";
  const panels = [
    {
      id: "prob",
      label: "Вероятность",
      html:
        probabilities(p) +
        (s.tab === "tokens"
          ? reason(s, p)
          : forkExplanation(s) ||
            "<p>Для сравнения мы дали трём версиям одно и то же начало выбранной фразы. Можно проверить, какой следующий токен выпал бы у каждой.</p>"),
    },
    {
      id: "alternatives",
      label: "Варианты",
      html: '<div id="alternatives"><p>Считаем варианты…</p></div>',
    },
  ];
  if (s.tab === "tokens")
    panels.push({ id: "steps", label: "Шаги Adam", html: stepTrace(s) });
  else panels.push({ id: "draw", label: "Выбор слова", html: drawPanel(s) });
  return `<div class="st-a-head"><span>${s.tab === "compare" ? names[row] : "Ответ " + num(Number(row) + 1)} · токен ${t + 1} из ${path.length}</span>
    <div class="st-actions">
    <button data-shift="-1" aria-label="Предыдущий токен" ${t === 0 ? "disabled" : ""}>Назад</button>
    <button data-shift="1" aria-label="Следующий токен" ${t === path.length - 1 ? "disabled" : ""}>Дальше</button></div></div>
    <h2 tabindex="-1">${label}</h2>
    <p class="st-prefix">${context}${path[t] === END ? " модель может завершить ответ." : "."}</p>
    ${panelTabs("token", "Что посмотреть", panels, s.inspectView)}
    <button class="st-link" data-action="backToWord">К выбранному токену</button>
    <span class="st-sr" role="status">${label}. До ${pct(p.before)}, PPO ${pct(p.ppo)}, GRPO ${pct(p.grpo)}.</span>`;
}

export function alternativeTable(s, options) {
  return `<div class="scroll" tabindex="0"><table><caption>Выбранный токен и три лидера каждой версии</caption>
    <thead><tr><th>Токен</th><th>До</th><th>PPO</th><th>GRPO</th></tr></thead>
    <tbody>${options.map((v) => `<tr class="${v.id === selectedPath(s)[s.pick.t] ? "is-chosen" : ""}"><th>${tokenLabel(s.config.vocab, v.id)}</th><td>${pct(v.before)}</td><td>${pct(v.ppo)}</td><td>${pct(v.grpo)}</td></tr>`).join("")}</tbody></table></div>`;
}

export function counterTable(s) {
  if (!s.counter) return "";
  const { index, rating, paths } = s.counter,
    { row, t } = s.pick;
  const actual = probAt(s, row, t);
  const old = s.report.ratings[index];
  const word = tokenLabel(s.config.vocab, selectedPath(s)[t]);
  return `<p>Если бы у ответа ${num(index + 1)} оценка была <b>${rating} вместо ${old}</b>, вероятность токена «${word}» в ответе ${num(Number(row) + 1)} изменилась бы так.</p>
    <div class="scroll" tabindex="0"><table><thead><tr><th>Метод</th><th>С вашей оценкой</th><th>С заменой</th><th>Изменение</th></tr></thead>
    <tbody>${["ppo", "grpo"].map((method) => `<tr><th>${names[method]}</th><td>${pct(actual[method])}</td><td>${pct(paths[method][row][t])}</td><td>${diff(paths[method][row][t], actual[method])}</td></tr>`).join("")}</tbody></table></div>
    <p class="st-small">Нажмите другой токен вверху, чтобы увидеть тот же опыт для него. Изменение балла одной строки меняет среднее всей группы в GRPO. Исходные результаты сохранены.</p>`;
}
