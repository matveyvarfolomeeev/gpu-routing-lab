import {
  answers,
  pairs,
  demonstrations,
  fitJudge,
  sigmoid,
  reference,
  distribution,
  clippedTerm,
  groupAdvantages,
} from "./language-model.mjs?v=f6eaa61482c8";
import { fmt, signed, pct, clipPlot, tokenTree } from "./language-figures.mjs?v=f6eaa61482c8";
import { mountTraining } from "./language-training.js?v=f6eaa61482c8";
import { installControls, sheet, choices, syncRanges } from "./ui.js?v=f6eaa61482c8";

installControls();

const chapters = {
  rlhf: "Ваш выбор",
  reward: "Награда",
  ppo: "PPO",
  grpo: "GRPO",
  training: "Обучение",
  quiz: "Проверка",
};
const root = document.querySelector("#lesson");
const nav = document.querySelector("#chapters");
const task = "Сколько будет 15% от 200? Покажи расчёт.";
const example = [0, 0, 1];
const key = "rl-language.1";
let votes = [];
let quiz = [];
let saved = true;
try {
  const data = JSON.parse(localStorage.getItem(key));
  if (Array.isArray(data?.votes)) {
    fitJudge(data.votes);
    votes = data.votes;
  }
  if (
    Array.isArray(data?.quiz) &&
    data.quiz.every((i) => [0, 1, 2].includes(i))
  )
    quiz = data.quiz;
} catch {
  saved = false;
}

function save() {
  try {
    localStorage.setItem(key, JSON.stringify({ votes, quiz }));
  } catch {
    saved = false;
  }
}

function next(id, title) {
  return `<a class="ll-primary" href="#${id}">${title}<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 10h15m-6-6 6 6-6 6"/></svg></a>`;
}

function answer(id) {
  return `<b>${answers[id].number}</b>${answers[id].reason ? `<span>${answers[id].reason}</span>` : ""}`;
}

function demoNote() {
  return votes.length === pairs.length
    ? ""
    : `<p class="ll-note">Для примера взяты три готовые оценки. <a href="#rlhf">Выберите ответы сами</a>, чтобы увидеть собственный результат.</p>`;
}

function preferences() {
  const done = votes.length === pairs.length;
  const pair = pairs[votes.length];
  const choice = done
    ? `<h2 tabindex="-1">Три сравнения готовы</h2>
      <p>Пока модель отвечает как прежде. Из ваших предпочтений сначала нужно получить число, по которому можно учиться.</p>
      ${next("reward", "Обучить модель награды")}`
    : `<div class="ll-question"><small>Вопрос пользователя</small><p>${task}</p></div>
      <div class="ll-pair-head"><h2 tabindex="-1">Какой ответ лучше?</h2><span>Пара ${votes.length + 1} из 3</span></div>
      ${pair.map((id, i) => `<button type="button" class="ll-answer" data-vote="${id}"><span class="ll-letter">${i ? "Б" : "А"}</span><span>${answer(id)}</span><span class="ll-pick">Выбрать</span></button>`).join("")}`;
  root.innerHTML = `<div class="ll-spread ll-opening">
    <div><h1>Как модель учится <em>на ваших оценках?</em></h1>
    <p class="ll-lead">Побудьте редактором. В трёх парах выберите ответ, который вы бы оставили ученику. Затем обучите модель и проверьте, чему она научилась.</p>
    <img class="ll-press" src="./press.webp?v=f6eaa61482c8" alt="" width="840" height="620"/></div>
    <div class="ll-ballot">${choice}
      ${
        votes.length
          ? `<div class="ll-history"><h3>Вы оставили</h3>${votes.map((id, i) => `<div><span>${i + 1}</span> ${answers[id].number} ${answers[id].reason || "без расчёта"}</div>`).join("")}
      <button class="ll-text" data-undo>Отменить последний выбор</button>
      ${done ? '<button class="ll-text" data-restart>Оценить заново</button>' : ""}</div>`
          : ""
      }
      <p class="ll-caption">${saved ? "Ваши оценки сохраняются в этом браузере." : "Оценки доступны до закрытия страницы."} Это учебные ответы, в них есть ошибки.</p>
    </div></div>
    <div class="ll-lesson"><h2>Где здесь RLHF?</h2>
    <p><b>RLHF</b> означает «обучение с подкреплением по обратной связи от людей». Здесь вы даёте обратную связь. По ней мы научим программу оценивать ответы. Затем другая программа, которая пишет текст, попробует получить более высокую оценку.</p>
    <p>Выбор числа и решение дописать расчёт — два действия. Их вероятности задаёт <b>политика</b>. На следующих шагах вы увидите, как её меняют алгоритмы PPO и GRPO.</p>
    <p><a href="./studio.html">Обучить настоящий Transformer на своих оценках</a></p></div>`;
  const redraw = () => {
    save();
    preferences();
    root.querySelector(".ll-ballot h2").focus({ preventScroll: true });
    root.querySelector(".ll-ballot").scrollIntoView({ block: "nearest" });
  };
  root.querySelectorAll("[data-vote]").forEach(
    (btn) =>
      (btn.onclick = () => {
        votes.push(Number(btn.dataset.vote));
        redraw();
      }),
  );
  const undo = root.querySelector("[data-undo]");
  if (undo)
    undo.onclick = () => {
      votes.pop();
      redraw();
    };
  const restart = root.querySelector("[data-restart]");
  if (restart)
    restart.onclick = () => {
      votes = [];
      redraw();
    };
}

function reward() {
  const complete = votes.length === pairs.length;
  const ratings = complete ? votes : example;
  const { weights, rewards } = fitJudge(ratings);
  const best = rewards.indexOf(Math.max(...rewards));
  const order = [0, 1, 2, 3].sort((a, b) => rewards[b] - rewards[a]);
  const top = order.filter((i) => Math.abs(rewards[i] - rewards[best]) < 1e-8);
  const lesson =
    top.length > 1
      ? "Есть несколько ответов с одной и той же лучшей оценкой. Эти сравнения не выделили одного победителя."
      : best === 0
        ? "Судья предпочитает правильное число с пояснением. Теперь можно учить генератор чаще выдавать такой ответ."
        : best === 1
          ? "Судья выбрал правильное число без пояснения, хотя в вопросе просили показать расчёт."
          : "Судья предпочитает ошибочный ответ. Если усилить эту награду, модель может научиться чаще ошибаться.";
  root.innerHTML = `<h1>Из выбора <em>в награду</em></h1>
    <p class="ll-lead">Мы обучили маленького судью предсказывать, что вы предпочтёте. Он видит лишь два признака. Начинается ли ответ с 30? Есть ли вторая строка?</p>${demoNote()}
    <div class="ll-spread">
      <div><h2>Что ценит судья</h2>
        <dl class="ll-weights"><div><dt>Число 30</dt><dd>${signed(weights[0])}</dd></div><div><dt>Вторая строка</dt><dd>${signed(weights[1])}</dd></div></dl>
        <p>Сложим веса тех признаков, которые есть в ответе. Например, для 30 с расчётом получится <b>${fmt(weights[0])} + (${fmt(weights[1])}) ≈ ${fmt(rewards[0])}</b>.</p>
        <p class="ll-caption">Судья не вычисляет проценты. Он запоминает, какие признаки чаще встречались в выбранных ответах. Числа округлены.</p>
        ${sheet(
          "training-pairs",
          "Расчёт по парам",
          `<p>Ответы сначала имели равную оценку. Для каждой пары повышаем вероятность того, что судья выберет победителя. В модели Брэдли — Терри она равна <b>1 / (1 + exp(−Δ))</b>, где Δ — разница наград победителя и проигравшего.</p>
          ${ratings
            .map((winner, i) => {
              const loser = pairs[i].find((id) => id !== winner);
              const diff = rewards[winner] - rewards[loser];
              return `<p>Пара ${i + 1}. Выбран ответ ${winner === pairs[i][0] ? "А" : "Б"}. Разница ${signed(diff)}. Судья выберет его с вероятностью ${pct(sigmoid(diff))}.</p>`;
            })
            .join("")}
          <p>Сделано 100 шагов градиентного подъёма с шагом 0,6 по среднему логарифму вероятности выбора за вычетом 0,05 суммы квадратов весов. Это подгонка по трём парам. Качество на других вопросах мы не проверяли.</p>`,
          { symbol: "series", title: `Как он учился на трёх парах` },
        )}<a href="#rlhf">Изменить оценки</a>
      </div>
      <div class="ll-sheet"><h2>Рейтинг четырёх ответов</h2>
        <div class="ll-rank">${order.map((id) => `<div><span>${answer(id)}</span><strong>${signed(rewards[id])}</strong></div>`).join("")}</div>
        <p>${lesson}</p>
      </div>
    </div>
    <div class="ll-spread ll-divider"><div><h2>Кто пишет текст?</h2>
       <p>У генератора другая работа. Он выбирает следующий <b>токен</b> — маленький фрагмент текста. В нашей модели сначала выбирается число, затем остановка или переход на новую строку. Сама строка с объяснением задана заранее.</p>
       <p>Стартовые вероятности мы получили по частотам в 20 учебных примерах. Так можно представить <b>SFT</b> — обучение на образцах текста. Количество образцов по путям слева направо — ${demonstrations.join(", ")}. В них специально оставлены ошибки.</p>
       <p>Только 8 из 20 ответов начинаются с 30. У половины из этих восьми есть расчёт. Значит, шанс получить правильное число с расчётом равен <b>40% × 50% = 20%</b>. Судья уже обучен, а эти вероятности пока не менялись.</p></div>
       <figure><figcaption>Вероятность каждого пути до обучения с подкреплением</figcaption>${tokenTree(distribution(reference))}<p class="ll-caption">Нижний ряд показывает долю среди всех ответов. Четыре пути вместе дают 100%.</p></figure>
    </div>
    ${next("ppo", "Как PPO меняет вероятность")}`;
}

function ppo() {
  root.innerHTML = `<h1>Как сильно <em>менять модель?</em></h1>
    <p class="ll-lead">Для наглядности заменим судью проверкой числа. За 30 она даёт 1, за 15 даёт 0. <b>Критик</b> предсказывает награду до ответа. Если результат лучше прогноза, появляется сигнал повысить вероятность выбранного токена. Если хуже — снизить её.</p>
    <div class="ll-spread">
    <div><h2>Выберите выпавший токен</h2>
    <div class="ll-toggle"><button data-token="30" aria-pressed="true">30 · верно</button><button data-token="15" aria-pressed="false">15 · ошибка</button></div>
    <label class="ll-range">Прогноз критика V <output for="expect"></output><input id="expect" type="range" min="0" max="1" step=".05" value=".4"></label>
    <label class="ll-range">Новая вероятность токена <output for="prob"></output><input id="prob" type="range" min="1" max="99" value="65"></label>
    <div id="ppo-math"></div></div>
    <div class="ll-sheet"><h2>Вклад токена в цель PPO</h2>
      <div id="clip-plot"></div>
      <div class="ll-key"><span>С ограничением</span><span class="dash">Без него</span><small>По горизонтали — новая вероятность</small></div>
      <div id="ppo-explain" role="status"></div>
    </div></div>
    <div class="ll-lesson"><h2>Зачем ограничивать вклад?</h2>
      <p>Одна и та же группа ответов участвует в нескольких обновлениях. Если бесконечно вознаграждать агента за усиление удачного действия, он может слишком быстро перестать пробовать другие. <b>Clipping</b> убирает стимул продолжать такое усиление для конкретного примера.</p>
      <p>Поставьте верный токен на 80%, затем ошибочный на 20%. В обоих случаях вы увидите плато. Теперь повысьте вероятность ошибки. Вклад снова меняется, потому что такое движение ухудшает цель.</p>
      <div class="ll-derivation"><h3>Формула PPO-Clip и роль критика</h3><p class="ll-equation">L = min(ρA, clip(ρ, 1 − ε, 1 + ε) A)</p>
      <p>Мы максимизируем L. Здесь ρ — отношение новой вероятности к вероятности при сборе группы. A — преимущество, ε = 0,2. При положительном A плато справа, при отрицательном слева. Ограничение относится к вкладу примера. Сама вероятность может выйти за эти границы.</p>
      <p>Критик предсказывает будущую награду с учётом уже написанного. В этом примере до награды один шаг. В тренировке ниже используем итоговую награду минус прогноз в каждом состоянии. Это вариант с γ = λ = 1 и без промежуточных наград.</p></div>
    </div>${next("grpo", "А если убрать критика?")}`;
  const expect = root.querySelector("#expect");
  const prob = root.querySelector("#prob");
  let right = true;
  function update() {
    syncRanges(root);
    const old = right ? 0.4 : 0.6;
    const value = Number(right);
    const advantage = value - expect.valueAsNumber;
    const current = prob.valueAsNumber / 100;
    const term = clippedTerm(current / old, advantage, 0.2);
    expect.parentElement.querySelector("output").value = fmt(
      expect.valueAsNumber,
    );
    prob.parentElement.querySelector("output").value = pct(current);
    root.querySelector("#clip-plot").innerHTML = clipPlot(
      old,
      current,
      advantage,
      0.2,
    );
    root.querySelector("#ppo-math").innerHTML =
      `<p>Преимущество A<br><b>${value} − ${fmt(expect.valueAsNumber)} = ${signed(advantage)}</b></p>
      <p>Отношение вероятностей ρ<br><b>${pct(current)} / ${pct(old)} ≈ ${fmt(current / old)}</b></p>`;
    const threshold = old * (advantage > 0 ? 1.2 : 0.8);
    const relation = advantage > 0 ? "выше" : "ниже";
    const text =
      advantage === 0
        ? "Критик угадал награду. Этот пример не даёт сигнала для изменения политики."
        : `Зелёная полоса — от ${pct(0.8 * old)} до ${pct(1.2 * old)}. При A ${advantage > 0 ? "> 0" : "< 0"} вклад перестаёт расти, когда вероятность ${relation} ${pct(threshold)}. ${term.clipped ? "Вы на плато." : "Попробуйте перейти эту границу."}`;
    root.querySelector("#ppo-explain").innerHTML =
      `<p><b>Вклад ${signed(term.value)}</b> · без ограничения ${signed(term.raw)}</p><p>${text}</p>`;
  }
  root.querySelectorAll("[data-token]").forEach(
    (btn) =>
      (btn.onclick = () => {
        right = btn.dataset.token === "30";
        root
          .querySelectorAll("[data-token]")
          .forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
        prob.value = right ? 65 : 35;
        update();
      }),
  );
  expect.oninput = prob.oninput = update;
  update();
}

function grpo() {
  root.innerHTML = `<h1>С чем сравнить <em>ответ?</em></h1>
    <p class="ll-lead">GRPO берёт несколько ответов на один вопрос и сравнивает их между собой. Сначала оставим ответ «30» без расчёта и поменяем его соседей.</p>
    <div class="ll-spread">
    <div><h2>Одна группа из четырёх</h2><p>За ошибку даём 0, за верное число 1, за число с правильным расчётом 2. Здесь оценки задаёт простое правило.</p>
      <div class="ll-toggle"><button data-group="weak">Слабее</button><button data-group="strong">Сильнее</button><button data-group="equal">Все равны</button></div>
      <div class="ll-group"><div><span>Текст ответа</span><span>Награда</span><span>Сигнал A</span></div>
        ${[1, 2, 3, 4]
          .map(
            (n) =>
              `<div><span data-answer-text></span>${choices(
                "sample-" + n,
                "Ответ " + n,
                [
                  [0, "0"],
                  [1, "1"],
                  [2, "2"],
                ],
                0,
              )}<b></b></div>`,
          )
          .join("")}</div>
    </div>
    <div class="ll-sheet" id="grpo-result" role="status"></div></div>
    <div class="ll-lesson"><h2>Почему исчез критик?</h2>
      <p>У PPO есть отдельный прогноз для каждого начала ответа. В GRPO с наградой за результат один ответ получает одно преимущество относительно группы. Оно применяется ко всем его сгенерированным токенам. Отдельно учить прогноз ценности здесь не нужно. Зато приходится сгенерировать несколько ответов на один вопрос.</p>
      <p>В этом есть риск. Хороший итог может усилить и случайную ошибку внутри ответа. Если все ответы получили одну оценку, относительного сигнала нет, даже когда они все верны. Штраф за отклонение от опорной модели при этом может действовать.</p>
      <div class="ll-derivation"><h3>Откуда берётся разброс и как он влияет на масштаб</h3><p>Вычитаем среднее из каждой награды, возводим разности в квадрат, усредняем по всем четырём и извлекаем квадратный корень. Получаем стандартное отклонение σ. Деление на него делает сигнал относительным. У разных реализаций могут отличаться делитель, малая добавка и способ нормировки.</p>
        <p>GRPO тоже может использовать ограничение PPO-Clip. Основное отличие в нашем опыте — откуда берётся преимущество.</p></div>
    </div>${next("training", "Обучить две модели")}`;
  const groups = [...root.querySelectorAll(".ll-group fieldset")];
  const presets = {
    weak: [1, 0, 0, 0],
    strong: [1, 2, 2, 2],
    equal: [1, 1, 1, 1],
  };
  function update() {
    const rewards = groups.map((el) =>
      Number(el.querySelector("input:checked").value),
    );
    const { center, spread, values } = groupAdvantages(rewards);
    root
      .querySelectorAll("[data-group]")
      .forEach((b) =>
        b.setAttribute(
          "aria-pressed",
          String(presets[b.dataset.group].every((v, i) => v === rewards[i])),
        ),
      );
    groups.forEach((s, i) => {
      s.previousElementSibling.textContent = ["15", "30", "30 с расчётом"][
        rewards[i]
      ];
      s.nextElementSibling.textContent = signed(values[i]);
      s.nextElementSibling.className = values[i] < 0 ? "ll-negative" : "";
    });
    const first = values[0];
    const title =
      first > 0
        ? "Выше среднего"
        : first < 0
          ? "Ниже среднего"
          : "Нет преимущества";
    root.querySelector("#grpo-result").innerHTML = `<h2>${title}</h2>
      <p>Среднее по группе — <b>${fmt(center)}</b>. Разброс σ — <b>${fmt(spread)}</b>.</p>
      ${
        spread
          ? `<p>Преимущество первого ответа</p>
        <p class="ll-equation">(${rewards[0]} − ${fmt(center)}) / ${fmt(spread)} ≈ ${signed(first)}</p>
        <p>${first ? `Этот пример даёт сигнал ${first > 0 ? "повысить" : "снизить"} вероятность его токенов. Награда за ответ равна ${rewards[0]}, а знак сигнала зависит от соседей.` : "Оценка совпала со средней. Вклад этого ответа в изменение политики равен нулю."}</p>`
          : "<p><b>Все награды совпали.</b> Делить на ноль нельзя. В этой реализации все преимущества становятся нулевыми. Попробуйте поменять один ответ.</p>"
      }
      <p class="ll-caption">Измените группу или оценку в любой строке. Следите за знаком в первой строке.</p>`;
  }
  function preset(id) {
    groups.forEach(
      (el, i) =>
        (el.querySelector(`[value="${presets[id][i]}"]`).checked = true),
    );
    update();
  }
  root
    .querySelectorAll("[data-group]")
    .forEach((b) => (b.onclick = () => preset(b.dataset.group)));
  groups.forEach((el) => (el.onchange = update));
  preset("weak");
}

const questions = [
  [
    "Люди сравнили два ответа, и модель награды уже выучила их предпочтение. Что станет с вероятностью ответа у генератора до шага обучения?",
    ["Она сразу вырастет", "Останется прежней", "Станет равной награде"],
    1,
    "Судья оценивает ответы. Вероятности меняет отдельное обновление политики.",
    "reward",
  ],
  [
    "Критик ожидал 0,9 балла, ответ получил 0,7. Других наград нет. Какой сигнал даёт этот пример в нашем PPO?",
    [
      "Усилить ответ, ведь награда положительна",
      "Нулевой",
      "Ослабить ответ, преимущество −0,2",
    ],
    2,
    "Важна разница между результатом и ожиданием. В нашем примере 0,7 − 0,9 = −0,2.",
    "ppo",
  ],
  [
    "Вероятность удачного токена при сборе была 25%. При ε = 0,2 её подняли до 40%. Где началось плато PPO-Clip?",
    ["На 30%", "На 45%", "На 20%"],
    0,
    "Порог относится к отношению вероятностей. При положительном преимуществе это 25% × 1,2 = 30%. Сама вероятность может оказаться и выше.",
    "ppo",
  ],
  [
    "Все четыре решения получили по 10 баллов. Штраф KL выключен. Что даст наша группа GRPO?",
    ["Максимальное усиление", "Нулевой сигнал", "Выиграет самое короткое"],
    1,
    "В группе нет различий. Нормированное преимущество каждого ответа принято равным нулю.",
    "grpo",
  ],
  [
    "Программа проверяет число в ответе, а GRPO сравнивает четыре попытки. Где здесь обратная связь от людей?",
    ["В самом GRPO", "В числе попыток", "В описании её нет"],
    2,
    "GRPO определяет способ обновления. Проверка числа даёт проверяемую награду. В RLHF источником сигнала служат человеческие оценки.",
    "rlhf",
  ],
  [
    "Награда за развёрнутые ответы растёт. Как убедиться, что модель лучше решает задачи?",
    [
      "Проверить правильность на новых задачах",
      "Посчитать длину ещё раз",
      "Посмотреть только на KL",
    ],
    0,
    "Высокая награда может отражать только длину. Нужна отдельная проверка полезного результата на новых условиях.",
    "training",
  ],
];

let question = 0;
function check() {
  const score = quiz.filter((v, i) => questions[i]?.[2] === v).length;
  if (question === questions.length) {
    root.innerHTML = `<h1>Верно ${score} <em>из ${questions.length}</em></h1>
      <p class="ll-lead">${score === questions.length ? "Теперь попробуйте объяснить другому человеку, почему один ответ может получить противоположные сигналы у PPO и GRPO." : "Вернитесь к опыту, в котором возникла ошибка, и попробуйте объяснить его своими словами."}</p>
      <div class="ll-review">${questions
        .map(
          ([q, , answer, , chapter], i) =>
            `<div><b>${quiz[i] === answer ? "Верно" : "Повторить"}</b><span>${q}</span><a href="#${chapter}">${chapters[chapter]}</a></div>`,
        )
        .join("")}</div>
      <div class="ll-actions"><a class="ll-primary" href="./studio.html">Обучить Transformer</a><button data-again>Пройти ещё раз</button><a href="./#experiments">К другим миссиям</a></div>`;
    root.querySelector("[data-again]").onclick = () => {
      question = 0;
      quiz = [];
      save();
      check();
    };
  } else {
    const [title, options, correct, explanation, topic] = questions[question];
    const chosen = quiz[question];
    root.innerHTML = `<div class="ll-quiz"><h1>Проверка <em>${question + 1} из ${questions.length}</em></h1>
      <h2>${title}</h2><div class="ll-options">${options
        .map(
          (v, i) =>
            `<button data-option="${i}" ${chosen !== undefined ? "disabled" : ""} class="${chosen === undefined ? "" : i === correct ? "ll-right" : i === chosen ? "ll-wrong" : ""}">${v}</button>`,
        )
        .join("")}</div>
      ${
        chosen === undefined
          ? ""
          : `<div class="ll-note" role="status"><b>${chosen === correct ? "Верно." : "Правильный вариант — " + options[correct] + "."}</b> ${explanation}</div>
        <div class="ll-actions"><button class="ll-primary" data-more>${question === questions.length - 1 ? "Подвести итог" : "Следующий вопрос"}</button><a href="#${topic}">Повторить опыт</a></div>`
      }</div>`;
    root.querySelectorAll("[data-option]").forEach(
      (el) =>
        (el.onclick = () => {
          quiz[question] = Number(el.dataset.option);
          save();
          check();
          root.querySelector("[data-more]").focus({ preventScroll: true });
        }),
    );
    const more = root.querySelector("[data-more]");
    if (more)
      more.onclick = () => {
        question++;
        check();
      };
  }
  root.querySelector("h1").tabIndex = -1;
  root.querySelector("h1").focus({ preventScroll: true });
  if (root.getBoundingClientRect().top < 0) root.scrollIntoView();
}

function show() {
  const requested = location.hash.slice(1);
  const id = Object.hasOwn(chapters, requested) ? requested : "rlhf";
  document.title = chapters[id] + " · RL для LLM · RL Лаборатория";
  nav.innerHTML = Object.entries(chapters)
    .map(
      ([route, name], i) =>
        `<a href="#${route}" ${id === route ? 'aria-current="step"' : ""}><span>${i + 1}</span>${name}</a>`,
    )
    .join("");
  const pages = {
    rlhf: preferences,
    reward,
    ppo,
    grpo,
    training: () =>
      mountTraining(
        root,
        votes.length === 3 ? votes : example,
        demoNote(),
        next("quiz", "Проверить себя"),
      ),
    quiz: () => {
      question = Math.min(quiz.length, questions.length);
      check();
    },
  };
  pages[id]();
  window.scrollTo(0, 0);
  const title = root.querySelector("h1");
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
}
window.addEventListener("hashchange", show);
show();
