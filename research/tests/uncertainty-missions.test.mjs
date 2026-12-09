import test from "node:test";
import assert from "node:assert/strict";
import {
  RadioMission,
  WindDispatch,
  posterior,
  dispatch,
  contract,
  WIND_HOURS,
  CAPACITY,
  batchStudy,
  pairedInterval,
  pairedStudyData,
  replayPolicy,
} from "../../uncertainty-model.mjs";

const near = (x, y, tol = 1e-8) =>
  assert.ok(Math.abs(x - y) < tol, `${x} differs from ${y}`);

test("delayed ACK cannot update advice before arrival; express trades one point and token for evidence", () => {
  const delayed = new RadioMission(42),
    fast = new RadioMission(42);
  const old = delayed.arms[0].n;
  assert.ok(delayed.choose(0));
  assert.ok(fast.choose(3));
  assert.equal(delayed.arms[0].n, old);
  assert.equal(fast.arms[0].n, old + 1);
  assert.equal(delayed.acks.length, 12);
  assert.equal(delayed.pending.length, 1);
  assert.equal(fast.acks.length, 13);
  assert.equal(fast.used, 1);
  assert.equal(fast.score, 5 * fast.outcome(0, 0) - 1);
  assert.equal(delayed.choose(0), false);
  delayed.next();
  delayed.choose(2);
  assert.equal(delayed.acks.at(-1).from, 0);
  assert.deepEqual(delayed.acks.at(-1).x, delayed.context(0));
  const open = new RadioMission(42, "direct");
  assert.equal(open.choose(3), false);
});
test("ridge predictions solve normal equations on exactly the acknowledged features", () => {
  const g = new RadioMission(7);
  for (let t = 0; t < g.length; t++) {
    assert.ok(g.choose(t % 3));
    g.next();
  }
  assert.ok(g.done);
  assert.equal(g.pending.length, 0);
  assert.equal(g.score, 5 * g.totalWins);
  for (const [arm, m] of g.arms.entries()) {
    const points = g.acks.filter((p) => p.arm === arm);
    const gram = Array.from({ length: 3 }, (_, i) =>
      Array.from(
        { length: 3 },
        (_, j) =>
          Number(i === j) + points.reduce((s, p) => s + p.x[i] * p.x[j], 0),
      ),
    );
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++)
        near(
          gram[i].reduce((s, v, k) => s + v * m.inv[k][j], 0),
          Number(i === j),
        );
    assert.deepEqual(
      m.b,
      [0, 1, 2].map((i) =>
        points.reduce((v, p) => v + p.x[i] * p.ack, i === 0 ? 0.5 : 0),
      ),
    );
  }
});
test("radio choices never use hidden propensity or the next unreceived outcome", () => {
  const a = new RadioMission(51),
    b = new RadioMission(51);
  a.choose(1);
  b.choose(1);
  a.next();
  b.next();
  b.pending[0].ack ^= 1;
  b.theta = b.theta.map(() => [0.98, 0, 0]);
  assert.deepEqual(b.advice(), a.advice());
  assert.deepEqual(b.context(), a.context());
});
test("wind accounting conserves energy and money at every feasible action and end-of-shift balance", () => {
  for (const scenario of ["stable", "evening"])
    for (let hour = 0; hour < WIND_HOURS; hour++) {
      for (let soc = 0; soc <= CAPACITY; soc++)
        for (let action = 0; action < 4; action++)
          for (const generated of [0, 3]) {
            const f = dispatch(
              { hour, soc, last: 0, scenario },
              action,
              generated,
            );
            near(soc + generated, f.delivered + f.sold + f.stored + f.spill);
            near(f.delivered + f.shortage, contract(hour, scenario).demand);
            near(f.salvage, hour === WIND_HOURS - 1 ? f.stored : 0);
            assert.ok(f.stored <= CAPACITY && f.stored >= 0);
            near(
              f.profit,
              3 * f.delivered -
                5 * f.shortage +
                f.sold * contract(hour, scenario).price -
                0.8 * f.switching +
                f.salvage,
            );
          }
    }
});
test("radar is a paid within-hour observation with Bayes likelihoods, repeat blocked", () => {
  const g = new WindDispatch(9);
  const prior = g.belief,
    charge = g.soc;
  g.choose(4);
  const r = g.result;
  near(
    g.belief,
    posterior(prior, r.reading ? 0.89 : 0.11, r.reading ? 0.11 : 0.89),
  );
  near(g.score, -0.65);
  assert.equal(g.hour, 0);
  assert.equal(g.soc, charge);
  assert.equal(g.scans, 1);
  assert.equal(g.choose(0), false);
  g.next();
  assert.equal(g.choose(4), false);
  g.choose(1);
  assert.equal(g.hour, 1);
  assert.equal(g.scanned, false);
  near(g.belief, 0.15 + 0.7 * g.result.post);
});
test("belief planning is independent of future tape, and equals exact terminal one-hour values including sensing", () => {
  for (const seed of [8, 42, 123]) {
    const a = new WindDispatch(seed);
    while (a.hour < WIND_HOURS - 1) {
      a.choose(a.hour % 2);
      a.next();
    }
    const [far, nearby] = a.advice();
    // With no remaining hours, both horizons reduce to an exact one-hour
    // decision tree. A sensor child may incur small grid interpolation error.
    for (let i = 0; i < 4; i++)
      near(far.estimates[i].total, nearby.estimates[i].total);
    near(far.estimates[4].total, nearby.estimates[4].total, 0.04);
    a.tape.forEach((row) => {
      row.regime ^= 1;
      row.generation = [3, 3];
      row.signal ^= 1;
    });
    assert.deepEqual(a.advice()[0], far);
  }
});
test("paired studies use independent policy rollouts on the same seeds and payoff parameters", () => {
  for (const [mode, config, ind] of [
    ["bandit", "relay", "ucb"],
    ["drift", "evening", "plan"],
  ]) {
    const study = batchStudy(mode, config, 100, 6);
    const one = study.rows[0];
    near(one.score, one.scores.reduce((a, b) => a + b) / 6);
    for (let j = 0; j < 6; j++)
      near(one.scores[j], replayPolicy(mode, ind, 100 + j, config).score);
  }
});

test("paired bootstrap retains exact improvement for a constant paired difference", () => {
  assert.deepEqual(pairedInterval([0, 5, 20], [2, 7, 22]), [-2, -2]);
  assert.throws(() => pairedInterval([1], []));
});

test("study artifact retains seed-level outcomes and units in both paired protocols", () => {
  for (const [route, scenario, alternative, metric] of [
    ["bandit", "relay", "direct", "regret"],
    ["drift", "evening", "stable", "shortage"],
  ]) {
    const study = batchStudy(route, scenario, 1000, 4);
    study.alternate = batchStudy(route, alternative, 1000, 4);
    const artifact = pairedStudyData(route, study);
    assert.ok(artifact.metricUnits[metric]);
    assert.equal(artifact.conditions.length, 2);
    for (const set of artifact.conditions) {
      assert.deepEqual(
        set.runs.map((r) => r.seed),
        [1000, 1001, 1002, 1003],
      );
      for (const row of set.runs)
        for (const { id } of set.policies)
          assert.deepEqual(
            row.policies[id],
            replayPolicy(route, id, row.seed, set.scenario),
          );
      const [a, b] = set.policies;
      near(a.meanScore - b.meanScore, set.pairedScore.meanDifference);
    }
  }
});
