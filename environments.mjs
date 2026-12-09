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
export class Bandit {
  constructor(seed = 42) {
    this.rng = randomFrom(seed);
    this.streams = [19, 53, 97].map((k) => randomFrom(seed + k));
    this.resetEstimates();
  }
  resetEstimates() {
    this.values = [0, 0, 0];
    this.counts = [0, 0, 0];
    this.total = this.steps = 0;
    this.last = null;
  }
  step(epsilon) {
    const { action, explore } = pick(this.values, epsilon, this.rng);
    const before = this.values[action];
    const reward = Number(this.streams[action]() < [0.35, 0.55, 0.75][action]);
    this.values[action] += (reward - before) / ++this.counts[action];
    this.total += reward;
    this.steps++;
    this.last = { action, explore, before, reward };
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
  step(epsilon, gamma) {
    const state = this.state;
    const { action, explore } =
      this.pending ?? pick(this.q[state], epsilon, this.rng);
    const t = transition(state, action);
    const nextChoice = t.done ? null : pick(this.q[t.next], epsilon, this.rng);
    const future = t.done
      ? 0
      : this.method === "SARSA"
        ? this.q[t.next][nextChoice.action]
        : Math.max(...this.q[t.next]);
    const old = this.q[state][action],
      target = t.reward + gamma * future;
    this.q[state][action] += 0.2 * (target - old);
    this.last = {
      state,
      action,
      explore,
      ...t,
      future,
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
