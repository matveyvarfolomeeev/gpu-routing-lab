import { randomFrom } from "./environments.mjs?v=f6eaa61482c8";

export const rounds = 20;
export const boosts = 2;
const letters = ["A", "B", "C"];

function createTape(seed) {
  const rand = randomFrom(seed ^ 0x7d35ac29);
  for (let i = 0; i < 6; i++) rand();
  const first = Math.floor(rand() * 3);
  const last = (first + 1 + Math.floor(rand() * 2)) % 3;
  const at = 7 + Math.floor(rand() * 7);
  const tape = Array.from({ length: rounds }, (_, t) => {
    const leader = t < at ? first : last,
      weak = t < at ? last : first;
    const rates = letters.map((_, arm) =>
      arm === leader ? 0.8 : arm === weak ? 0.2 : 0.5,
    );
    const outcomes = rates.map((p) => Number(rand() < p));
    return { rates, outcomes };
  });
  return { first, last, at, tape };
}

export function evidence(history, arm) {
  const observations = history.filter((v) => v.arm === arm);
  const wins = observations.reduce((total, row) => total + row.hit, 0);
  return { observations, wins, count: observations.length };
}

// Neither policy is given the switch time, the rates or the reward tape.
export function advise(history, remaining, method) {
  const window = method === "recent" ? history.slice(-7) : history;
  const estimates = letters.map((_, arm) => {
    const { count, wins } = evidence(window, arm);
    const estimate = (wins + 1) / (count + 2);
    const bonus =
      method === "recent"
        ? Math.sqrt(Math.log(1 + window.length) / (2 * (count + 1)))
        : 0;
    return estimate + bonus;
  });
  const arm = estimates.indexOf(Math.max(...estimates));
  const { count, wins } = evidence(window, arm);
  const boost =
    remaining > 0 &&
    (rounds - history.length <= remaining ||
      (count >= 3 && wins / count >= 0.7));
  return { arm, boost };
}

export class LongBandit {
  constructor(seed = 42) {
    this.seed = seed;
    this.schedule = createTape(seed);
    this.history = [];
    this.score = 0;
    this.remaining = boosts;
  }
  get done() {
    return this.history.length === rounds;
  }
  play(arm, boost = false) {
    if (
      !Number.isInteger(arm) ||
      arm < 0 ||
      arm > 2 ||
      typeof boost !== "boolean" ||
      (boost && !this.remaining) ||
      this.done
    )
      return false;
    const hit = this.schedule.tape[this.history.length].outcomes[arm];
    const points = hit * (boost ? 2 : 1);
    this.history.push({ arm, boost, hit, points });
    this.remaining -= Number(boost);
    this.score += points;
    return true;
  }
  rewind(length) {
    if (!Number.isInteger(length) || length < 0 || length > this.history.length)
      return;
    while (this.history.length > length) {
      const step = this.history.pop();
      this.score -= step.points;
      this.remaining += Number(step.boost);
    }
  }
  baseline(method) {
    const game = new LongBandit(this.seed);
    while (!game.done) {
      const { arm, boost } = advise(game.history, game.remaining, method);
      game.play(arm, boost);
    }
    return game;
  }
  report() {
    if (!this.done) return null;
    const { first, last, at, tape } = this.schedule;
    const expected = this.history.reduce(
      (total, v, i) => total + (v.boost ? 2 : 1) * tape[i].rates[v.arm],
      0,
    );
    const lag = this.history.slice(at).findIndex((v) => v.arm === last);
    const missed = this.history.slice(at).filter((v) => v.arm === first).length;
    return {
      first,
      last,
      at,
      lag,
      missed,
      expected,
      score: this.score,
      remaining: this.remaining,
    };
  }
}
