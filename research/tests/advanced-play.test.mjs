import test from "node:test";
import assert from "node:assert/strict";
import {
  Expedition,
  collectLog,
  fastestRoute,
  landDomain,
  seaDomain,
} from "../../nav-model.mjs";
import {
  RadioMission,
  WindDispatch,
  dispatch,
  windPreview,
  contract,
} from "../../uncertainty-model.mjs";
import {
  challengeLink,
  readLocation,
  linkTo,
} from "../../experiment-record.mjs";
import {
  paths,
  trialFor,
  passedTrial,
} from "../../mission-paths.mjs";
import {
  replayOpponent,
  missionMetrics,
} from "../../challenge.mjs";
import {
  WindGame,
  LighthouseGame,
  voyageStep,
} from "../../worlds-model.mjs";
import {
  LongBandit,
  rounds,
  advise,
} from "../../long-bandit.mjs";
import {
  GridGame,
  fallRisk,
  start,
  cols,
} from "../../environments.mjs";
import {
  lunchFork,
  lunches,
  newMenu,
} from "../../lunch-model.mjs";

test("new menus preserve calendar days and only change the forked decision and suffix", () => {
  const menu = newMenu(37);
  assert.deepEqual(menu, newMenu(37));
  assert.notDeepEqual(menu, newMenu(39));
  const actions = ["garden", "home", "garden", "home"];
  const path = lunches(menu, actions);
  const variants = lunchFork(menu, path, 2);
  assert.equal(
    variants[0].total,
    lunches(menu, ["garden", "home", "home"]).at(-1).total,
  );
  assert.equal(variants[1].points, menu.garden[2]);
});

test("persistent bandits spend boosts, run their own histories and allow exact rewinds", () => {
  for (const seed of [0, 42, 314, 9001]) {
    const g = new LongBandit(seed);
    assert.ok(g.schedule.at >= 7 && g.schedule.at <= 13);
    for (let i = 0; i < rounds; i++) {
      assert.ok(g.play(i % 3, i < 2));
      if (i === 2) assert.equal(g.play(0, true), false);
      if (i < rounds - 1) assert.equal(g.report(), null);
    }
    const before = g.report();
    assert.ok(!g.play(1));
    assert.equal(before.remaining, 0);
    g.rewind(1);
    assert.equal(g.remaining, 1);
    for (let i = 1; i < rounds; i++) g.play(i % 3, i === 1);
    assert.deepEqual(g.report(), before);
    for (const method of ["recent", "all"]) {
      const other = g.baseline(method);
      assert.equal(other.remaining, 0);
      assert.deepEqual(g.schedule, other.schedule);
      other.history.forEach((v, i) => {
        const h = other.history.slice(0, i);
        assert.equal(
          advise(h, 2 - h.filter((x) => x.boost).length, method).arm,
          v.arm,
        );
        assert.equal(v.hit, g.schedule.tape[i].outcomes[v.arm]);
      });
    }
  }
});

test("the cliff shows exact fall probabilities and reproduces gusts on retry", () => {
  assert.equal(fallRisk(start - cols + 1, 1, true), 0.025);
  assert.equal(fallRisk(start - cols + 1, 2, true), 0.925);
  assert.equal(fallRisk(start - cols + 1, 1, false), 0);
  assert.equal(fallRisk(start - cols + 1, 2, false), 1);
  const game = new GridGame(42, true);
  game.choose(1);
  const actual = game.result.actual;
  game.reset();
  game.choose(1);
  assert.equal(actual, game.result.actual);
});

test("both weather shifts are hidden and independent runs get the same tape", () => {
  const a = new WindGame(42, true);
  assert.ok(a.returnHour > a.changeHour && a.returnHour <= 12);
  for (let i = 0; i < 12; i++) {
    a.choose(i % 2);
    a.next();
  }
  for (const recent of [true, false]) {
    const b = new WindGame(42, true);
    while (!b.done) {
      const values = recent ? b.recent : b.mean;
      b.choose(values.indexOf(Math.max(...values)));
      b.next();
    }
    assert.equal(b.energy, a.independentEnergy(recent));
  }
});

test("the eight-day debrief equals an exhaustive check over all 256 routes", () => {
  for (const calendar of [false, true]) {
    const g = new LighthouseGame(42, calendar);
    if (calendar)
      assert.equal(
        g.cargo.offers.filter((row) => row.some((p) => p >= 6)).length,
        3,
      );
    const scores = [];
    for (let strategy = 0; strategy < 256; strategy++) {
      let station = 0,
        score = 0;
      for (let i = 0; i < 8; i++) {
        const step = voyageStep(g.cargo, 8 - i, station, (strategy >> i) & 1);
        station = step.station;
        score += step.reward;
      }
      scores.push(score);
    }
    for (let i = 0; i < 8; i++) {
      g.choose(0);
      g.next();
    }
    const r = g.debrief();
    assert.equal(r.best, Math.max(...scores));
    assert.equal(
      r.gaps.reduce((a, b) => a + b, 0),
      r.best - g.score,
    );
    g.rewind(r.index);
    assert.equal(g.days, 8 - r.index);
    assert.equal(g.log.length, r.index);
    assert.equal(g.result, null);
  }
});

test("blackout delays acknowledgements only, express bypasses the window", () => {
  const before = new RadioMission(42, "relay"),
    game = new RadioMission(42, "blackout");
  for (let i = 0; i < 16; i++) {
    assert.deepEqual(game.context(), before.context());
    assert.equal(game.outcome(i, 0), before.outcome(i, 0));
    const fast = i === 6;
    game.choose(fast ? 3 : 0);
    before.choose(fast ? 3 : 0);
    if (i >= 4 && i < 11)
      assert.equal(game.result.arrived.length, Number(fast));
    if (i === 11) assert.ok(game.result.arrived.length > 3);
    game.next();
    before.next();
  }
  assert.equal(game.score, before.score);
  assert.equal(game.acks.length, 28);
});

test("wind forecasts expose both realizations without reading secret weather", () => {
  const g = new WindDispatch(261, "peaks");
  const original = windPreview(g);
  g.tape = [];
  assert.deepEqual(windPreview(g), original);
  for (const hour of [2, 3, 6, 7]) {
    const state = { hour, soc: 0, last: null, scenario: "peaks" };
    assert.equal(contract(hour, state.scenario).demand, 3);
    assert.equal(dispatch(state, 0, 0).profit, -27);
    assert.equal(dispatch(state, 1, 3).profit, 9);
  }
});

test("calendar hazards and payment phases are not pooled together", () => {
  const d = landDomain(741, "flood");
  const land = collectLog(d, 741, 8);
  assert.notEqual(land.phaseByDay[19], land.phaseByDay[18]);
  const crossing = (d.map.ford - 1) * 2;
  const slip = (left) =>
    d
      .transitions(crossing, 1, left)
      .filter((b) => b.event === "slip")
      .reduce((s, b) => s + b.p, 0);
  assert.ok(Math.abs(slip(18) - 0.72) < 1e-8);
  assert.ok(Math.abs(slip(19) - 0.21) < 1e-8);
  assert.ok(d.options(d.initial).includes(4));
  assert.ok(
    d
      .transitions(d.initial, 4, d.days)
      .every((b) => b.event === "rest" && d.decode(b.next).pos === d.map.camp),
  );
  const sea = seaDomain(137, "convoy");
  const sailing = collectLog(sea, 137, 8);
  assert.notEqual(sailing.phaseByDay[9], sailing.phaseByDay[10]);
  assert.ok(
    sea.transitions(sea.initial, 2, 10).some((b) => b.event === "delay"),
  );
  assert.ok(
    sea.transitions(sea.initial, 2, 9).every((b) => b.event !== "delay"),
  );
});

test("all four advanced simulators have a replayable winning strategy and viable paths", async () => {
  for (const route of ["grid", "horizon", "bandit", "drift"]) {
    const trial = paths[route];
    const { seed, scenario } = trial;
    let game,
      actions = [];
    if (route === "grid" || route === "horizon") {
      game = new Expedition(route, seed, scenario);
      const path = fastestRoute(game.domain, game.state);
      assert.ok(path.length <= game.left);
      while (!game.done) {
        const a = game.plans[0].act(game.state, game.left);
        assert.ok(game.choose(a));
        actions.push(a);
      }
    } else {
      game =
        route === "bandit"
          ? new RadioMission(seed, scenario)
          : new WindDispatch(seed, scenario);
      while (!game.done) {
        const a = game.advice()[route === "bandit" ? 1 : 0].action;
        assert.ok(game.choose(a));
        actions.push(a);
        game.next();
      }
    }
    const run = {
      route,
      seed,
      scenario,
      actions,
      metrics: missionMetrics(route, game),
    };
    assert.ok(passedTrial(run), route);
    assert.equal(trialFor(route, { ...run, seed: seed + 1 }), null);
    const link = readLocation(linkTo(route, run));
    assert.deepEqual(link.options.actions, actions);
    const invitation = readLocation(challengeLink(route, run)).options;
    const replay = await replayOpponent(route, {
      ...invitation,
      actions: invitation.against,
    });
    assert.deepEqual(replay.metrics, run.metrics);
  }
});
