import { randomFrom } from "./environments.mjs?v=f6eaa61482c8";

const greatest = (values) => values.indexOf(Math.max(...values));

export class WindGame {
  constructor(seed = 42, unstable = false) {
    this.seed = seed;
    this.unstable = unstable;
    this.hours = 12;
    this.turn = 0;
    this.energy = 0;
    this.result = null;
    this.history = [];
    this.counts = [0, 0];
    this.mean = [0, 0];
    this.recent = [0, 0];
    const schedule = randomFrom(seed ^ 0x2a88f941);
    schedule();
    this.changeHour = unstable ? 3 + Math.floor(schedule() * 4) : 4;
    this.returnHour = unstable
      ? this.changeHour + 3 + Math.floor(schedule() * 3)
      : null;
    this.agreements = 0;

    // Potential outcomes are indexed by clock time, not by player choices.
    const rng = randomFrom(seed);
    this.tape = Array.from({ length: 20 + this.hours }, (_, time) => {
      const hour = time - 19;
      const ridge =
        hour < this.changeHour ||
        (this.returnHour !== null && hour >= this.returnHour);
      const wind = ridge ? [8, 3] : [2, 8];
      const gust = (rng() - 0.5) * 2;
      return wind.map((level) =>
        Math.max(0, Math.min(10, Math.round(level + gust + (rng() - 0.5) * 3))),
      );
    });
    for (let time = 0; time < 20; time++) {
      const site = time % 2;
      this.observe(site, this.tape[time][site]);
    }
  }

  observe(site, energy) {
    const n = ++this.counts[site];
    this.mean[site] += (energy - this.mean[site]) / n;
    this.recent[site] =
      n === 1 ? energy : this.recent[site] + 0.5 * (energy - this.recent[site]);
    this.history.push({
      site,
      energy,
      mean: this.mean[site],
      recent: this.recent[site],
    });
  }

  choose(site) {
    if (this.result || ![0, 1].includes(site) || this.turn >= this.hours)
      return;
    const before = [this.mean.slice(), this.recent.slice()];
    const choices = before.map(greatest);
    const energy = this.tape[20 + this.turn][site];
    this.observe(site, energy);
    this.agreements += Number(choices[0] === choices[1]);
    this.energy += energy;
    this.turn++;
    this.result = {
      site,
      energy,
      before,
      choices,
      count: this.counts[site],
      after: [this.mean[site], this.recent[site]],
    };
  }

  next() {
    if (this.turn < this.hours) this.result = null;
  }

  independentEnergy(useRecent) {
    const replay = new WindGame(this.seed, this.unstable);
    while (!replay.done) {
      replay.choose(greatest(useRecent ? replay.recent : replay.mean));
      replay.next();
    }
    return replay.energy;
  }

  get done() {
    return this.turn === this.hours;
  }
}

export const stations = ["Порт", "Буй", "Мыс"];
export const voyageDays = 8;
export const discounts = [0.2, 0.95];
export const trainingVoyages = 5000;

export function manifest(seed, calendar = false) {
  const rng = randomFrom(seed);
  const cargo = {
    local: [2, 2 + Number(rng() > 0.55), 1],
    delivery: 11 + Math.floor(rng() * 3),
  };
  if (calendar) {
    cargo.offers = Array.from({ length: voyageDays }, () =>
      cargo.local.slice(),
    );
    for (const day of [2, 4, 7]) {
      const station = Math.floor(rng() * Math.min(3, day));
      cargo.offers[day - 1][station] = 6 + Math.floor(rng() * 5);
    }
  }
  return cargo;
}

export function localOffer(cargo, days, station) {
  return cargo.offers?.[voyageDays - days]?.[station] ?? cargo.local[station];
}

// One day is one transition. A successful delivery includes the ride back to port.
export function voyageStep(cargo, days, station, action) {
  if (days < 1 || station < 0 || station > 2 || ![0, 1].includes(action)) {
    throw new RangeError("Недопустимый ход рейса");
  }
  const delivered = action === 1 && station === 2;
  const reward =
    action === 0
      ? localOffer(cargo, days, station)
      : delivered
        ? cargo.delivery
        : -1;
  return {
    reward,
    station: action === 0 ? station : (station + 1) % 3,
    days: days - 1,
    delivered,
  };
}

const key = (days, station) => 3 * days + station;

export class VoyagePolicy {
  constructor(gamma) {
    this.gamma = gamma;
    this.q = Array.from({ length: 3 * (voyageDays + 1) }, () => [0, 0]);
  }

  update(days, station, action, step) {
    const values = this.q[key(days, station)];
    const future = step.days
      ? Math.max(...this.q[key(step.days, step.station)])
      : 0;
    values[action] +=
      0.2 * (step.reward + this.gamma * future - values[action]);
  }

  advise(cargo, days, station) {
    const values = this.q[key(days, station)].slice();
    const action = greatest(values);
    const step = voyageStep(cargo, days, station, action);
    const nextBest = step.days
      ? Math.max(...this.q[key(step.days, step.station)])
      : 0;
    return { gamma: this.gamma, values, action, step, nextBest };
  }
}

export class LighthouseGame {
  constructor(seed = 42, calendar = false) {
    this.seed = seed;
    this.calendar = calendar;
    this.cargo = manifest(seed, calendar);
    this.agents = discounts.map((gamma) => new VoyagePolicy(gamma));
    const rng = randomFrom(seed ^ 0x4a127b2c);
    // Both agents learn from exactly the same random voyages. Their targets differ by γ.
    for (let i = 0; i < trainingVoyages; i++) {
      let station = 0;
      for (let days = voyageDays; days > 0; days--) {
        const action = Number(rng() >= 0.5);
        const step = voyageStep(this.cargo, days, station, action);
        for (const agent of this.agents)
          agent.update(days, station, action, step);
        station = step.station;
      }
    }
    this.days = voyageDays;
    this.station = 0;
    this.score = 0;
    this.deliveries = 0;
    this.log = [];
    this.result = null;
  }

  choose(action) {
    if (this.result || this.done || ![0, 1].includes(action)) return;
    const replies = this.agents.map((agent) =>
      agent.advise(this.cargo, this.days, this.station),
    );
    const step = voyageStep(this.cargo, this.days, this.station, action);
    this.result = {
      action,
      from: this.station,
      daysBefore: this.days,
      step,
      replies,
    };
    this.log.push(this.result);
    this.station = step.station;
    this.days = step.days;
    this.score += step.reward;
    this.deliveries += Number(step.delivered);
  }

  next() {
    if (!this.done) this.result = null;
  }

  get done() {
    return this.days === 0;
  }

  rewind(day) {
    if (!Number.isInteger(day) || day < 0 || day >= this.log.length) return;
    const previous = this.log[day];
    this.days = previous.daysBefore;
    this.station = previous.from;
    this.log.length = day;
    this.score = this.log.reduce((s, r) => s + r.step.reward, 0);
    this.deliveries = this.log.filter((r) => r.step.delivered).length;
    this.result = null;
  }

  // Compare each decision with the best achievable undiscounted continuation.
  debrief() {
    if (!this.done) return null;
    const memo = new Map();
    const options = (days, station) => {
      const k = key(days, station);
      if (!memo.has(k))
        memo.set(
          k,
          [0, 1].map((action) => {
            const next = voyageStep(this.cargo, days, station, action);
            return (
              next.reward +
              (next.days ? Math.max(...options(next.days, next.station)) : 0)
            );
          }),
        );
      return memo.get(k);
    };
    const gaps = this.log.map((r) => {
      const q = options(r.daysBefore, r.from);
      return Math.max(...q) - q[r.action];
    });
    const gap = Math.max(...gaps);
    return {
      best: Math.max(...options(voyageDays, 0)),
      gap,
      index: gaps.indexOf(gap),
      gaps,
    };
  }

  independentScore(agent) {
    let station = 0,
      score = 0,
      deliveries = 0;
    for (let days = voyageDays; days > 0; days--) {
      const { step } = agent.advise(this.cargo, days, station);
      station = step.station;
      score += step.reward;
      deliveries += Number(step.delivered);
    }
    return { score, deliveries };
  }
}
