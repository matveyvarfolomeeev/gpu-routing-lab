const units = [
  {
    label: "Дедлайн",
    title: "Сколько времени запрос простоит в очереди?",
    text: "Одна GPU обслуживает запросы и в паузах учит фоновую модель. Планировщик здесь — RL-агент. Он видит недавние приходы, выбирает действие (подождать или запустить микробатч), затем узнаёт награду за работу и стоимость просрочек. Запущенную операцию он может прервать только на её границе.",
    control: "Приход запроса после старта батча, мс",
    min: 0,
    max: 16,
    step: 1,
    start: 3,
    question: "Запрос уложится в дедлайн 12 мс?",
    choices: ["Уложится", "Опоздает"],
    diagram: (u) => ({
      length: 20,
      unit: "мс",
      bars: [
        ["GPU · обучение", 0, 16],
        ["Приход запроса", u, u + 0.15],
        ["GPU · инференс", 16, 17],
      ],
      note: "Фоновый батч занимает 16 мс. Инференсу нужна ещё 1 мс.",
    }),
    solve: (u) => ({
      correct: 17 - u <= 12 ? 0 : 1,
      why: `Ответ будет готов на отметке 17 мс. От прихода до ответа пройдёт 17 − ${u} = ${17 - u} мс. Ровно в дедлайн считается успехом.`,
    }),
    detail:
      "Если запрос придёт в первые 5 мс этого батча, одна блокировка уже гарантирует просрочку. Для пуассоновского потока 100 запросов/с вероятность хотя бы одного такого прихода равна 1 − exp(−100 × 0,005) ≈ 39%. Накопленная очередь может увеличить риск.",
    try: "Нарисовать всплеск",
    family: "fixed",
  },
  {
    label: "Q-learning",
    title: "Как штраф меняет ценность действия?",
    text: "Q(s, a) оценивает будущую суммарную награду после выбора действия a в состоянии s. Посмотрим на одно табличное обновление для батча 64. За переход агент получил награду r = 1 и стоимость c = 1.",
    control: "Вес штрафа η",
    min: 0,
    max: 8,
    step: 1,
    start: 4,
    question: "После обновления Q для батча 64 вырастет или упадёт?",
    choices: ["Вырастет", "Останется прежней", "Упадёт"],
    diagram: (v) => ({
      cells: [
        ["Q до шага", "2,00"],
        ["Лучшее Q дальше", "4,00"],
        ["Дисконт γ", "0,75"],
      ],
      note: "В этом примере скорость обучения равна 0,08. Меняйте штраф, сохраняя переход.",
    }),
    solve: (v) => {
      const target = 1 - v + 0.75 * 4,
        d = 0.08 * (target - 2);
      return {
        correct: d > 0 ? 0 : d === 0 ? 1 : 2,
        why: `Цель = 1 − ${v} × 1 + 0,75 × 4 = ${target}. Новая оценка = 2 + 0,08 × (${target} − 2) = ${fmt(2 + d)}. Обновилась ячейка выбранного действия.`,
      };
    },
    detail:
      "Во время обучения агент иногда пробует случайное допустимое действие — так он получает опыт за пределами текущего лучшего выбора. При проверке табличная политика берёт максимум Q. Большой штраф способен сделать ожидание выгоднее обучения.",
    try: "Сравнить два штрафа",
    family: "q",
  },
  {
    label: "Double DQN",
    title: "Какая сеть оценивает следующий шаг?",
    text: "В большом пространстве состояний Q предсказывает нейросеть. При обновлении Double DQN онлайн-сеть выбирает следующее действие, а его значение берётся из целевой сети. Здесь разрешены батчи 16 и 64.",
    control: "Оценка батча 64 онлайн-сетью",
    min: 2,
    max: 8,
    step: 1,
    start: 6,
    question: "Какое Q войдёт в цель из следующего состояния?",
    choices: ["2", "5"],
    diagram: (v) => ({
      matrix: [
        ["Сеть", "Батч 16", "Батч 64"],
        ["Онлайн", "4", String(v)],
        ["Целевая", "5", "2"],
      ],
      note: "При равных значениях здесь выбирается первое действие.",
    }),
    solve: (v) => ({
      correct: v > 4 ? 0 : 1,
      why:
        v > 4
          ? `Онлайн-сеть выбирает батч 64: ${v} > 4. Его оценка в целевой сети равна 2. Поэтому при r = 1, c = 0 и γ = 0,9 цель равна 2,8.`
          : `Онлайн-сеть выбирает батч 16. Его оценка в целевой сети равна 5. При r = 1, c = 0 и γ = 0,9 цель равна 5,5.`,
    }),
    detail:
      "Разделение выбора и оценки уменьшает завышение Q из-за шума. В симуляторе онлайн-сеть учится на выборках из памяти переходов. Целевая сеть копирует веса каждые 100 обновлений онлайн-сети. Эти моменты отмечены в инспекторе.",
    try: "Посмотреть обновления сети",
    family: "ddqn",
  },
  {
    label: "PPO",
    title: "Почему увеличение вероятности перестаёт помогать?",
    text: "Актор PPO задаёт распределение по разрешённым действиям. В обучающем эпизоде он выбрал батч 32 с вероятностью 40%. Его преимущество с учётом стоимости положительно и равно 1. Рассмотрим вклад одного перехода в цель актора.",
    control: "Новая вероятность батча 32, %",
    min: 20,
    max: 80,
    step: 1,
    start: 60,
    question:
      "Увеличит ли ещё один процентный пункт вклад этого удачного действия в clipped-цель?",
    choices: ["Да", "Нет, достигнут потолок"],
    diagram: (v) => ({
      length: 100,
      unit: "%",
      bars: [
        ["До обновления", 0, 40],
        ["После обновления", 0, v],
        ["Верхняя граница", 0, 48],
      ],
      note: "Порог clipping равен 0,2. Исходная вероятность и оценки преимущества в этом сравнении зафиксированы.",
    }),
    solve: (v) => ({
      correct: v >= 48 ? 1 : 0,
      why: `Отношение вероятностей равно ${v}/40 = ${fmt(v / 40)}. При A = 1 вклад равен min(отношение, 1,20) = ${fmt(Math.min(v / 40, 1.2))}. Верхняя граница достигается уже при 48%.`,
    }),
    detail:
      "Clipping ограничивает стимул от конкретного примера. Общие веса всё ещё меняются под действием других примеров, критика и энтропии. Здесь критик оценивает награду и стоимость отдельно. При росте стоимости растёт множитель штрафа, и рискованные действия получают меньшее преимущество.",
    try: "Исследовать политику PPO",
    family: "ppo",
  },
  {
    label: "Проверка",
    title: "Как выбрать политику для реального сервиса?",
    text: "На спокойной трассе Tesla T4 политики fixed-32 и Q-learning дали ноль просрочек. Q-learning обработал на 49,6% меньше фоновых примеров в час. Теперь у одного фиксированного батча выросла доля просрочек в самой плохой секунде. Это учебное изменение исходного опыта.",
    control: "Просрочки fixed-32 в худшую секунду, %",
    min: 0,
    max: 3,
    step: 0.1,
    start: 0,
    question: "Кого выбрать при лимите 1% в каждую непустую секунду?",
    choices: ["Fixed-32", "Q-learning"],
    diagram: (v) => ({
      matrix: [
        ["Политика", "Примеры/ч¹", "Худшая секунда"],
        ["Fixed-32", "100%", fmt(v) + "%"],
        ["Q-learning", "50,4%", "0%"],
      ],
      note: "¹ Относительно скорости fixed-32. В этом опыте сначала проверяется допустимость политики, затем скорость.",
    }),
    solve: (v) => ({
      correct: v <= 1 ? 0 : 1,
      why:
        v <= 1
          ? "Обе политики укладываются в лимит. При этом fixed-32 выполняет больше полезного обучения."
          : "Fixed-32 нарушает посекундный лимит. При заданных условиях допустима Q-learning.",
    }),
    detail:
      "Проверьте решение на нескольких seed. Средняя доля просрочек по всему эпизоду может скрыть плохую секунду. Прогноз до обучения — проверяемая гипотеза: сравните его диапазон с фактом после пилота и к концу бюджета.",
    try: "Проверить на восьми потоках",
    family: "evaluate",
  },
];
const fmt = (v) => v.toLocaleString("ru-RU", { maximumFractionDigits: 3 });
export function course(launch) {
  const el = document.querySelector("#course"),
    progress = document.querySelector("#progress");
  let index = 0,
    value = units[0].start,
    answer = null;
  let completed = [];
  try {
    const saved = JSON.parse(
      localStorage.getItem("gpu-routing-course-v1") || "[]",
    );
    if (Array.isArray(saved))
      completed = units.map((_, i) => i).filter((i) => saved.includes(i));
  } catch {}
  function diagram(d) {
    if (d.cells)
      return (
        '<div class="numbers">' +
        d.cells
          .map(
            ([k, v]) => `<div><small>${k}</small><strong>${v}</strong></div>`,
          )
          .join("") +
        "</div>"
      );
    if (d.matrix)
      return (
        '<table class="example">' +
        d.matrix
          .map(
            (row, i) =>
              "<tr>" +
              row.map((v) => (i ? `<td>${v}</td>` : `<th>${v}</th>`)).join("") +
              "</tr>",
          )
          .join("") +
        "</table>"
      );
    return (
      '<div class="stripes">' +
      d.bars
        .map(
          ([k, a, b], i) =>
            `<div><span>${k}</span><div class="rail"><i style="left:${(100 * a) / d.length}%;width:${(100 * (b - a)) / d.length}%;--tone:var(--tone${i})"></i></div><b>${fmt(k.startsWith("Приход") ? a : b)} ${d.unit}</b></div>`,
        )
        .join("") +
      "</div>"
    );
  }
  function navigate(i) {
    index = i;
    value = units[i].start;
    answer = null;
    render();
  }
  function update() {
    const u = units[index],
      d = u.diagram(value),
      sol = u.solve(value);
    el.querySelector("#experiment").innerHTML = diagram(d);
    el.querySelector("#experiment-note").textContent = d.note;
    el.querySelector("#slider-value").textContent = fmt(value);
    const result = el.querySelector("#result");
    result.hidden = answer === null;
    if (answer !== null) {
      result.innerHTML = `<strong>${answer === sol.correct ? "Верно." : "Разберём выбор."}</strong> ${sol.why}<p>${u.detail}</p>`;
      if (answer === sol.correct && !completed.includes(index)) {
        completed.push(index);
        try {
          localStorage.setItem(
            "gpu-routing-course-v1",
            JSON.stringify(completed),
          );
        } catch {}
      }
    }
    for (const [i, b] of [...el.querySelectorAll("[data-answer]")].entries())
      b.setAttribute("aria-pressed", String(i === answer));
    progress.textContent = `Решено ${completed.length} из ${units.length}`;
    for (const b of el.querySelectorAll("[data-unit]"))
      b.classList.toggle("passed", completed.includes(+b.dataset.unit));
  }
  function render() {
    const u = units[index];
    el.innerHTML = `<div class="module-nav" aria-label="Выбор темы">${units.map((r, i) => `<button data-unit="${i}" aria-current="${i === index ? "step" : "false"}">${r.label}</button>`).join("")}</div><article class="exercise"><div><h2>${u.title}</h2><p>${u.text}</p><div id="experiment"></div><small id="experiment-note"></small><label class="dial"><span>${u.control} <output id="slider-value"></output></span><input id="dial" type="range" min="${u.min}" max="${u.max}" step="${u.step}" value="${value}"></label></div><div class="challenge"><h3>${u.question}</h3><div class="choices">${u.choices.map((v, i) => `<button data-answer="${i}" aria-pressed="false">${v}</button>`).join("")}</div><div id="result" aria-live="polite" hidden></div><div class="lesson-actions"><button class="primary" id="try-lab">${u.try} ↗</button>${index < units.length - 1 ? '<button id="forward">Следующая тема →</button>' : ""}</div></div></article>`;
    for (const b of el.querySelectorAll("[data-unit]"))
      b.onclick = () => navigate(+b.dataset.unit);
    for (const b of el.querySelectorAll("[data-answer]"))
      b.onclick = () => {
        answer = +b.dataset.answer;
        update();
      };
    el.querySelector("#dial").oninput = (e) => {
      value = Number(e.target.value);
      answer = null;
      update();
    };
    el.querySelector("#try-lab").onclick = () => launch(u.family, value);
    if (el.querySelector("#forward"))
      el.querySelector("#forward").onclick = () => navigate(index + 1);
    update();
  }
  render();
}
