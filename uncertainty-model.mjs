import { randomFrom } from "./environments.mjs?v=f6eaa61482c8";

const best = (xs) => xs.indexOf(Math.max(...xs));
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const dot = (a, b) => sum(a.map((x, i) => x * b[i]));
const limit = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const keys = ["ucb", "ts", "pool"];
const matrixVector = (M, x) => M.map((row) => dot(row, x));

function seedAt(seed, index, stream) {
  let x = (seed ^ Math.imul(index + 11, 0x9e3779b9) ^ stream) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
  return Math.imul(x ^ (x >>> 15), 0x735a2d97) >>> 0;
}

export const radioNames = [
  "Низкая частота",
  "Средняя частота",
  "Высокая частота",
];
export const radioScenarios = {
  relay: "Ответ через ретранслятор",
  direct: "Прямой ответ",
  blackout: "Окно радиомолчания",
};
export const windScenarios = {
  evening: "Вечерний контракт",
  stable: "Ровный контракт",
  peaks: "Два пика спроса",
};
export const radioPolicies = ["LinUCB", "Томпсон", "Общая частота успеха"];
export const windPolicies = ["План по вероятностям", "Ближайшая поставка"];

class LinearArm {
  constructor() {
    this.inv = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    this.b = [0.5, 0, 0];
    this.success = 0;
    this.n = 0;
  }
  observe(x, ack) {
    // Sherman–Morrison update for ridge regression with identity prior precision.
    const u = matrixVector(this.inv, x);
    const den = 1 + dot(x, u);
    this.inv = this.inv.map((row, i) =>
      row.map((v, j) => v - (u[i] * u[j]) / den),
    );
    this.b = this.b.map((v, i) => v + x[i] * ack);
    this.success += ack;
    this.n++;
  }
  predict(x) {
    const v = matrixVector(this.inv, x);
    return {
      mu: dot(v, this.b),
      sd: Math.sqrt(Math.max(0, dot(x, v))),
      pooled: (1 + this.success) / (2 + this.n),
    };
  }
}

export class RadioMission {
  constructor(seed = 42, scenario = "relay") {
    this.seed = seed >>> 0;
    this.scenario = Object.hasOwn(radioScenarios, scenario)
      ? scenario
      : "relay";
    this.length = 16;
    this.turn = 0;
    this.arms = radioNames.map(() => new LinearArm());
    this.pending = [];
    this.acks = [];
    this.history = [];
    this.score = 0;
    this.totalWins = 0;
    this.used = 0;
    this.regret = 0;
    this.result = null;
    const rng = randomFrom(seedAt(this.seed, 0, 1));
    const prototypes = [
      [0.5, 0.24, -0.2],
      [0.59, -0.06, 0.07],
      [0.48, -0.26, -0.16],
    ];
    const shift = Math.floor(rng() * 3);
    this.theta = prototypes.map((_, i) =>
      prototypes[(i + shift) % 3].map((v) => v + 0.06 * (rng() - 0.5)),
    );
    for (let i = 0; i < 12; i++) {
      const x = this.context(i + 64),
        arm = i % 3,
        ack = this.outcome(i + 64, arm);
      this.arms[arm].observe(x, ack);
      this.acks.push({ from: i - 12, due: 0, arm, x, ack });
    }
  }
  context(t = this.turn) {
    const r = randomFrom(seedAt(this.seed, t, 2));
    return [
      1,
      Math.round((r() * 1.8 - 0.9) * 10) / 10,
      Math.round((r() * 1.8 - 0.9) * 10) / 10,
    ];
  }
  probability(t, i) {
    return limit(dot(this.theta[i], this.context(t)), 0.02, 0.98);
  }
  outcome(t, i) {
    return Number(
      randomFrom(seedAt(this.seed, t, 1031 + i * 4571))() <
        this.probability(t, i),
    );
  }
  delay(t = this.turn) {
    if (this.scenario === "direct") return 1;
    const due = t + 2 + (t % 3);
    if (this.scenario === "blackout" && due >= 5 && due < 12) return 12 - t;
    return due - t;
  }
  get done() {
    return this.turn === this.length;
  }
  get availableFast() {
    return this.used < 3 && this.delay() > 1 && this.turn < this.length - 1;
  }
  predictions() {
    return this.arms.map((a) => a.predict(this.context()));
  }
  advice() {
    const preds = this.predictions();
    const r = randomFrom(seedAt(this.seed, this.turn, 56));
    const normal = () =>
      Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
    return keys.map((key, i) => {
      const scores = preds.map((p) =>
        key === "ucb"
          ? p.mu + 0.65 * p.sd
          : key === "ts"
            ? p.mu + 0.42 * p.sd * normal()
            : p.pooled,
      );
      const arm = best(scores);
      // A declared common ACK-buying heuristic, rather than privileged reward knowledge.
      const express =
        this.availableFast &&
        this.pending.some((p) => p.arm === arm) &&
        preds[arm].sd > 0.46;
      return {
        id: key,
        name: radioPolicies[i],
        arm,
        express,
        action: arm + 3 * Number(express),
        scores,
        preds,
      };
    });
  }
  choose(action) {
    if (
      this.done ||
      this.result ||
      !Number.isInteger(action) ||
      action < 0 ||
      action > 5 ||
      (action >= 3 && !this.availableFast)
    )
      return false;
    const t = this.turn,
      arm = action % 3,
      express = action >= 3,
      x = this.context(),
      replies = this.advice();
    const ack = this.outcome(t, arm),
      due = t + (express ? 1 : this.delay(t));
    const before = this.predictions()[arm];
    const record = { from: t, due, arm, x, ack };
    this.pending.push(record);
    this.used += Number(express);
    this.score -= Number(express);
    this.totalWins += ack;
    const regret =
      5 *
        (Math.max(...radioNames.map((_, i) => this.probability(t, i))) -
          this.probability(t, arm)) +
      Number(express);
    this.regret += regret;
    this.turn++;
    // At shift end, wait for the remaining receipts. No new transmission uses this information.
    const watermark = this.done ? Infinity : this.turn;
    const arrived = this.pending
      .filter((p) => p.due <= watermark)
      .sort((a, b) => a.due - b.due || a.from - b.from);
    this.pending = this.pending.filter((p) => p.due > watermark);
    for (const p of arrived) {
      this.arms[p.arm].observe(p.x, p.ack);
      this.acks.push(p);
      this.score += 5 * p.ack;
    }
    this.result = { action, arm, express, t, x, due, before, arrived, replies };
    this.history.push(this.result);
    return true;
  }
  next() {
    if (!this.done) this.result = null;
  }
}

export const WIND_HOURS = 10,
  CAPACITY = 4,
  SCANS = 2;
export const windActions = [
  "Хребет · запас",
  "Берег · запас",
  "Хребет · продажа",
  "Берег · продажа",
  "Заказать радар",
];
export const windSites = ["Хребет", "Берег"];
export const scanFee = 0.65;
const stay = 0.85,
  accuracy = 0.89;
const yieldChance = (regime, site) => (regime === site ? 0.86 : 0.22);
export function contract(hour, scenario) {
  if (scenario === "peaks")
    return {
      demand: [1, 2, 3, 3, 1, 1, 3, 3, 2, 1][hour],
      price: [3, 2, 1, 1, 3, 3, 1, 1, 2, 1][hour],
    };
  return scenario === "stable"
    ? { demand: 1, price: 1 }
    : {
        demand: hour >= 6 && hour <= 8 ? 3 : 1,
        price: [1, 1, 1, 3, 2, 1, 2, 3, 2, 1][hour],
      };
}
export function shortageFee(hour, scenario) {
  return scenario === "peaks" && contract(hour, scenario).demand === 3 ? 9 : 5;
}
export function posterior(prior, like1, like0) {
  return (prior * like1) / (prior * like1 + (1 - prior) * like0);
}
function advanceWeather(p) {
  return 1 - stay + (2 * stay - 1) * p;
}
function yieldProb(p, site) {
  return p * yieldChance(1, site) + (1 - p) * yieldChance(0, site);
}
function signalProb(p) {
  return p * accuracy + (1 - p) * (1 - accuracy);
}
function afterObservation(belief, good, p1, p0) {
  return posterior(belief, good ? p1 : 1 - p1, good ? p0 : 1 - p0);
}
export function dispatch({ hour, soc, last, scenario }, action, generated) {
  const site = action % 2,
    sell = action >= 2,
    { demand, price } = contract(hour, scenario);
  const energy = soc + generated,
    delivered = Math.min(energy, demand);
  const shortage = demand - delivered,
    spare = energy - delivered,
    sold = sell ? spare : 0;
  const stored = sell ? 0 : Math.min(CAPACITY, spare);
  const spill = spare - sold - stored,
    switching = Number(last !== null && last !== site);
  const salvage = hour === WIND_HOURS - 1 ? stored : 0;
  const penalty = shortageFee(hour, scenario) * shortage;
  const profit =
    3 * delivered - penalty + price * sold - 0.8 * switching + salvage;
  return {
    site,
    penalty,
    sold,
    stored,
    spill,
    shortage,
    delivered,
    switching,
    salvage,
    generated,
    profit,
  };
}

// Use only the published contract and the player's current belief. No weather tape.
export function windPreview(state) {
  return windActions.slice(0, 4).map((name, action) => {
    const chance = yieldProb(state.belief, action % 2);
    const still = dispatch(state, action, 0),
      windy = dispatch(state, action, 3);
    return {
      name,
      chance,
      still,
      windy,
      mean: (1 - chance) * still.profit + chance * windy.profit,
    };
  });
}

// Finite-horizon belief MDP. Interpolation only approximates the continuation
// value; public observations and Bayes updates use the unrounded probability.
const plans = new Map(),
  bins = 32;
function planner(scenario) {
  if (plans.has(scenario)) return plans.get(scenario);
  const memo = new Map();
  function value(h, soc, last, scans, scanned, p) {
    if (h === WIND_HOURS) return 0;
    const z = limit(p, 0, 1) * bins,
      i = Math.floor(z),
      j = Math.ceil(z);
    const v = (s) => {
      const k =
        ((((h * 5 + soc) * 3 + (last ?? 2)) * 3 + scans) * 2 +
          Number(scanned)) *
          (bins + 1) +
        s;
      if (!memo.has(k))
        memo.set(
          k,
          Math.max(
            ...candidates(h, soc, last, scans, scanned, s / bins, true).map(
              (x) => x.total,
            ),
          ),
        );
      return memo.get(k);
    };
    return i === j ? v(i) : v(i) * (j - z) + v(j) * (z - i);
  }
  function candidates(h, soc, last, scans, scanned, p, lookahead) {
    const choices = [];
    for (let a = 0; a < 4; a++) {
      const site = a % 2,
        good = yieldProb(p, site);
      let immediate = 0,
        future = 0;
      for (const obs of [true, false]) {
        const prob = obs ? good : 1 - good;
        const s = dispatch({ hour: h, soc, last, scenario }, a, obs ? 3 : 0);
        immediate += prob * s.profit;
        if (lookahead) {
          const post = afterObservation(
            p,
            obs,
            yieldChance(1, site),
            yieldChance(0, site),
          );
          future +=
            prob *
            value(h + 1, s.stored, site, scans, false, advanceWeather(post));
        }
      }
      choices.push({ action: a, immediate, future, total: immediate + future });
    }
    if (!scanned && scans > 0) {
      const prob = signalProb(p);
      const conditional = (observed) => {
        const post = afterObservation(p, observed, accuracy, 1 - accuracy);
        return lookahead
          ? value(h, soc, last, scans - 1, true, post)
          : Math.max(
              ...candidates(h, soc, last, scans - 1, true, post, false).map(
                (x) => x.total,
              ),
            );
      };
      const future = prob * conditional(true) + (1 - prob) * conditional(false);
      choices.push({
        action: 4,
        immediate: -scanFee,
        future,
        total: future - scanFee,
      });
    }
    return choices;
  }
  plans.set(scenario, candidates);
  return candidates;
}

export class WindDispatch {
  constructor(seed = 42, scenario = "evening") {
    this.seed = seed >>> 0;
    this.scenario = Object.hasOwn(windScenarios, scenario)
      ? scenario
      : "evening";
    this.hour = 0;
    this.soc = 1;
    this.last = null;
    this.scans = SCANS;
    this.scanned = false;
    this.belief = 0.5;
    this.score = 0;
    this.shortage = 0;
    this.spill = 0;
    this.history = [];
    this.result = null;
    const rng = randomFrom(seedAt(this.seed, 0, 86));
    let state = Number(rng() < 0.5);
    this.tape = Array.from({ length: WIND_HOURS }, () => {
      const regime = state;
      state = rng() < stay ? state : 1 - state;
      return {
        regime,
        generation: [0, 1].map((site) =>
          rng() < yieldChance(regime, site) ? 3 : 0,
        ),
        signal: Number(rng() < (regime ? accuracy : 1 - accuracy)),
      };
    });
  }
  get done() {
    return this.hour === WIND_HOURS;
  }
  advice() {
    const rates = planner(this.scenario);
    return [true, false].map((long, i) => {
      const estimates = rates(
        this.hour,
        this.soc,
        this.last,
        this.scans,
        this.scanned,
        this.belief,
        long,
      );
      const choice = estimates[best(estimates.map((v) => v.total))];
      return {
        name: windPolicies[i],
        action: choice.action,
        choice,
        estimates,
      };
    });
  }
  choose(action) {
    if (
      this.done ||
      this.result ||
      !Number.isInteger(action) ||
      action < 0 ||
      action > 4 ||
      (action === 4 && (this.scans === 0 || this.scanned))
    )
      return false;
    const hour = this.hour,
      prior = this.belief,
      charge = this.soc,
      replies = this.advice();
    if (action === 4) {
      const reading = this.tape[hour].signal;
      this.belief = afterObservation(prior, reading, accuracy, 1 - accuracy);
      this.scans--;
      this.scanned = true;
      this.score -= scanFee;
      this.result = {
        action,
        hour,
        prior,
        post: this.belief,
        charge,
        reading,
        profit: -scanFee,
        replies,
      };
    } else {
      const generation = this.tape[hour].generation[action % 2];
      const flow = dispatch(this, action, generation);
      const post = afterObservation(
        prior,
        !!generation,
        yieldChance(1, flow.site),
        yieldChance(0, flow.site),
      );
      this.belief = advanceWeather(post);
      this.hour++;
      this.soc = flow.stored;
      this.last = flow.site;
      this.scanned = false;
      this.score += flow.profit;
      this.shortage += flow.shortage;
      this.spill += flow.spill;
      this.result = {
        action,
        hour,
        prior,
        post,
        nextBelief: this.belief,
        charge,
        ...flow,
        replies,
      };
    }
    this.history.push(this.result);
    return true;
  }
  next() {
    if (!this.done) this.result = null;
  }
}

const windKeys = ["plan", "near"];
export function replayPolicy(route, id, seed, scenario) {
  const radio = route === "bandit",
    g = radio
      ? new RadioMission(seed, scenario)
      : new WindDispatch(seed, scenario);
  const i = (radio ? keys : windKeys).indexOf(id);
  if (i < 0) throw new RangeError("Политика отсутствует");
  while (!g.done) {
    const action = g.advice()[i].action;
    g.choose(action);
    g.next();
  }
  return radio
    ? { score: g.score, regret: g.regret, wins: g.totalWins }
    : { score: g.score, shortage: g.shortage, spill: g.spill };
}
export function pairedInterval(first, second) {
  if (first.length !== second.length || !first.length)
    throw new RangeError("Нужны парные результаты");
  const differences = first.map((v, i) => v - second[i]);
  const rng = randomFrom(198381);
  const means = Array.from({ length: 2000 }, () => {
    let total = 0;
    for (let i = 0; i < differences.length; i++)
      total += differences[Math.floor(rng() * differences.length)];
    return total / differences.length;
  }).sort((a, b) => a - b);
  return [means[49], means[1949]];
}

export function batchStudy(route, scenario, base = 1000, n = 32) {
  const ids = route === "bandit" ? keys : windKeys;
  return {
    base,
    n,
    scenario,
    rows: ids.map((id, i) => {
      const rows = Array.from({ length: n }, (_, j) =>
        replayPolicy(route, id, base + j, scenario),
      );
      const stats = (k) => sum(rows.map((r) => r[k])) / n;
      return {
        id,
        name: (route === "bandit" ? radioPolicies : windPolicies)[i],
        score: stats("score"),
        secondary: stats(route === "bandit" ? "regret" : "shortage"),
        scores: rows.map((r) => r.score),
        runs: rows.map((r, index) => ({ seed: base + index, ...r })),
      };
    }),
  };
}

export function pairedStudyData(route, study) {
  const conditions = [study, study.alternate].map((set, index) => {
    const [first, second] = set.rows;
    const differences = first.scores.map(
      (value, i) => value - second.scores[i],
    );
    return {
      role: index === 0 ? "primary" : "ablation",
      scenario: set.scenario,
      policies: set.rows.map((row) => ({
        id: row.id,
        name: row.name,
        meanScore: row.score,
        meanSecondary: row.secondary,
      })),
      runs: Array.from({ length: set.n }, (_, i) => ({
        seed: set.base + i,
        policies: Object.fromEntries(
          set.rows.map((row) => {
            const { seed, ...outcome } = row.runs[i];
            return [row.id, outcome];
          }),
        ),
      })),
      pairedScore: {
        first: first.id,
        second: second.id,
        meanDifference: sum(differences) / differences.length,
        confidence: 0.95,
        percentileInterval: pairedInterval(first.scores, second.scores),
        bootstrapReplicates: 2000,
        bootstrapSeed: 198381,
      },
    };
  });
  return {
    version: 1,
    route,
    split: {
      purpose: "held-out paired synthetic traces",
      startSeed: study.base,
      count: study.n,
    },
    metricUnits:
      route === "bandit"
        ? { score: "баллы", regret: "ожидаемые баллы", wins: "пакеты" }
        : { score: "баллы", shortage: "МВт·ч", spill: "МВт·ч" },
    conditions,
  };
}
