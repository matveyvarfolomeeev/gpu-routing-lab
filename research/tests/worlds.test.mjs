import test from "node:test";
import assert from "node:assert/strict";
import {
  LighthouseGame,
  WindGame,
  discounts,
  voyageDays,
  voyageStep,
} from "../../worlds-model.mjs";

test("wind uses the same prior evidence and observes just the selected counterfactual", () => {
  const a = new WindGame(42),
    b = new WindGame(42);
  assert.deepEqual(a.history, b.history);
  for (let turn = 0; turn < 12; turn++) {
    const site = turn % 2,
      beforeOther = a.mean[1 - site];
    a.choose(site);
    b.choose(1 - site);
    assert.deepEqual(a.tape[20 + turn], b.tape[20 + turn]);
    assert.equal(a.mean[1 - site], beforeOther);
    const r = a.result;
    assert.equal(
      r.after[0],
      r.before[0][site] + (r.energy - r.before[0][site]) / r.count,
    );
    assert.equal(
      r.after[1],
      r.before[1][site] + 0.5 * (r.energy - r.before[1][site]),
    );
    assert.equal(a.history.length, 21 + turn);
    const total = a.energy;
    a.choose(site);
    assert.equal(a.energy, total);
    a.next();
    b.next();
  }
  assert.ok(a.done);
  assert.notDeepEqual(a.history.slice(20), b.history.slice(20));
});

test("lighthouse Q learners match finite-horizon reference choices on reachable states", () => {
  for (const seed of [42, 88, 1234]) {
    const g = new LighthouseGame(seed);
    for (const [i, agent] of g.agents.entries()) {
      const memo = new Map(),
        gamma = discounts[i];
      function oracle(days, station) {
        if (!days) return [0, 0];
        const key = days + "-" + station;
        if (!memo.has(key))
          memo.set(
            key,
            [0, 1].map((a) => {
              const s = voyageStep(g.cargo, days, station, a);
              return s.reward + gamma * Math.max(...oracle(s.days, s.station));
            }),
          );
        return memo.get(key);
      }
      for (let elapsed = 0; elapsed < voyageDays; elapsed++) {
        for (let station = 0; station <= Math.min(2, elapsed); station++) {
          const days = voyageDays - elapsed,
            q = oracle(days, station);
          assert.ok(
            Math.max(...q) - q[agent.advise(g.cargo, days, station).action] <
              1e-5,
          );
        }
      }
    }
    assert.equal(g.agents[0].advise(g.cargo, 8, 0).action, 0);
    assert.equal(g.agents[1].advise(g.cargo, 8, 0).action, 1);
    assert.equal(g.agents[1].advise(g.cargo, 1, 0).action, 0);
  }
});

test("the player determines the next port, time advances even when staying, delivery resets location", () => {
  const a = new LighthouseGame(),
    b = new LighthouseGame();
  a.choose(1);
  b.choose(0);
  assert.deepEqual(a.result.replies, b.result.replies);
  assert.equal(a.station, 1);
  assert.equal(b.station, 0);
  assert.equal(a.days, 7);
  assert.equal(a.score, -1);
  a.choose(1);
  assert.equal(a.days, 7);
  a.next();
  a.choose(1);
  a.next();
  a.choose(1);
  assert.equal(a.station, 0);
  assert.equal(a.deliveries, 1);
  assert.equal(a.score, a.cargo.delivery - 2);
  while (a.days) {
    a.next();
    a.choose(0);
  }
  assert.ok(a.done);
  a.next();
  a.choose(0);
  assert.equal(a.log.length, 8);
});
