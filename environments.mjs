export function randomFrom(seed) {
  let n = seed >>> 0;
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return n / 4294967296;
  };
}

function pick(values, epsilon, rng) {
  const best = Math.max(...values);
  const explore = rng() < epsilon;
  const choices = values
    .map((v, i) => (explore || v === best ? i : -1))
    .filter((i) => i >= 0);
  return { action: choices[Math.floor(rng() * choices.length)], explore };
}

// Reward streams are paired by arm and pull number across policies.
export const winRates = [0.35, 0.55, 0.75];

export class Bandit {
  constructor(seed = 42, method = "epsilon", rates = winRates) {
    this.rates = rates.slice();
    this.method = method;
    this.rng = randomFrom(seed);
    this.streams = [19, 53, 97].map((k) => randomFrom(seed + k));
    this.resetEstimates();
  }
  resetEstimates() {
    this.values = [0, 0, 0];
    this.counts = [0, 0, 0];
    this.total = this.steps = 0;
    this.last = null;
    this.preferences = [0, 0, 0];
  }
  probabilities() {
    const max = Math.max(...this.preferences);
    const weights = this.preferences.map((v) => Math.exp(v - max));
    const sum = weights.reduce((a, b) => a + b, 0);
    return weights.map((v) => v / sum);
  }
  choose(epsilon) {
    if (this.method === "reinforce") {
      const probabilities = this.probabilities();
      let draw = this.rng();
      let action = 0;
      while (
        action < probabilities.length - 1 &&
        draw >= probabilities[action]
      ) {
        draw -= probabilities[action++];
      }
      return { action, probabilities };
    }
    if (this.method === "greedy") return pick(this.values, 0, this.rng);
    if (this.method !== "ucb") return pick(this.values, epsilon, this.rng);
    const unseen = this.counts.indexOf(0);
    if (unseen >= 0) return { action: unseen, firstVisit: true };
    const bonuses = this.counts.map((n) =>
      Math.sqrt((2 * Math.log(this.steps)) / n),
    );
    const scores = this.values.map((q, i) => q + bonuses[i]);
    return { ...pick(scores, 0, this.rng), bonuses, scores };
  }
  step(epsilon) {
    const choice = this.choose(epsilon);
    const { action } = choice;
    const reward = Number(this.streams[action]() < this.rates[action]);
    this.observe(choice, reward);
  }
  observe(choice, reward) {
    const { action } = choice;
    const before = this.values[action];
    this.values[action] += (reward - before) / ++this.counts[action];
    if (choice.probabilities) {
      // The baseline uses only rewards observed before this draw.
      choice.baseline = this.steps ? this.total / this.steps : 0;
      choice.advantage = reward - choice.baseline;
      for (let i = 0; i < this.preferences.length; i++) {
        const logGradient = Number(i === action) - choice.probabilities[i];
        this.preferences[i] += 0.15 * choice.advantage * logGradient;
      }
    }
    this.total += reward;
    this.steps++;
    this.last = { ...choice, before, reward };
  }
}

export const moves = ["↑", "→", "↓", "←"];
export const cols = 8,
  rows = 4,
  start = 24,
  goal = 31;
export function transition(s, a) {
  let x = s % cols,
    y = Math.floor(s / cols);
  x = Math.max(0, Math.min(cols - 1, x + [0, 1, 0, -1][a]));
  y = Math.max(0, Math.min(rows - 1, y + [-1, 0, 1, 0][a]));
  const cell = y * cols + x,
    fell = cell > start && cell < goal;
  return {
    cell,
    next: fell ? start : cell,
    reward: fell ? -100 : -1,
    done: cell === goal,
  };
}

export class Grid {
  constructor(method, seed = 42) {
    this.method = method;
    this.rng = randomFrom(seed);
    this.q = Array.from({ length: rows * cols }, () => [0, 0, 0, 0]);
    this.state = start;
    this.pending = null;
    this.steps = this.episodes = this.falls = this.total = 0;
    this.last = null;
  }
  chooseAt(state, epsilon) {
    return pick(this.q[state], epsilon, this.rng);
  }
  step(epsilon, gamma) {
    const state = this.state;
    const { action, explore } = this.pending ?? this.chooseAt(state, epsilon);
    const t = transition(state, action);
    const nextChoice = t.done ? null : this.chooseAt(t.next, epsilon);
    const future = t.done
      ? 0
      : this.method === "SARSA"
        ? this.q[t.next][nextChoice.action]
        : Math.max(...this.q[t.next]);
    const nextValues = this.q[t.next].slice();
    const old = this.q[state][action],
      target = t.reward + gamma * future;
    this.q[state][action] += 0.2 * (target - old);
    this.last = {
      state,
      action,
      explore,
      ...t,
      future,
      nextValues,
      old,
      target,
      updated: this.q[state][action],
      nextAction: nextChoice?.action,
    };
    this.state = t.done ? start : t.next;
    this.pending = nextChoice;
    this.steps++;
    this.total += t.reward;
    this.falls += Number(t.reward === -100);
    this.episodes += Number(t.done);
  }
  greedyPath() {
    let s = start;
    const path = [];
    while (s !== goal && !path.includes(s)) {
      path.push(s);
      // A tied policy has no unique greedy route. Use action order for this preview.
      const values = this.q[s],
        t = transition(s, values.indexOf(Math.max(...values)));
      if (t.reward === -100) return { path, status: "обрыв" };
      s = t.next;
    }
    return { path, status: s === goal ? "выход" : "цикл" };
  }
}
export function fallRisk(state, intended, slips) {
  const noise = slips ? 0.1 : 0;
  return moves.reduce(
    (risk, _, i) =>
      risk +
      (transition(state, i).reward === -100
        ? noise / 4 + (i === intended ? 1 - noise : 0)
        : 0),
    0,
  );
}
export class GridGame {
  constructor(seed = 42, slips = false) {
    this.seed = seed;
    this.slips = slips;
    this.agents = ["Q-learning", "SARSA"].map(
      (method) => new Grid(method, seed),
    );
    for (let i = 0; i < 10000; i++) this.agents.forEach((a) => a.step(0.1, 1));
    this.reset();
  }
  reset() {
    this.motor = randomFrom(this.seed ^ 0x64efba29);
    this.state = start - cols;
    this.steps = this.score = this.falls = 0;
    this.visits = [this.state];
    this.result = null;
  }
  choose(action) {
    if (
      this.result ||
      !Number.isInteger(action) ||
      action < 0 ||
      action >= moves.length
    )
      return;
    const actual =
      this.slips && this.motor() < 0.1 ? Math.floor(this.motor() * 4) : action;
    const player = transition(this.state, actual);
    const replies = this.agents.map((agent) => {
      const values = agent.q[this.state].slice();
      const chosen = agent.chooseAt(this.state, 0.1);
      const outcome = transition(this.state, chosen.action);
      const nextValues = agent.q[outcome.next];
      const best = Math.max(...nextValues);
      const ties = nextValues.filter((v) => v === best).length;
      const nextFallRisk = outcome.done
        ? 0
        : nextValues.reduce((p, v, a) => {
            if (transition(outcome.next, a).reward !== -100) return p;
            return p + 0.1 / moves.length + (v === best ? 0.9 / ties : 0);
          }, 0);
      return {
        method: agent.method,
        values,
        ...chosen,
        ...outcome,
        nextFallRisk,
      };
    });
    this.score += player.reward;
    this.falls += Number(player.reward === -100);
    this.steps++;
    this.result = { action, actual, player, replies };
  }
  next() {
    if (!this.result || this.result.player.done) return;
    this.state = this.result.player.next;
    this.visits.push(this.state);
    this.result = null;
  }
}

// Each case gives all advisers the same public history. That history is sampled
// on-policy by REINFORCE; value-based advisers can estimate Q from the same pulls.
const banditCases = [
  [150, 20, [0.35, 0.55, 0.75]],
  [2050, 8, [0.75, 0.55, 0.35]],
  [83, 12, [0.55, 0.35, 0.75]],
  [720, 28, [0.35, 0.75, 0.55]],
  [14, 9, [0.55, 0.75, 0.35]],
  [338, 36, [0.75, 0.35, 0.55]],
];
export class BanditGame {
  constructor() {
    this.index = 0;
    this.score = 0;
    this.scores = [0, 0, 0, 0];
    this.openCase();
  }
  openCase() {
    const [seed, n, rates] = banditCases[this.index];
    this.agents = ["epsilon", "reinforce", "ucb", "greedy"].map(
      (method) => new Bandit(seed, method, rates),
    );
    const logger = this.agents[1];
    this.history = [];
    for (let i = 0; i < n; i++) {
      logger.step(0.1);
      const { action, reward } = logger.last;
      this.history.push({ action, reward });
      this.agents.forEach((a) => {
        if (a !== logger) a.observe({ action }, reward);
      });
    }
    this.rounds = banditCases.length;
    this.result = null;
  }
  choose(action) {
    if (
      this.result ||
      !Number.isInteger(action) ||
      action < 0 ||
      action >= winRates.length
    )
      return;
    const logger = this.agents[1];
    const replies = this.agents.map((agent) => {
      const reply = {
        method: agent.method,
        values: agent.values.slice(),
        ...agent.choose(0.1),
      };
      if (agent.method === "reinforce") {
        const last = agent.last;
        reply.credit = {
          arm: last.action,
          reward: last.reward,
          baseline: last.baseline,
          before: last.probabilities[last.action],
          after: reply.probabilities[last.action],
        };
      }
      return reply;
    });
    // Counterfactuals use the next unused reward for each arm on the common tape.
    const rewards = logger.streams.map((draw, i) =>
      Number(draw() < logger.rates[i]),
    );
    this.score += rewards[action];
    replies.forEach((reply, i) => {
      this.scores[i] += rewards[reply.action];
    });
    this.result = {
      action,
      replies,
      rewards,
      done: this.index === this.rounds - 1,
    };
  }
  next() {
    if (!this.result || this.result.done) return;
    this.index++;
    this.openCase();
  }
}
