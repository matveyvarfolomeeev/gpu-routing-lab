import { groupAdvantages, clippedTerm } from "./language-model.mjs?v=f6eaa61482c8";
import { randomFrom } from "./environments.mjs?v=f6eaa61482c8";
import { END, UNKNOWN } from "./decoder.mjs?v=f6eaa61482c8";

export const maxTokens = 40;
export const defaults = { epochs: 4, rate: 0.00025, epsilon: 0.2, beta: 0.06 };

export function draws(seed) {
  const next = randomFrom(seed);
  // Avoid the close first uniforms produced by neighbouring LCG seeds.
  for (let i = 0; i < 8; i++) next();
  return () => Float64Array.from({ length: maxTokens }, () => next());
}

export function generateGroup(model, prefix, seed, size) {
  if (![4, 6].includes(size)) throw Error("Выберите четыре или шесть ответов.");
  const sample = draws(seed);
  return Array.from({ length: size }, () => model.sample(prefix, sample()));
}

// A separate linear critic reads frozen reference features BEFORE each action.
// Fitting it on this batch only affects future rounds, never its own advantages.
function predict(critic, x) {
  let total = 0;
  for (let i = 0; i < x.length; i++) total += critic[i] * x[i];
  return total / Math.sqrt(x.length) + critic[x.length];
}

function updateCritic(group) {
  const next = group.critic.slice();
  const grad = new Float64Array(next.length);
  const d = next.length - 1;
  for (let e = 0; e < 8; e++) {
    grad.fill(0);
    for (const row of group.rows)
      for (const x of row.features) {
        const error = row.reward - predict(next, x);
        grad[d] += error;
        for (let j = 0; j < d; j++) grad[j] += (error * x[j]) / Math.sqrt(d);
      }
    for (let j = 0; j < next.length; j++)
      next[j] += (0.18 * grad[j]) / group.length;
  }
  return next;
}

export function prepareGroup(
  reference,
  parent,
  critic,
  prefix,
  responses,
  ratings,
) {
  if (
    !Array.isArray(ratings) ||
    ratings.length !== responses.length ||
    !ratings.every((r) => Number.isInteger(r) && r >= 1 && r <= 5)
  )
    throw Error("Оцените все ответы от 1 до 5.");
  const rewards = ratings.map((n) => (n - 3) / 2);
  const relative = groupAdvantages(rewards);
  const d = reference.config.width;
  const rows = responses.map((tokens, i) => {
    const ref = reference.forward(prefix, tokens);
    const old = parent === reference ? ref : parent.forward(prefix, tokens);
    const features = tokens.map((_, t) => {
      const offset = (ref.start + t) * d;
      return ref.tape.hidden.slice(offset, offset + d);
    });
    const forecasts = features.map((x) => predict(critic, x));
    return {
      tokens,
      old: old.logProbs,
      ref: ref.logProbs,
      reward: rewards[i],
      features,
      forecasts,
      relative: relative.values[i],
    };
  });
  return {
    prefix,
    critic,
    relative,
    rows,
    length: rows.reduce((s, r) => s + r.tokens.length, 0),
  };
}

function strongest(scores) {
  let best = END;
  for (let i = UNKNOWN + 1; i < scores.length; i++)
    if (scores[i] > scores[best]) best = i;
  return { id: best, p: Math.exp(scores[best]) };
}

// Exact KL(current || pretrained) at the sampled prefixes. Derivatives are
// with respect to logits, including the softmax coupling to every alternative.
export function tokenObjective(logs, old, ref, id, advantage, cfg, weight) {
  const ratio = Math.exp(logs[id] - old[id]);
  const term = clippedTerm(ratio, advantage, cfg.epsilon);
  const pg = term.clipped ? 0 : term.raw;
  const dLogits = new Float32Array(logs.length);
  let kl = 0;
  for (let k = END; k < logs.length; k++) {
    if (k === UNKNOWN) continue;
    const prob = Math.exp(logs[k]);
    dLogits[k] = prob;
    kl += prob * (logs[k] - ref[k]);
  }
  for (let k = END; k < logs.length; k++) {
    if (k === UNKNOWN) continue;
    const p = dLogits[k];
    const policy = pg * (Number(id === k) - p);
    const penalty = cfg.beta * p * (logs[k] - ref[k] - kl);
    dLogits[k] = weight * (policy - penalty);
  }
  return {
    dLogits,
    trace: {
      p: Math.exp(logs[id]),
      ratio,
      kl: Math.max(0, kl),
      advantage,
      raw: term.raw,
      clipped: term.clipped,
      contribution: term.value,
      objective: weight * (term.value - cfg.beta * kl),
      derivative: dLogits[id],
    },
  };
}

export function policyPass(model, group, method, cfg, gradient = null) {
  let objective = 0,
    kl = 0,
    clipped = 0;
  const rows = group.rows.map((row) => {
    const pass = model.forward(group.prefix, row.tokens);
    const derivatives = [];
    // PPO averages over generated actions. Outcome GRPO assigns the same
    // advantage to a whole completion and weights each completion equally.
    const weight =
      method === "ppo"
        ? 1 / group.length
        : 1 / (group.rows.length * row.tokens.length);
    const parts = row.tokens.map((id, t) => {
      const a = method === "ppo" ? row.reward - row.forecasts[t] : row.relative;
      const { dLogits, trace } = tokenObjective(
        pass.logProbs[t],
        row.old[t],
        row.ref[t],
        id,
        a,
        cfg,
        weight,
      );
      derivatives.push(dLogits);
      if (!gradient) trace.best = strongest(pass.logProbs[t]);
      objective += trace.objective;
      kl += weight * trace.kl;
      if (trace.clipped) clipped++;
      return trace;
    });
    if (gradient) model.backward(pass, derivatives, gradient);
    return parts;
  });
  return { objective, kl, clipped, rows };
}

function adamStep(parameters, grad, m, v, rate, step) {
  const a = 1 / (1 - 0.9 ** step),
    b = 1 / (1 - 0.99 ** step);
  for (let i = 0; i < parameters.length; i++) {
    m[i] = 0.9 * m[i] + 0.1 * grad[i];
    v[i] = 0.99 * v[i] + 0.01 * grad[i] * grad[i];
    parameters[i] += (rate * (a * m[i])) / (Math.sqrt(b * v[i]) + 1e-5);
    if (!Number.isFinite(parameters[i]))
      throw Error("Численная ошибка. Уменьшите шаг и повторите.");
  }
}

function optimize(parent, group, method, cfg, progress) {
  const model = parent.clone();
  const g = model.gradient();
  const m = new Float32Array(g.flat.length),
    v = new Float32Array(g.flat.length);
  const passes = [];
  for (let step = 1; step <= cfg.epochs; step++) {
    g.flat.fill(0);
    passes.push(policyPass(model, group, method, cfg, g));
    adamStep(model.weights, g.flat, m, v, cfg.rate, step);
    progress(method, step);
  }
  const final = policyPass(model, group, method, cfg);
  let distance = 0;
  for (let i = 0; i < model.weights.length; i++)
    distance += (model.weights[i] - parent.weights[i]) ** 2;
  return { model, report: { passes, final, distance: Math.sqrt(distance) } };
}

export function tune(
  reference,
  parent,
  critic,
  batch,
  ratings,
  options = {},
  progress = () => {},
) {
  const cfg = { ...defaults, ...options };
  if (
    ![1, 2, 4, 6].includes(cfg.epochs) ||
    ![0.0001, 0.00025, 0.0005].includes(cfg.rate) ||
    ![0.1, 0.2, 0.3].includes(cfg.epsilon) ||
    ![0, 0.06, 0.2].includes(cfg.beta)
  )
    throw Error("Неверные параметры обучения.");
  const group = prepareGroup(
    reference,
    parent,
    critic,
    batch.prefix,
    batch.responses,
    ratings,
  );
  const ppo = optimize(parent, group, "ppo", cfg, progress);
  const grpo = optimize(parent, group, "grpo", cfg, progress);
  const rows = group.rows.map((row) => ({
    tokens: row.tokens,
    reward: row.reward,
    forecasts: row.forecasts,
    relative: row.relative,
    before: row.tokens.map((id, t) => ({
      p: Math.exp(row.old[t][id]),
      reference: Math.exp(row.ref[t][id]),
      best: strongest(row.old[t]),
    })),
  }));
  return {
    models: { ppo: ppo.model, grpo: grpo.model },
    nextCritic: updateCritic(group),
    report: {
      cfg,
      ratings,
      length: group.length,
      relative: group.relative,
      rows,
      ppo: ppo.report,
      grpo: grpo.report,
    },
  };
}
