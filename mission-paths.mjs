/** Public, fixed missions with verifiable objectives. No unseen outcomes in the brief. */
export const paths = {
  bandit: {
    basic: "bandit-basics",
    lesson: "Три автомата",
    intro:
      "Сравните шесть историй выигрышей или сыграйте длинную серию со сменой лидера.",
    title: "Радиомолчание",
    seed: 42,
    scenario: "blackout",
    rule: "Обычные квитанции, ожидаемые после передач 5–11, задержатся до конца передачи 12. Экспресс работает.",
    goal: "Наберите 45 баллов связи за 16 передач.",
    pass: (m) => m["Баллы связи"] >= 45,
  },
  drift: {
    basic: "drift-basics",
    lesson: "Смена ветра",
    intro:
      "Подключите одну из двух турбин. Решите, когда перестать доверять старым замерам.",
    title: "Два пика спроса",
    seed: 261,
    scenario: "peaks",
    rule: "В часы 3–4 и 7–8 недопоставка стоит 9 баллов за МВт·ч. Цена продажи высока как раз перед пиками.",
    goal: "Заработайте 50 баллов при дефиците не более 3 МВт·ч.",
    pass: (m) => m["Прибыль"] >= 50 && m["Недопоставка"] <= 3,
  },
  grid: {
    basic: "grid-basics",
    lesson: "Тропа у обрыва",
    intro:
      "Дойдите до финиша. Узнайте, почему SARSA и Q-learning выбирают разные пути у края.",
    title: "Паводок",
    seed: 741,
    scenario: "flood",
    rule: "С 9-го по 16-й шаг вода поднимается. Можно переждать, взять лебёдку или рискнуть на броде.",
    goal: "Верните регистратор за 26 шагов и наберите 30 баллов.",
    pass: (m) => m["Итог"] >= 30 && m["Длительность"] <= 26,
  },
  horizon: {
    basic: "horizon-basics",
    lesson: "Рейс к маяку",
    intro:
      "За восемь дней заработайте больше, чем близорукий капитан. Проверьте стоимость последнего рейса.",
    title: "Рейсы с конвоем",
    seed: 137,
    scenario: "convoy",
    rule: "На 3-й, 7-й и 10-й день конвой защищает любой переход. Успейте к срокам на 4-й и 8-й дни.",
    goal: "Сдайте оба груза за 11 дней и наберите 35 баллов.",
    pass: (m) =>
      m["Итог"] >= 35 && m["Длительность"] <= 11 && m["Доставлено"] === 2,
  },
  lab: {
    basic: "duel",
    lesson: "Один ход на GPU",
    intro:
      "Решите шесть независимых ситуаций. Узнайте, какой батч успеет закончиться вовремя.",
    title: "Веер вызовов",
    seed: 42,
    scenario: "fanout",
    rule: "Запросы поступают группами. У каждого 12 мс на ответ. Длинный батч блокирует сразу несколько запросов.",
    goal: "Обработайте 304 примера или больше. Допустима одна просрочка.",
    pass: (m) => m["Фоновое обучение"] >= 304 && m["Просрочки"] <= 1,
  },
};

export function trialFor(route, state) {
  const trial = paths[route];
  return trial &&
    state?.seed === trial.seed &&
    state.scenario === trial.scenario
    ? trial
    : null;
}

export function passedTrial(run) {
  const trial = trialFor(run.route, run);
  if (!trial) return false;
  return trial.pass(
    Object.fromEntries(run.metrics.map((m) => [m.label, m.value])),
  );
}
