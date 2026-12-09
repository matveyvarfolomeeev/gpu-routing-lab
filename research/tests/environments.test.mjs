import test from "node:test";
import assert from "node:assert/strict";
import {
  Bandit,
  Grid,
  start,
  goal,
  transition,
} from "../../environments.mjs";
test("Одинаковые политики получают одинаковый опыт, оценка равна среднему", () => {
  const a = new Bandit(7),
    b = new Bandit(7);
  for (let i = 0; i < 150; i++) {
    a.step(0.1);
    b.step(0.1);
  }
  assert.deepEqual(a.values, b.values);
  assert.deepEqual(a.counts, b.counts);
  assert.ok(
    Math.abs(a.values.reduce((s, v, i) => s + v * a.counts[i], 0) - a.total) <
      1e-8,
  );
});
test("Обрыв возвращает на старт, выход завершает эпизод", () => {
  assert.deepEqual(transition(start, 1), {
    cell: 25,
    next: start,
    reward: -100,
    done: false,
  });
  assert.equal(transition(goal - 8, 2).done, true);
});
test("Обновления используют разные продолжения и игнорируют продолжение в терминале", () => {
  for (const method of ["Q-learning", "SARSA"]) {
    const g = new Grid(method, 42);
    g.state = 0;
    g.pending = { action: 1, explore: false };
    g.q[1] = [1, 2, 3, 4];
    g.step(1, 0.9);
    const d = g.last;
    assert.equal(d.future, method === "SARSA" ? g.q[1][d.nextAction] : 4);
    assert.equal(g.q[0][1], 0.2 * (-1 + 0.9 * d.future));
    g.state = goal - 8;
    g.pending = { action: 2 };
    g.q[goal] = [10, 20, 30, 40];
    g.step(0.1, 1);
    assert.equal(g.last.target, -1);
    assert.equal(g.state, start);
    assert.equal(g.pending, null);
  }
});
test("UCB1 visits each arm first, then maximizes an estimate plus its uncertainty bonus", () => {
  const a = new Bandit(42, "ucb");
  for (let i = 0; i < 3; i++) {
    a.step(0);
    assert.equal(a.last.action, i);
    assert.equal(a.last.firstVisit, true);
  }
  for (let i = 0; i < 50; i++) {
    const q = [...a.values],
      n = [...a.counts],
      t = a.steps;
    a.step(0);
    const scores = q.map((v, j) => v + Math.sqrt((2 * Math.log(t)) / n[j]));
    assert.equal(scores[a.last.action], Math.max(...scores));
    assert.deepEqual(a.last.scores, scores);
  }
});
test("REINFORCE updates each softmax preference using the pre-action mean reward", () => {
  const agent = new Bandit(42, "reinforce"),
    replicate = new Bandit(42, "reinforce");
  let sawPositive = false,
    sawNegative = false;
  for (let i = 0; i < 100; i++) {
    const previous = agent.probabilities(),
      preferences = [...agent.preferences];
    const baseline = i ? agent.total / i : 0;
    agent.step(0.1);
    replicate.step(0.1);
    const d = agent.last,
      advantage = d.reward - baseline;
    assert.equal(d.action, replicate.last.action);
    assert.deepEqual(d.probabilities, previous);
    assert.equal(d.baseline, baseline);
    for (let j = 0; j < 3; j++)
      assert.equal(
        agent.preferences[j],
        preferences[j] +
          0.15 * advantage * (Number(j === d.action) - previous[j]),
      );
    const next = agent.probabilities();
    assert.ok(Math.abs(next.reduce((a, b) => a + b) - 1) < 1e-12);
    if (advantage > 0) {
      assert.ok(next[d.action] > previous[d.action]);
      sawPositive = true;
    }
    if (advantage < 0) {
      assert.ok(next[d.action] < previous[d.action]);
      sawNegative = true;
    }
  }
  assert.ok(sawPositive && sawNegative);
});
import { GridGame, BanditGame } from "../../environments.mjs";

test("Grid advisers see the player's cell and the displayed numbers reconstruct the actual policy", () => {
  const game = new GridGame();
  const weights = JSON.stringify(game.agents.map((a) => a.q));
  game.choose(-1);
  assert.equal(game.result, null);
  game.choose(1);
  const first = game.result;
  assert.equal(game.steps, 1);
  assert.equal(first.replies[0].action, 1);
  assert.equal(first.replies[0].nextFallRisk, 0.025);
  assert.equal(first.replies[1].action, 0);
  assert.equal(first.replies[1].nextFallRisk, 0);
  game.choose(2);
  assert.equal(first, game.result);
  assert.equal(game.steps, 1);
  game.next();
  assert.equal(game.state, first.player.next);
  assert.equal(game.result, null);
  game.choose(2); // B2 -> cliff at B1 -> start.
  assert.equal(game.result.player.reward, -100);
  assert.equal(game.result.player.next, start);
  for (let i = 0; i < 2; i++) {
    const r = game.result.replies[i];
    assert.deepEqual(r.values, game.agents[i].q[game.state]);
    if (!r.explore) assert.equal(r.values[r.action], Math.max(...r.values));
  }
  assert.equal(JSON.stringify(game.agents.map((a) => a.q)), weights);
  game.next();
  assert.equal(game.state, start);
  assert.equal(game.score, -101);
});

test("Six common-history bandit decisions are paired before payoff and cannot be scored twice", () => {
  const a = new BanditGame(),
    b = new BanditGame();
  for (let i = 0; i < a.rounds; i++) {
    assert.equal(a.result, null);
    assert.deepEqual(a.history, b.history);
    for (const agent of a.agents)
      for (let k = 0; k < 3; k++) {
        const h = a.history.filter((v) => v.action === k);
        assert.equal(h.length, agent.counts[k]);
        assert.ok(
          Math.abs(
            agent.values[k] -
              h.reduce((z, v) => z + v.reward, 0) / (h.length || 1),
          ) < 1e-10,
        );
      }
    a.choose(1);
    b.choose(0);
    assert.deepEqual(a.result.replies, b.result.replies);
    assert.deepEqual(a.result.rewards, b.result.rewards);
    const old = a.score,
      snapshot = a.result;
    a.choose(2);
    assert.equal(a.result, snapshot);
    assert.equal(a.score, old);
    if (i === 1) assert.equal(a.result.replies[0].explore, true);
    a.next();
    b.next();
  }
  assert.equal(a.result.done, true);
  assert.equal(a.index, 5);
});
