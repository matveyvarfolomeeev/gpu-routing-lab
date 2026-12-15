import test from "node:test";
import assert from "node:assert/strict";
import {
  clippedTerm,
  distribution,
  divergence,
  fitJudge,
  groupAdvantages,
  policyObjective,
  reference,
  train,
} from "../../language-model.mjs";

const votes = [0, 0, 1];
function near(actual, expected, tolerance = 1e-8) {
  assert.ok(
    Math.abs(actual - expected) < tolerance,
    `${actual} vs ${expected}`,
  );
}

test("SFT frequencies, normalization and reference KL", () => {
  const prior = distribution(reference);
  [0.2, 0.2, 0.45, 0.15].forEach((p, i) => near(prior[i], p));
  near(divergence(reference).value, 0);
  assert.ok(divergence([1, 0, 0]).value > 0);
  for (const v of divergence(reference).gradient) near(v, 0);
});

test("reversing every comparison reverses the fitted reward, not the policy", () => {
  const initial = distribution(reference);
  const good = fitJudge(votes);
  const flipped = fitJudge([2, 1, 2]);
  assert.ok(good.rewards[0] > good.rewards[1]);
  assert.ok(good.rewards[1] > good.rewards[2]);
  for (const [i, v] of flipped.weights.entries()) near(v, -good.weights[i]);
  assert.deepEqual(initial, distribution(reference));
  assert.throws(() => fitJudge([3]));
});

test("clipping stops only the favorable direction for each sign", () => {
  near(clippedTerm(1.7, 0.6, 0.2).value, 0.72);
  near(clippedTerm(0.5, 0.6, 0.2).value, 0.3);
  near(clippedTerm(0.5, -0.5, 0.2).value, -0.4);
  near(clippedTerm(1.7, -0.5, 0.2).value, -0.85);
  assert.equal(clippedTerm(1.7, -0.5, 0.2).clipped, false);
});

test("relative advantages depend on peers, have unit population variance and handle ties", () => {
  near(groupAdvantages([1, 0, 0, 0]).values[0], Math.sqrt(3));
  near(groupAdvantages([1, 2, 2, 2]).values[0], -Math.sqrt(3));
  const result = groupAdvantages([0, 1, 2, 1]);
  near(
    result.values.reduce((a, v) => a + v, 0),
    0,
  );
  near(result.values.reduce((a, v) => a + v * v, 0) / 4, 1);
  assert.deepEqual(groupAdvantages([1, 1, 1, 1]).values, [0, 0, 0, 0]);
});

test("all three actor derivatives match finite differences with active clipping and exact KL", () => {
  const old = reference;
  const point = [1.2, -0.2, 0.3];
  const batch = [
    { id: 0, advantages: [1, 0.3] },
    { id: 2, advantages: [-1, -0.8] },
    { id: 1, advantages: [-0.5, 0.5] },
    { id: 3, advantages: [0.8, 0.2] },
  ];
  const score = (logits) => policyObjective(logits, old, batch, 0.2, 0.5);
  const exact = score(point);
  assert.ok(exact.tokens.some((t) => t.clipped && t.slope === 0));
  for (const [i, derivative] of exact.gradient.entries()) {
    const shifted = (d) =>
      score(point.map((x, j) => x + (i === j ? d : 0))).value;
    near(derivative, (shifted(1e-5) - shifted(-1e-5)) / 2e-5);
  }
});

test("same first batch, fixed old policy, independent critic and reproducible gradients", () => {
  const a = train("ppo", votes, 3);
  const b = train("grpo", votes, 3);
  assert.deepEqual(
    a.groups[0].batch.map((r) => r.id),
    b.groups[0].batch.map((r) => r.id),
  );
  assert.deepEqual(a.groups[0].critic, [0, 0, 0]);
  near(a.groups[1].critic[0], b.groups[0].group.center / 2);
  assert.equal(b.groups[0].critic, undefined);
  assert.ok(
    b.groups[0].batch.every((r) => r.advantages[0] === r.advantages[1]),
  );
  for (const group of [...a.groups, ...b.groups]) {
    const first = group.epochs[0].tokens;
    assert.ok(first.every((t) => t.ratio === 1 && !t.clipped));
    assert.ok(
      group.epochs[3].tokens.every((t, i) => t.before === first[i].before),
    );
  }
  assert.deepEqual(a, train("ppo", votes, 3));
  assert.deepEqual(a.groups[0], train("ppo", votes, 1).groups[0]);
});

test("reproducible counterexample and verifiable reward affect the same two policies", () => {
  for (const method of ["ppo", "grpo"]) {
    const history = train(method, votes, 10, { source: "length" }).history;
    assert.ok(history.at(-1).reward > history[0].reward);
    assert.ok(history.at(-1).correct < history[0].correct);
    const checked = train(method, votes, 10, { source: "check" }).history;
    assert.ok(checked.at(-1).correct > checked[0].correct);
    assert.deepEqual(train(method, [], 2, { beta: 0 }).logits, reference);
    assert.throws(() => train(method, votes, 1, { size: 0 }));
    for (const p of checked) {
      near(
        p.probabilities.reduce((a, b) => a + b, 0),
        1,
      );
      near(p.reward, p.correct);
    }
  }
});
