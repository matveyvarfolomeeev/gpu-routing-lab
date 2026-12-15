import { sheet } from "./ui.js?v=f6eaa61482c8";
const fmt = (n) => n.toLocaleString("ru-RU", { maximumFractionDigits: 3 });

function deadlineFigure(u, reveal) {
  const x = (t) => (t / 30) * 100;
  const marker = (time, label, cls) =>
    `<span class="time-marker ${cls}" style="--at:${x(time)}%"><b>${label}</b></span>`;
  return `<div class="timeline-fig" aria-label="Обучение от 0 до 16 мс, ответ от 16 до 17 мс">
    <div class="time-captions"><span>Работа GPU</span><span>Время, мс</span></div>
    <div class="timeline-body">
      ${marker(u, `Приход · ${fmt(u)}`, "arrival")}
      <div class="time-operations"><div class="op-train" style="width:${x(16)}%">Обучение</div><div class="op-infer" style="width:${x(1)}%" title="Ответ · 1 мс"></div></div>
      ${marker(u + 12, `Дедлайн · ${fmt(u + 12)}`, "deadline")}
    </div>
    <div class="time-ticks">${[0, 5, 10, 15, 20, 25, 30].map((t) => `<span>${t}</span>`).join("")}</div>
    <div class="fig-legend"><span><i class="swatch-train"></i>Обучение · 16 мс</span><span><i class="swatch-infer"></i>Ответ · 1 мс</span></div>
    ${reveal ? `<p class="fig-verdict">Задержка <b>${fmt(17 - u)} мс</b> при лимите <b>12 мс</b></p>` : ""}
  </div>`;
}

function qFigure(v, reveal) {
  const target = 1 - v + 0.75 * 4;
  return `<div class="q-fig"><div class="figure-numbers">
     <div><small>Q до шага</small><strong>2</strong></div>
     <div><small>Награда</small><strong>+1</strong></div>
     <div><small>Штраф</small><strong>−${fmt(v)}</strong></div>
  </div><div class="figure-equation"><span>Цель обновления</span><b>1 − ${fmt(v)} + 0,75 × 4${reveal ? " = " + fmt(target) : ""}</b></div></div>`;
}

function doubleFigure(v, reveal) {
  const col = v > 4 ? 1 : 0;
  const cell = (value, index, kind) =>
    `<td class="${reveal && index === col ? "traced " + kind : ""}">${value}</td>`;
  return `<table class="double-matrix"><thead><tr><th>Сеть</th><th>Батч 16</th><th>Батч 64</th></tr></thead><tbody>
  <tr><th>Онлайн<small>Выбирает действие</small></th>${cell(4, 0, "pick")}${cell(v, 1, "pick")}</tr>
  <tr><th>Целевая<small>Оценивает выбор</small></th>${cell(5, 0, "read")}${cell(2, 1, "read")}</tr></tbody></table>
  <p class="fig-caption">${reveal ? "Выделенный столбец соответствует выбору онлайн-сети." : "При равных оценках в этом опыте выбирается батч 16."}</p>`;
}

function ppoFigure(v) {
  const x = 26 + ((v - 20) * 252) / 60,
    y = 114 - (Math.min(v / 40, 1.2) - 0.5) * 100;
  return `<div class="ppo-fig"><span>Вклад удачного действия в цель PPO</span>
  <svg viewBox="0 0 310 145" role="img" aria-label="До вероятности 48 процентов вклад растёт, затем остаётся на уровне 1,2.">
    <path d="M26 14V114H280" fill="none" stroke="#a9ac9f"/>
    <path d="M26 44H278 M143.6 44V114" fill="none" stroke="#c3c4b8" stroke-dasharray="3 4"/>
    <path d="M26 114L143.6 44H278" fill="none" stroke="#336557" stroke-width="3.5"/>
    <circle cx="${x}" cy="${y}" r="5" fill="#ad512f" stroke="#fff9ef" stroke-width="2"/>
    <g fill="#4a514c" font-size="9" font-family="system-ui"><text x="0" y="46">1,20</text><text x="3" y="116">0,50</text><text x="23" y="130">20%</text><text x="134" y="130">48%</text><text x="268" y="130">80%</text></g>
  </svg><div class="fig-caption">Вероятность выбранного действия. Точка — ваша настройка, ${fmt(v)}%.</div></div>`;
}

function testFigure(v) {
  return `<table class="double-matrix service-matrix"><thead><tr><th>Политика</th><th>Скорость¹</th><th>Просрочки²</th></tr></thead><tbody><tr><th>Фикс. 32</th><td>100%</td><td>${fmt(v)}%</td></tr><tr><th>Q-learning</th><td>50,4%</td><td>0%</td></tr></tbody></table><p class="fig-caption">¹ Доля скорости фиксированного батча. ² В худшую непустую секунду.</p>`;
}

const units = [
  {
    label: "Дедлайн",
    title: "Успеть ответить",
    text: "GPU занята фоновым обучением до отметки 16 мс. В очередь приходит запрос. Чтобы выдать ответ, ему нужна ещё 1 мс.",
    control: "Момент прихода запроса",
    unit: "мс",
    min: 0,
    max: 16,
    step: 1,
    start: 3,
    question: "Ответ придёт за 12 мс с момента запроса?",
    choices: ["Успеет", "Опоздает"],
    figure: deadlineFigure,
    solve: (u) => ({
      correct: 17 - u <= 12 ? 0 : 1,
      headline: `Запрос ждёт ответ ${fmt(17 - u)} мс`,
      why: `GPU закончит обучение в 16 мс и ответит в 17 мс. От прихода до ответа пройдёт 17 − ${fmt(u)} = ${fmt(17 - u)} мс. ${17 - u > 12 ? "Сервис нарушит дедлайн." : "Сервис уложится в дедлайн."}`,
    }),
    detail:
      "Если запрос придёт в первые 5 мс этого батча, одной блокировки хватит для просрочки. При пуассоновских приходах со средней интенсивностью 100 запросов/с вероятность такого события за один запуск составляет 1 − exp(−100 × 0,005) ≈ 39%.",
    try: "Посмотреть риск на трассе",
    family: "fixed",
  },
  {
    label: "Q-learning",
    title: "Научить агента учитывать штраф",
    text: "Агент выбрал батч 64. Оценка этого действия Q равна 2. За переход агент получил единицу награды и единицу стоимости. Для цели обновления нужны штраф, дисконт и лучшая оценка в следующем состоянии.",
    control: "Вес штрафа η",
    unit: "",
    min: 0,
    max: 8,
    step: 1,
    start: 4,
    question: "Куда сдвинется оценка батча 64?",
    choices: ["Вверх", "Останется на месте", "Вниз"],
    figure: qFigure,
    solve: (v) => {
      const target = 1 - v + 0.75 * 4;
      const next = 2 + 0.08 * (target - 2);
      return {
        correct: next > 2 ? 0 : next === 2 ? 1 : 2,
        headline: `Q после шага — ${fmt(next)}`,
        why: `Лучшее Q в следующем состоянии равно 4. С дисконтом 0,75 цель равна ${fmt(target)}. Таблица проходит 8% расстояния до цели: 2 + 0,08 × (${fmt(target)} − 2) = ${fmt(next)}.`,
      };
    },
    detail:
      "Q оценивает дисконтированную сумму будущих наград. На этом шаге обновляется только ячейка выбранного действия в текущем состоянии. Во время обучения агент иногда пробует случайное действие, а на проверке выбирает максимум Q.",
    try: "Сравнить два штрафа",
    family: "q",
  },
  {
    label: "Double DQN",
    title: "Разделить выбор и оценку",
    text: "В следующем состоянии агент может запустить батч 16 или 64. Две сети оценивают действия по-разному. Сначала найдите максимум в строке онлайн-сети, затем перейдите вниз в том же столбце.",
    control: "Оценка батча 64 онлайн-сетью",
    unit: "",
    min: 2,
    max: 8,
    step: 1,
    start: 6,
    question: "Какое Q следующего действия войдёт в цель?",
    choices: ["2", "5"],
    figure: doubleFigure,
    solve: (v) => ({
      correct: v > 4 ? 0 : 1,
      headline:
        v > 4 ? "Батч 64 получает оценку 2" : "Батч 16 получает оценку 5",
      why:
        v > 4
          ? `Онлайн-сеть выбрала батч 64: ${fmt(v)} > 4. Целевая сеть даёт ему Q = 2. При награде 1, нулевой стоимости и дисконте 0,9 цель равна 1 + 0,9 × 2 = 2,8.`
          : "Онлайн-сеть выбрала батч 16. Целевая сеть даёт ему Q = 5. При награде 1, нулевой стоимости и дисконте 0,9 цель равна 1 + 0,9 × 5 = 5,5.",
    }),
    detail:
      "Разделение выбора и оценки уменьшает завышение Q из-за шума. В симуляторе онлайн-сеть учится на выборках из памяти переходов. Каждые 100 её обновлений целевая сеть копирует веса. Синхронизацию можно увидеть в инспекторе.",
    try: "Посмотреть обновления сети",
    family: "ddqn",
  },
  {
    label: "PPO",
    title: "Ограничить слишком большой шаг",
    text: "В эпизоде PPO выбрал батч 32 с вероятностью 40%. Его преимущество с учётом стоимости равно +1. Посмотрите, как меняется вклад этого удачного действия в цель обучения при изменении его вероятности.",
    control: "Новая вероятность батча 32",
    unit: "%",
    min: 20,
    max: 80,
    step: 1,
    start: 60,
    question: "Вырастет ли вклад, если прибавить ещё один процентный пункт?",
    choices: ["Вырастет", "Останется прежним"],
    figure: ppoFigure,
    solve: (v) => ({
      correct: v >= 48 ? 1 : 0,
      headline:
        v >= 48
          ? "Действие достигло границы clipping"
          : "Вероятность ещё влияет на цель",
      why: `Новая вероятность, делённая на старую, даёт ${v}/40 = ${fmt(v / 40)}. При преимуществе +1 и пороге 0,2 вклад равен min(${fmt(v / 40)}, 1,2) = ${fmt(Math.min(v / 40, 1.2))}. Граница проходит при 48%.`,
    }),
    detail:
      "Clipping ограничивает стимул от одного примера. На общие веса также влияют другие примеры, ошибка критика и энтропия. В симуляторе критик отдельно оценивает награду и стоимость, а штрафной множитель растёт при положительной средней стоимости.",
    try: "Посмотреть вероятности PPO",
    family: "ppo",
  },
  {
    label: "Выбор политики",
    title: "Проверить цену результата",
    text: "На спокойной трассе Tesla T4 обе политики уложились в лимит. Q-learning обработал на 49,6% меньше фоновых примеров в час. Выберите политику, затем измените долю просрочек в учебном примере.",
    control: "Просрочки фиксированного батча",
    unit: "%",
    min: 0,
    max: 3,
    step: 0.1,
    start: 0,
    question:
      "Кого запустить при лимите 1% просрочек в каждую непустую секунду?",
    choices: ["Фикс. 32", "Q-learning"],
    figure: testFigure,
    solve: (v) => ({
      correct: v <= 1 ? 0 : 1,
      headline: v <= 1 ? "Подходит фиксированный батч" : "Подходит Q-learning",
      why:
        v <= 1
          ? "Обе политики укладываются в посекундный лимит. Фиксированный размер 32 оставляет сервису достаточно времени и выполняет больше фонового обучения."
          : "Худшая секунда фиксированной политики превышает лимит. Q-learning остаётся допустимым при этих условиях.",
    }),
    detail:
      "Средняя доля просрочек за эпизод может скрыть нарушение в отдельную секунду. В симуляторе результаты готовой политики проверяются на восьми потоках. Прогноз для нового обучения можно сверить после пилота и ещё раз в конце бюджета.",
    try: "Проверить на восьми потоках",
    family: "evaluate",
  },
];
const steps = units.length;
export function course(launch) {
  const el = document.querySelector("#course");
  const progress = document.querySelector("#progress");
  let index = 0,
    value = units[0].start,
    answer = null,
    explored = false;
  let completed = [];
  try {
    const saved = JSON.parse(
      localStorage.getItem("gpu-routing-course-v1") || "[]",
    );
    if (Array.isArray(saved))
      completed = units.map((_, i) => i).filter((i) => saved.includes(i));
  } catch {}
  function update() {
    const u = units[index],
      revealed = answer !== null,
      sol = u.solve(value);
    progress.textContent = `Решено ${completed.length} из ${steps}`;
    el.querySelector("#experiment").innerHTML = u.figure(value, revealed);
    el.querySelector("#slider-value").textContent =
      fmt(value) + (u.unit ? " " + u.unit : "");
    el.querySelector("#result-zone").hidden = !revealed;
    el.querySelector("#result").innerHTML = revealed
      ? `<p class="answer-state">${explored ? "При новых условиях" : answer === sol.correct ? "Верно" : "Проверим расчёт"}</p><h3>${sol.headline}</h3><p>${sol.why}</p>`
      : "";
    for (const [i, b] of [...el.querySelectorAll("[data-answer]")].entries()) {
      b.setAttribute(
        "aria-pressed",
        String(revealed && !explored && answer === i),
      );
      b.classList.toggle("solution", revealed && sol.correct === i);
    }
    for (const b of el.querySelectorAll("[data-unit]"))
      b.classList.toggle("passed", completed.includes(+b.dataset.unit));
  }
  function navigate(i) {
    index = i;
    value = units[i].start;
    answer = null;
    explored = false;
    render();
    const h = el.querySelector("h1");
    h.focus({ preventScroll: true });
    h.scrollIntoView({ block: "start" });
  }
  function render() {
    const u = units[index];
    el.innerHTML = `<article class="gpu-story">
      <div class="story-navigation"><div class="lesson-list" role="navigation" aria-label="Уроки GPU"><div>${units.map((x, i) => `<button data-unit="${i}" aria-current="${i === index ? "step" : "false"}">${i + 1}. ${x.label}</button>`).join("")}</div></div><div class="step-strokes" aria-hidden="true">${units.map((_, i) => `<i class="${i <= index ? "visited" : ""}"></i>`).join("")}</div></div>
      <h1 tabindex="-1">${u.title}</h1><p class="story-lead">${u.text}</p>
      <div class="story-work"><div id="experiment"></div><div class="story-question"><h2>${u.question}</h2><div class="story-choices">${u.choices.map((v, i) => `<button data-answer="${i}" aria-pressed="false">${v}</button>`).join("")}</div></div></div>
      <div id="result-zone" hidden><div id="result" aria-live="polite"></div><div class="story-follow"><div class="lesson-slider"><label class="story-dial"><span>${u.control} <output id="slider-value"></output></span><input id="dial" type="range" min="${u.min}" max="${u.max}" step="${u.step}" value="${value}"></label></div>
      ${sheet("lesson-method", "Разбор алгоритма", `<p>${u.detail}</p>`, { symbol: "book", title: `Подробнее об алгоритме` })}</div>
      <div class="story-actions">${index < steps - 1 ? `<button class="story-next" id="forward">Далее · ${units[index + 1].label} →</button>` : ""}<button class="${index === steps - 1 ? "story-next" : "story-try"}" id="try-lab">${u.try} ↗</button></div></div>
    </article>`;
    for (const b of el.querySelectorAll("[data-unit]"))
      b.onclick = () => navigate(+b.dataset.unit);
    for (const b of el.querySelectorAll("[data-answer]"))
      b.onclick = () => {
        explored = false;
        answer = +b.dataset.answer;
        if (answer === u.solve(value).correct && !completed.includes(index)) {
          completed.push(index);
          try {
            localStorage.setItem(
              "gpu-routing-course-v1",
              JSON.stringify(completed),
            );
          } catch {}
        }
        update();
        el.querySelector("#result").scrollIntoView({ block: "nearest" });
      };
    el.querySelector("#dial").oninput = (e) => {
      value = Number(e.target.value);
      explored = true;
      update();
    };
    if (index < steps - 1)
      el.querySelector("#forward").onclick = () => navigate(index + 1);
    el.querySelector("#try-lab").onclick = () => launch(u.family, value);
    update();
  }
  render();
}
