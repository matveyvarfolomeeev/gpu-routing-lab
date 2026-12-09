import test from "node:test";
import assert from "node:assert/strict";
import {
  missions,
  firstDifference,
  readLocation,
  linkTo,
  record,
  compareRuns,
  sameConditions,
} from "../../experiment-record.mjs";
const result = {
  seed: 42,
  scenario: "burst",
  actions: [128, 32, 8],
  metrics: [{ label: "Просрочки", unit: "запр.", value: 4 }],
  conclusion: "Измерено",
};
test("Опыт, пустая развилка и полный протокол восстанавливаются без раскрытия результата", () => {
  for (const route of Object.keys(missions)) {
    const s = {
      seed: 17,
      scenario: missions[route].scenarios[1],
      actions: [0, 1, 1],
    };
    assert.deepEqual(readLocation(linkTo(route, s)), { route, options: s });
    assert.deepEqual(readLocation(linkTo(route, s, 0)).options.actions, []);
    assert.deepEqual(readLocation(linkTo(route, s, 2)).options.actions, [0, 1]);
    assert.ok(!linkTo(route, s).includes("metrics"));
  }
});
test("Повреждённые или устаревшие ссылки показывают ошибку вместо подмены условий", () => {
  for (const q of [
    "v=2&seed=2&s=burst",
    "v=1&seed=-2&s=burst",
    "v=1&seed=foo&s=burst",
    "v=1&seed=2&s=unknown",
    "v=1&seed=2&s=burst&a=-1",
    "v=1&seed=2&s=burst&a=99999",
  ])
    assert.ok(readLocation("#lab?" + q).error);
});
test("Прогноз проверяется по измеренной метрике только для исходных условий", () => {
  const pred = {
    seed: 42,
    scenario: "burst",
    metric: "Просрочки",
    direction: "max",
    target: 3,
  };
  assert.equal(record("lab", result, pred).forecast.met, false);
  assert.equal(
    record("lab", result, { ...pred, target: 4 }).forecast.met,
    true,
  );
  assert.equal(
    record("lab", result, { ...pred, scenario: "fanout" }).forecast,
    null,
  );
});
test("Разницу можно вычислить только в сопоставимой паре", () => {
  const base = record("lab", result),
    v = record("lab", {
      ...result,
      actions: [128, 16, 8],
      metrics: [{ label: "Просрочки", unit: "запр.", value: 2 }],
    });
  assert.equal(compareRuns(base, v).after, 1);
  assert.equal(compareRuns(base, v).metrics[0].delta, -2);
  assert.equal(sameConditions(base, { ...v, version: 2 }), false);
  assert.throws(() => compareRuns(base, { ...v, seed: 43 }));
});

test("Готовые разборы сохраняют настоящую первую развилку и конечные показатели", async () => {
  const { default: examples } = await import(
    "../../reference-runs.mjs"
  );
  for (const route of Object.keys(missions)) {
    const { a, b, split } = examples[route];
    assert.ok(a.actions.length && b.actions.length);
    assert.equal(firstDifference(a.actions, b.actions), split);
    assert.ok(sameConditions(a, b));
    assert.equal(record(route, a).metrics[0].label, missions[route].metric);
  }
});
