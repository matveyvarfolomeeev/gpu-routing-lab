/** Versioned, reproducible mission links and journal records. No model or DOM dependencies. */
export const protocolVersion = 1;
export const missions = {
  lab: {
    title: "Диспетчер GPU",
    scenarios: ["burst", "fanout", "rollout"],
    metric: "Просрочки",
    units: "запр.",
    direction: "max",
    question:
      "Сколько фона выдержит общая GPU, если запросы придут группой или обслуживание внезапно подорожает?",
    protocol:
      "Приходы и выборки длительностей зафиксированы начальным числом. Очередь, остаток батча и следующее свободное окно зависят от ваших ходов.",
    source: [
      "Публикация трасс Mooncake",
      "https://github.com/kvcache-ai/Mooncake/blob/main/FAST25-release/README.md",
    ],
  },
  bandit: {
    title: "Радиорубка",
    scenarios: ["relay", "direct", "blackout"],
    metric: "Баллы связи",
    units: "баллов",
    direction: "min",
    question:
      "Стоит ли тратить ресурс на быстрое подтверждение, если качество канала зависит от текущего контекста?",
    protocol:
      "До отправки известны контекст и уже пришедшие подтверждения. Сравните контекстные оценки LinUCB и выборку Томпсона с политикой, объединяющей наблюдения.",
    source: [
      "Li и др. · Contextual Bandits",
      "https://arxiv.org/abs/1003.0146",
    ],
  },
  drift: {
    title: "Диспетчер ветропарка",
    scenarios: ["evening", "stable", "peaks"],
    metric: "Прибыль",
    units: "баллов",
    direction: "min",
    question:
      "Когда сохранить энергию до пика спроса и когда платное наблюдение окупится?",
    protocol:
      "Режим ветра скрыт. Действия меняют заряд и доступную информацию. Сравнивайте диспетчеров на одинаковых погодных последовательностях.",
    source: [
      "Kaelbling и др. · Planning and Acting in Partially Observable Stochastic Domains",
      "https://people.csail.mit.edu/lpk/papers/aij98-pomdp.pdf",
    ],
  },
  grid: {
    title: "Перевал",
    scenarios: ["calm", "squall", "flood"],
    metric: "Итог",
    units: "балл.",
    direction: "min",
    question:
      "Как изменится обратная дорога, когда у экспедиции появятся лебёдка и регистратор, а на короткой тропе начнутся порывы?",
    protocol:
      "Состояние включает положение и снаряжение. Проверяйте стоимость короткого пути и обхода при одинаковой карте и условиях.",
    source: [
      "MiniGrid · DoorKey",
      "https://minigrid.farama.org/environments/minigrid/DoorKeyEnv/",
    ],
  },
  horizon: {
    title: "Снабжение архипелага",
    scenarios: ["regular", "storm", "convoy"],
    metric: "Итог",
    units: "балл.",
    direction: "min",
    question:
      "Какой контракт взять, когда грузовое место одно, топливо ограничено, а погода может закрыть маршрут?",
    protocol:
      "Цена действия зависит от места судна, груза и оставшегося времени. Сравнивайте целые рейсы при одном манифесте.",
    source: [
      "Gymnasium · Taxi",
      "https://gymnasium.farama.org/environments/toy_text/taxi/",
    ],
  },
};

export function snapshot(route, input = {}) {
  if (!Object.hasOwn(missions, route)) throw Error("Неизвестная миссия.");
  const {
    seed = 42,
    scenario = missions[route].scenarios[0],
    actions = [],
  } = input;
  if (!Number.isSafeInteger(seed) || seed < 0 || seed >= 2 ** 31)
    throw Error("Некорректный seed.");
  if (!missions[route].scenarios.includes(scenario))
    throw Error("Неизвестные условия миссии.");
  if (
    !Array.isArray(actions) ||
    actions.length > 2048 ||
    !actions.every((a) => Number.isSafeInteger(a) && a >= 0 && a <= 1024)
  )
    throw Error("Некорректная запись ходов.");
  return { seed, scenario, actions: actions.slice() };
}

export function linkTo(route, data = {}, length = undefined) {
  const { seed, scenario, actions } = snapshot(route, data);
  const p = new URLSearchParams({
    v: String(protocolVersion),
    seed: String(seed),
    s: scenario,
  });
  const kept = actions.slice(0, length ?? actions.length);
  if (kept.length) p.set("a", kept.join("."));
  return "#" + route + "?" + p;
}

export function challengeLink(route, opponent, moves = []) {
  const { seed, scenario, actions } = snapshot(route, opponent);
  if (!actions.length) throw Error("Нет ходов соперника.");
  return (
    linkTo(route, { seed, scenario, actions: moves }) +
    "&against=" +
    actions.join(".")
  );
}

function parseMoves(moves) {
  if (!moves || moves.length > 9000 || !/^\d+(\.\d+)*$/.test(moves))
    throw Error("Неверная последовательность ходов.");
  return moves.split(".").map(Number);
}

export function readLocation(hash) {
  const [route, query] = hash.replace(/^#/, "").split("?");
  if (!Object.hasOwn(missions, route) || !query)
    return { route: route || "home", options: null };
  try {
    const p = new URLSearchParams(query);
    if (p.get("v") !== String(protocolVersion))
      throw Error("Версия правил этой ссылки не поддерживается.");
    if (!/^\d{1,10}$/.test(p.get("seed")))
      throw Error("Неверное начальное число.");
    const options = snapshot(route, {
      seed: Number(p.get("seed")),
      scenario: p.get("s"),
      actions: p.has("a") ? parseMoves(p.get("a")) : [],
    });
    if (p.has("against")) {
      options.against = snapshot(route, {
        ...options,
        actions: parseMoves(p.get("against")),
      }).actions;
    }
    return { route, options };
  } catch (e) {
    return { route, error: e.message, options: null };
  }
}

export function record(route, detail, expectation = null, now = Date.now()) {
  const state = snapshot(route, detail);
  if (
    !state.actions.length ||
    !Array.isArray(detail.metrics) ||
    !detail.metrics.length ||
    detail.metrics.length > 32 ||
    !detail.metrics.every(
      (m) =>
        typeof m.label === "string" &&
        m.label.length <= 140 &&
        Number.isFinite(m.value) &&
        typeof m.unit === "string" &&
        m.unit.length <= 48,
    )
  )
    throw Error("Нет измерений завершённого опыта.");
  const metrics = detail.metrics.map(({ label, value, unit }) => ({
    label,
    value,
    unit,
  }));
  let forecast = null;
  if (
    expectation?.seed === state.seed &&
    expectation?.scenario === state.scenario &&
    ["min", "max"].includes(expectation.direction) &&
    Number.isFinite(expectation.target)
  ) {
    const metric = metrics.find((m) => m.label === expectation.metric);
    if (metric)
      forecast = {
        ...expectation,
        actual: metric.value,
        met:
          expectation.direction === "min"
            ? metric.value >= expectation.target
            : metric.value <= expectation.target,
      };
  }
  return {
    version: protocolVersion,
    route,
    ...state,
    metrics,
    conclusion: String(detail.conclusion ?? "").slice(0, 1200),
    date: now,
    forecast,
  };
}

export function sameConditions(a, b) {
  return (
    a.version === b.version &&
    a.route === b.route &&
    a.seed === b.seed &&
    a.scenario === b.scenario
  );
}
export function firstDifference(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++)
    if (a[i] !== b[i]) return i;
  return a.length === b.length ? null : Math.min(a.length, b.length);
}

export function compareRuns(base, variant) {
  if (!sameConditions(base, variant))
    throw Error("Для сравнения нужны одна миссия, сценарий, версия и seed.");
  const diff = firstDifference(base.actions, variant.actions);
  return {
    after: diff,
    metrics: variant.metrics.flatMap((m) => {
      const ref = base.metrics.find(
        (x) => x.label === m.label && x.unit === m.unit,
      );
      return ref ? [{ ...m, base: ref.value, delta: m.value - ref.value }] : [];
    }),
  };
}
