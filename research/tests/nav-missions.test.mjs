import test from "node:test";
import assert from "node:assert/strict";
import {
  Expedition,
  collectLog,
  fitOffline,
  gridLayout,
  landDomain,
  seaDomain,
  solve,
  realize,
  tape,
} from "../../nav-model.mjs";

test("Every seeded pass permits an approach to equipment and a safe round-trip", () => {
  for (let seed = 0; seed < 128; seed++) {
    const d = landDomain(seed);
    const seen = new Set([d.initial]),
      pending = [d.initial];
    let success = false;
    while (pending.length) {
      const id = pending.pop();
      for (const a of d.options(id)) {
        const row = d.transitions(id, a, d.days);
        if (row.some((b) => b.event === "slip" || b.event === "lost")) continue;
        for (const b of row) {
          if (b.done) success = true;
          if (!b.done && !seen.has(b.next)) {
            seen.add(b.next);
            pending.push(b.next);
          }
        }
      }
    }
    assert.ok(success, "safe path for seed " + seed);
  }
  assert.notDeepEqual(gridLayout(1), gridLayout(2));
});

test("Gate, equipment, slip and unsecured cargo change transitions", () => {
  const d = landDomain(42),
    { bridge, ford, camp, cache, target } = d.map;
  const pack = (pos, key, box, gust) => ((box * 2 + key) * 45 + pos) * 2 + gust;
  assert.ok(!d.options(pack(bridge - 1, 0, 0, 0)).includes(1));
  assert.ok(d.options(pack(bridge - 1, 1, 0, 0)).includes(1));
  const step = (point, a, key, box) =>
    d.transitions(pack(point, key, box, 1), a, 10);
  assert.ok(step(cache - 1, 1, 0, 0).every((b) => d.decode(b.next).key === 1));
  assert.ok(step(target - 1, 1, 0, 0).every((b) => d.decode(b.next).box === 1));
  assert.ok(step(camp - 1, 1, 1, 1).every((b) => b.done && b.reward === 59));
  for (const key of [0, 1]) {
    const row = step(ford - 1, 1, key, 1),
      fail = row.filter((b) => ["slip", "lost"].includes(b.event));
    assert.ok(
      Math.abs(fail.reduce((s, b) => s + b.p, 0) - 0.68 * (key ? 0.48 : 1)) <
        1e-10,
    );
    assert.ok(
      fail.every(
        (b) =>
          d.decode(b.next).pos === ford - 1 && d.decode(b.next).box === key,
      ),
    );
  }
});

test("Cargo constraints, deadlines, loss of a day and fuel during a storm", () => {
  const d = seaDomain(42),
    c = d.contracts[0],
    loaded = d.transitions(d.initial, 5, 13)[0].next;
  assert.equal(d.decode(loaded).hold, 1);
  assert.ok(!d.options(loaded).includes(5));
  const ontime = d.transitions(loaded, 2, d.days - c.deadline + 1),
    late = d.transitions(loaded, 2, d.days - c.deadline);
  assert.ok(
    ontime
      .filter((b) => b.event === "deliver")
      .every(
        (b) =>
          b.reward === c.fee - 1 &&
          !d.decode(b.next).hold &&
          d.decode(b.next).done === 1,
      ),
  );
  assert.ok(
    late.some(
      (b) => b.event === "late" && b.reward === Math.floor(c.fee * 0.4) - 1,
    ),
  );
  const failed = ontime.find((b) => b.event === "delay");
  assert.ok(failed);
  assert.deepEqual(d.decode(failed.next), {
    port: 0,
    gust: failed.wind,
    fuel: 1,
    hold: 1,
    done: 0,
  });
  assert.equal(d.terminal(failed.next), -5);
  for (let id = 0; id < d.nstates; id++)
    for (const a of d.options(id)) {
      const row = d.transitions(id, a, 13);
      assert.ok(Math.abs(row.reduce((n, b) => n + b.p, 0) - 1) < 1e-12);
      for (const b of row) {
        const next = d.decode(b.next);
        assert.ok(next.fuel >= 0 && next.fuel <= 6 && d.options(b.next).length);
      }
    }
});

test("Exact Bellman values agree with independent two-day exhaustive policy tree", () => {
  for (const d of [landDomain(42), seaDomain(42)]) {
    const plan = solve(d);
    function optimal(id, left) {
      if (!left) return d.terminal(id);
      return Math.max(
        ...d
          .options(id)
          .map((a) =>
            d
              .transitions(id, a, left)
              .reduce(
                (s, b) =>
                  s +
                  b.p * (b.reward + (b.done ? 0 : optimal(b.next, left - 1))),
                0,
              ),
          ),
      );
    }
    for (const id of [
      d.initial,
      ...d
        .transitions(d.initial, d.options(d.initial)[0], 2)
        .map((b) => b.next),
    ])
      assert.ok(Math.abs(plan.v[2][id] - optimal(id, 2)) < 1e-8);
  }
});

test("Delivery-first objective prioritizes success before secondary expected earnings", () => {
  const d = seaDomain(42),
    cash = solve(d),
    contract = solve(d, "contracts");
  // Evaluate each policy under the actual stochastic model, separate from the solver.
  function expectedUnder(plan) {
    let prob = Float64Array.from({ length: d.nstates }, (_, id) =>
      Number(d.decode(id).done === 3),
    );
    let value = Float64Array.from({ length: d.nstates }, (_, id) =>
      d.terminal(id),
    );
    for (let left = 1; left <= d.days; left++) {
      const p = new Float64Array(d.nstates),
        v = new Float64Array(d.nstates);
      for (let id = 0; id < d.nstates; id++) {
        if (!d.options(id).length) continue;
        for (const b of d.transitions(id, plan.act(id, left), left)) {
          p[id] += b.p * prob[b.next];
          v[id] += b.p * (b.reward + value[b.next]);
        }
      }
      prob = p;
      value = v;
    }
    return [prob[d.initial], value[d.initial]];
  }
  const [p0, v0] = expectedUnder(cash),
    [p1, v1] = expectedUnder(contract);
  assert.ok(p1 > p0 + 0.01);
  assert.ok(v0 > v1 + 0.1);
  const first = contract
    .scores(d.initial, 13)
    .find((s) => s.a === contract.act(d.initial, 13));
  assert.ok(Math.abs(p1 - first.chance) < 1e-8);
  assert.ok(Math.abs(v0 - cash.v[13][d.initial]) < 1e-8);
});

test("Advisers cannot use the future tape, reference outcomes and rewinds are paired", () => {
  for (const route of ["grid", "horizon"]) {
    const run = new Expedition(route, 42),
      alt = new Expedition(route, 42);
    alt.random = tape(500, alt.domain.days);
    const a = run.plans[0].act(run.state, run.left);
    const turn = run.choose(a),
      other = alt.choose(a);
    assert.deepEqual(turn.scores, other.scores);
    assert.deepEqual(turn.picks, other.picks);
    assert.deepEqual(turn.b, turn.alternatives[0]);
    run.rewind();
    assert.equal(run.score, 0);
    assert.deepEqual(run.choose(a), turn);
    assert.equal(run.choose(99), null);
    const b1 = run.benchmark(),
      b2 = run.benchmark();
    assert.deepEqual(b1, b2);
    for (const result of b1) {
      assert.equal(result.runs.length, 32);
      assert.equal(
        result.runs.reduce((total, row) => total + row.gain, 0) / 32,
        result.mean,
      );
      assert.deepEqual(
        result.runs.map((r) => r.weatherSeed),
        b1[0].runs.map((r) => r.weatherSeed),
      );
      assert.ok(
        result.runs.every(
          (r) => r.mapSeed === 42 && r.policy === result.method && r.steps > 0,
        ),
      );
    }
    assert.ok(
      b1.every((v) => v.min <= v.mean && v.mean <= v.max && v.wins <= 32),
    );
    while (!run.done) run.choose(run.plans[0].act(run.state, run.left));
    assert.equal(run.score, run.runPolicy(run.plans[0], run.seed).score);
    assert.equal(run.choose(a), null);
  }
});

test("Hazard decision uses common weather random number independent of action risk", () => {
  const d = seaDomain(0, "storm"),
    u = [0.99, 0.1];
  const here = d.decode(realize(d.transitions(d.initial, 7, 13), u).next);
  const there = d.decode(realize(d.transitions(d.initial, 2, 13), u).next);
  assert.equal(there.gust, here.gust);
});

test("Offline fitted Q consumes a finite trajectory corpus only, with observable support", () => {
  const domain = landDomain(42),
    data = collectLog(domain, 42, 30);
  let start = 0,
    ended = 0;
  for (let i = 0; i < data.records.length; i++) {
    const r = data.records[i];
    assert.ok(domain.options(r.id).includes(r.a));
    if (i === 0 || data.records[i - 1].terminal) {
      assert.equal(r.id, domain.initial);
      assert.equal(r.left, domain.days);
      start++;
    } else {
      assert.equal(data.records[i - 1].next, r.id);
      assert.equal(data.records[i - 1].left - 1, r.left);
    }
    if (r.terminal) ended++;
  }
  assert.equal(start, 30);
  assert.equal(ended, 30);
  // A tiny independent dataset with no environment, rewards table or simulator.
  const layout = {
    days: 2,
    nstates: 2,
    na: 3,
    legal: [
      [0, 1, 2],
      [0, 1, 2],
    ],
  };
  const corpus = {
    episodes: 2,
    phaseByDay: ["", "last", "early"],
    records: [
      { id: 0, left: 2, a: 0, next: 0, reward: -1, terminal: false },
      { id: 0, left: 1, a: 1, next: 1, reward: 5, terminal: true },
      { id: 0, left: 2, a: 0, next: 0, reward: -1, terminal: false },
      { id: 0, left: 1, a: 1, next: 0, reward: 3, terminal: true },
    ],
  };
  const p = fitOffline(layout, corpus);
  assert.deepEqual(p.scores(0, 2)[0], {
    a: 0,
    value: 3,
    support: 2,
    pooled: true,
  });
  assert.equal(p.scores(0, 1)[1].value, 4);
  assert.equal(p.scores(0, 2)[2].support, 0);
  assert.equal(p.act(1, 2), 0);
  const domainCopy = {
    ...domain,
    transitions() {
      throw Error("fitter queried hidden transitions");
    },
    terminal() {
      throw Error("fitter queried hidden rewards");
    },
  };
  const learned = fitOffline(
    {
      ...domainCopy,
      legal: Array.from({ length: domain.nstates }, (_, id) =>
        domain.options(id),
      ),
    },
    data,
  );
  assert.equal(learned.steps, data.records.length);
  assert.ok(
    learned.scores(domain.initial, domain.days).some((x) => x.support > 0),
  );
});
