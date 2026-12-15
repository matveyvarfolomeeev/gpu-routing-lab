import { firstDifference, snapshot } from "./experiment-record.mjs?v=f6eaa61482c8";
import { Expedition } from "./nav-model.mjs?v=f6eaa61482c8";
import { RadioMission, WindDispatch } from "./uncertainty-model.mjs?v=f6eaa61482c8";

export function missionMetrics(route, game) {
  if (route === "lab") {
    const metrics = [
      { label: "Просрочки", value: game.misses, unit: "запр." },
      { label: "Фоновое обучение", value: game.work, unit: "примеров" },
      { label: "Пик очереди", value: game.peak_queue, unit: "запр." },
    ];
    if (game.p99_ms !== null)
      metrics.push({ label: "p99", value: game.p99_ms, unit: "мс" });
    return metrics;
  }
  if (route === "grid" || route === "horizon") {
    const metrics = [
      { label: "Итог", value: game.score, unit: "балл." },
      {
        label: "Длительность",
        value: game.history.length,
        unit: route === "grid" ? "шагов" : "дней",
      },
    ];
    if (game.domain.scenario === "convoy") {
      const { done } = game.domain.decode(game.state);
      metrics.push({
        label: "Доставлено",
        value: Number(!!(done & 1)) + Number(!!(done & 2)),
        unit: "грузов",
      });
    }
    return metrics;
  }
  const radio = route === "bandit";
  return [
    {
      label: radio ? "Баллы связи" : "Прибыль",
      value: game.score,
      unit: "баллов",
    },
    {
      label: radio ? "Доставлено" : "Недопоставка",
      value: radio ? game.totalWins : game.shortage,
      unit: radio ? "пакетов" : "МВт·ч",
    },
  ];
}

// The link contains decisions only. Never accept a score or a verdict from the URL.
export async function replayOpponent(route, opponent, request) {
  const { seed, scenario, actions } = snapshot(route, opponent);
  const invalid = "Запись соперника не даёт полного прохождения.";
  if (route === "lab") {
    const { history } = await request("episode-replay", {
      seed,
      mission: scenario,
      moves: actions,
    });
    const final = history.at(-1)?.preview;
    if (!final?.done || history.length !== actions.length) throw Error(invalid);
    return {
      metrics: missionMetrics(route, final.totals),
      served: final.totals.served,
    };
  }
  const game =
    route === "bandit"
      ? new RadioMission(seed, scenario)
      : route === "drift"
        ? new WindDispatch(seed, scenario)
        : new Expedition(route, seed, scenario);
  for (const action of actions) {
    if (!game.choose(action)) throw Error(invalid);
    game.next?.();
  }
  if (!game.done) throw Error(invalid);
  return { metrics: missionMetrics(route, game) };
}

export function challengeResult(player, opponent, replay) {
  const { metrics, served } = replay;
  const fork = firstDifference(player.actions, opponent.actions);
  const rows = metrics.map((m) => ({
    ...m,
    player: player.metrics.find((v) => v.label === m.label)?.value,
  }));
  let delta = rows[0].player - rows[0].value;
  let rule = "Побеждает тот, у кого больше баллов.";
  if (player.route === "lab") {
    const limit = Math.floor(served / 100);
    const safe = rows[0].player <= limit;
    const otherSafe = rows[0].value <= limit;
    rule = `Допустимо просрочек — ${limit}. Среди тех, кто уложился в лимит, выигрывает больший объём обучения.`;
    if (!safe && !otherSafe)
      return { title: "Оба превысили лимит", rule, fork, rows };
    delta = safe === otherSafe ? rows[1].player - rows[1].value : safe ? 1 : -1;
  }
  const title =
    Math.abs(delta) < 1e-8
      ? "Ничья"
      : delta > 0
        ? "Вы выиграли"
        : "Соперник выиграл";
  return { title, rule, fork, rows };
}
