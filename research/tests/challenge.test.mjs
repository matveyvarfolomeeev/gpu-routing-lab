import test from "node:test";
import assert from "node:assert/strict";
import {
  challengeLink,
  readLocation,
} from "../../experiment-record.mjs";
import {
  challengeResult,
  replayOpponent,
} from "../../challenge.mjs";
import {
  clearDraft,
  matchingDraft,
  readDraft,
  resumeLink,
  saveDraft,
} from "../../drafts.mjs";
import examples from "../../reference-runs.mjs";

test("invitations contain decisions only, and the player begins with an empty history", () => {
  for (const { b } of Object.values(examples)) {
    const link = challengeLink(b.route, b);
    assert.deepEqual(readLocation(link), {
      route: b.route,
      options: {
        seed: b.seed,
        scenario: b.scenario,
        actions: [],
        against: b.actions,
      },
    });
    assert.doesNotMatch(link, /metrics|forecast|result|date|score|&a=/);
  }
  for (const invalid of ["", "-1", "3..0", "999999", "0.".repeat(2048) + "0"]) {
    assert.ok(
      readLocation("#grid?v=1&s=calm&seed=42&against=" + invalid).error,
    );
  }
});

test("replay reconstructs real outcomes, rejects illegal actions and incomplete games", async () => {
  for (const route of ["grid", "horizon", "bandit", "drift"]) {
    const { a, b, split } = examples[route];
    const replay = await replayOpponent(route, { ...b, metrics: [] });
    assert.deepEqual(replay.metrics, b.metrics);
    const comparison = challengeResult(a, b, replay);
    assert.equal(comparison.fork, split);
    assert.equal(challengeResult(b, b, replay).title, "Ничья");
    await assert.rejects(
      replayOpponent(route, { ...b, actions: b.actions.slice(0, -1) }),
    );
    await assert.rejects(
      replayOpponent(route, { ...b, actions: [...b.actions, 0] }),
    );
  }
});

test("the GPU limit is applied before comparing work", async () => {
  const { a, b } = examples.lab;
  const replay = await replayOpponent("lab", b, (request, body) => {
    assert.equal(request, "episode-replay");
    assert.deepEqual(body, { seed: 42, moves: b.actions, mission: "burst" });
    const preview = {
      done: true,
      totals: { misses: 0, served: 60, work: 360, peak_queue: 8, p99_ms: 5.89 },
    };
    return { history: b.actions.map(() => ({ preview })) };
  });
  assert.equal(challengeResult(a, b, replay).title, "Соперник выиграл");
  assert.equal(challengeResult(b, b, replay).title, "Ничья");
  assert.equal(
    challengeResult(a, a, { served: 60, metrics: a.metrics }).title,
    "Оба превысили лимит",
  );
  await assert.rejects(replayOpponent("lab", a, () => ({ history: [] })));
});

test("an older tab cannot clear a newer draft, and a challenge retains its original forecast", (t) => {
  const storage = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
  const { a, b } = examples.grid;
  const prediction = {
    seed: a.seed,
    scenario: a.scenario,
    direction: "min",
    target: 22,
    metric: "Итог",
  };
  const old = saveDraft("grid", { ...a, actions: [0] }, prediction);
  const recent = saveDraft(
    "grid",
    { ...a, actions: [0, 0] },
    prediction,
    b.actions,
  );
  clearDraft("grid", old);
  assert.deepEqual(readDraft("grid"), recent);
  const link = resumeLink("grid", recent);
  const { options } = readLocation(link);
  assert.deepEqual(matchingDraft("grid", options).forecast, prediction);
  assert.equal(matchingDraft("grid", { ...options, against: null }), null);
  clearDraft("grid", recent);
  assert.equal(readDraft("grid"), null);
});
