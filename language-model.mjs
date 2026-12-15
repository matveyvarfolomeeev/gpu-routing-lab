import { randomFrom } from "./environments.mjs?v=f6eaa61482c8";

// A two-decision autoregressive policy. A leaf fixes the remaining text.
// States: 0 = question, 1 = prefix "30", 2 = prefix "15".
export const answers = [
  { number: "30", reason: "200 × 0,15 = 30.", features: [1, 1] },
  { number: "30", reason: "", features: [1, 0] },
  { number: "15", reason: "15% от любого числа — это 15.", features: [0, 1] },
  { number: "15", reason: "", features: [0, 0] },
];

export const pairs = [
  [2, 0],
  [1, 0],
  [1, 2],
];
export const demonstrations = [4, 4, 9, 3];
const [a, b, c, d] = demonstrations;
export const reference = [
  Math.log((a + b) / (c + d)),
  Math.log(a / b),
  Math.log(c / d),
];
export const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const mean = (values) => values.reduce((x, y) => x + y, 0) / values.length;
const sumProduct = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);

export function fitJudge(votes) {
  if (
    !Array.isArray(votes) ||
    votes.length > pairs.length ||
    !votes.every((v, i) => pairs[i].includes(v))
  )
    throw Error("Проверьте выбранные ответы.");
  const differences = votes.map((winner, i) => {
    const loser = pairs[i].find((id) => id !== winner);
    return answers[winner].features.map(
      (v, j) => v - answers[loser].features[j],
    );
  });
  // Bradley–Terry log-likelihood with L2 penalty. No policy parameter is touched.
  const weights = [0, 0];
  for (let step = 0; step < 100 && votes.length; step++) {
    const gradient = weights.map((w) => -0.1 * w);
    for (const diff of differences) {
      const error = 1 - sigmoid(sumProduct(weights, diff));
      for (let j = 0; j < weights.length; j++)
        gradient[j] += (error * diff[j]) / votes.length;
    }
    weights.forEach((_, j) => (weights[j] += gradient[j] * 0.6));
  }
  const rewards = answers.map(({ features }) => sumProduct(weights, features));
  return { weights, rewards };
}

export function distribution(logits) {
  const [correct, explainRight, explainWrong] = logits.map(sigmoid);
  return [
    correct * explainRight,
    correct * (1 - explainRight),
    (1 - correct) * explainWrong,
    (1 - correct) * (1 - explainWrong),
  ];
}

export function groupAdvantages(rewards) {
  const center = mean(rewards);
  const spread = Math.sqrt(mean(rewards.map((r) => (r - center) ** 2)));
  const values = rewards.map((r) =>
    spread < 1e-10 ? 0 : (r - center) / spread,
  );
  return { center, spread, values };
}

export function clippedTerm(ratio, advantage, epsilon) {
  const raw = ratio * advantage;
  const bound = Math.min(1 + epsilon, Math.max(1 - epsilon, ratio)) * advantage;
  return { raw, value: Math.min(raw, bound), clipped: raw > bound };
}

function path(id) {
  const [right, explain] = answers[id].features;
  return [
    [0, right],
    [right ? 1 : 2, explain],
  ];
}

function probability(logits, state, action) {
  return sigmoid(action ? logits[state] : -logits[state]);
}

// Exact forward KL on all four leaves. Sum p * d(log p) = 0.
export function divergence(logits) {
  const ref = distribution(reference);
  const gradient = [0, 0, 0];
  let value = 0;
  distribution(logits).forEach((p, id) => {
    const term = p * Math.log(p / ref[id]);
    value += term;
    for (const [state, action] of path(id))
      gradient[state] += term * (action - sigmoid(logits[state]));
  });
  return { value, gradient };
}

function sample(logits, random) {
  const right = random() < sigmoid(logits[0]);
  const explain = random() < sigmoid(logits[right ? 1 : 2]);
  return (right ? 0 : 2) + (explain ? 0 : 1);
}

function fitCritic(critic, batch) {
  return critic.map((v, state) => {
    const visits = batch.filter((row) =>
      path(row.id).some(([s]) => s === state),
    );
    return visits.length
      ? 0.5 * (v + mean(visits.map((row) => row.reward)))
      : v;
  });
}

// Old probabilities, rewards and advantages stay fixed during all epochs.
export function policyObjective(logits, old, batch, epsilon, beta) {
  const kl = divergence(logits);
  const gradient = kl.gradient.map((v) => -beta * v);
  const tokens = [];
  let value = -beta * kl.value;
  for (const { id, advantages } of batch) {
    path(id).forEach(([state, action], index) => {
      const before = probability(old, state, action);
      const now = probability(logits, state, action);
      const ratio = now / before;
      const advantage = advantages[index];
      const term = clippedTerm(ratio, advantage, epsilon);
      const scale = 1 / (2 * batch.length);
      const slope = term.clipped
        ? 0
        : term.raw * (action - sigmoid(logits[state]));
      gradient[state] += scale * slope;
      value += scale * term.value;
      tokens.push({
        id,
        state,
        action,
        before,
        now,
        ratio,
        advantage,
        ...term,
        slope,
      });
    });
  }
  return { value, gradient, tokens, kl: kl.value };
}

function measure(logits, rewards) {
  const probabilities = distribution(logits);
  return {
    probabilities,
    correct: probabilities[0] + probabilities[1],
    explained: probabilities[0] + probabilities[2],
    reward: sumProduct(probabilities, rewards),
    kl: divergence(logits).value,
  };
}

export const defaults = {
  source: "human",
  size: 8,
  epsilon: 0.2,
  beta: 0.1,
  seed: 42,
  epochs: 4,
  rate: 0.9,
};

export function train(method, votes, rounds, settings = {}) {
  const cfg = { ...defaults, ...settings };
  if (
    !["ppo", "grpo"].includes(method) ||
    !["human", "check", "length"].includes(cfg.source) ||
    !Number.isInteger(rounds) ||
    rounds < 0 ||
    rounds > 60 ||
    ![4, 8, 16].includes(cfg.size) ||
    !Number.isInteger(cfg.seed) ||
    cfg.seed < 0 ||
    cfg.seed > 2147483647 ||
    ![0.1, 0.2, 0.4].includes(cfg.epsilon) ||
    ![0, 0.1, 0.5, 1].includes(cfg.beta) ||
    cfg.epochs !== defaults.epochs ||
    cfg.rate !== defaults.rate
  )
    throw Error("Проверьте настройки обучения.");
  const judge = fitJudge(votes);
  const rewards =
    cfg.source === "human"
      ? judge.rewards
      : answers.map(({ features }) => features[cfg.source === "check" ? 0 : 1]);
  const random = randomFrom(cfg.seed);
  let logits = [...reference];
  let critic = [0, 0, 0];
  const history = [measure(logits, rewards)];
  const groups = [];
  for (let i = 0; i < rounds; i++) {
    const old = logits;
    const ids = Array.from({ length: cfg.size }, () => sample(old, random));
    const group = groupAdvantages(ids.map((id) => rewards[id]));
    const batch = ids.map((id, j) => ({
      id,
      reward: rewards[id],
      advantages: path(id).map(([state]) =>
        method === "ppo" ? rewards[id] - critic[state] : group.values[j],
      ),
    }));
    const epochs = [];
    for (let epoch = 0; epoch < cfg.epochs; epoch++) {
      const result = policyObjective(logits, old, batch, cfg.epsilon, cfg.beta);
      epochs.push(result);
      logits = logits.map((x, j) => x + cfg.rate * result.gradient[j]);
    }
    groups.push({
      old,
      batch,
      epochs,
      ...(method === "ppo" ? { critic } : { group }),
    });
    if (method === "ppo") critic = fitCritic(critic, batch);
    history.push(measure(logits, rewards));
  }
  return { method, settings: cfg, votes, rewards, history, groups, logits };
}

// Separate random streams change which answers are sampled, not the question.
export function replicate(votes, rounds, settings) {
  const rows = [];
  for (let i = 0; i < 32; i++) {
    const seed = 1009 + 104729 * i;
    const row = { seed };
    for (const method of ["ppo", "grpo"]) {
      const { history } = train(method, votes, rounds, { ...settings, seed });
      const first = history[0];
      const last = history.at(-1);
      row[method] = {
        correct: last.correct,
        reward: last.reward,
        drift:
          last.reward > first.reward + 1e-10 &&
          last.correct < first.correct - 1e-10,
      };
    }
    rows.push(row);
  }
  function summarize(method) {
    const accuracy = rows.map((r) => r[method].correct);
    return {
      min: Math.min(...accuracy),
      max: Math.max(...accuracy),
      mean: mean(accuracy),
      drift: rows.filter((r) => r[method].drift).length,
    };
  }
  return { rows, ppo: summarize("ppo"), grpo: summarize("grpo") };
}
