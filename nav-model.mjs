import { randomFrom } from "./environments.mjs?v=f6eaa61482c8";

export const GRID_W = 9,
  GRID_H = 5;
const cells = GRID_W * GRID_H;
const directions = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
export const gridNames = ["Вверх", "Вправо", "Вниз", "Влево"];
export const gridOffset = [-GRID_W, 1, GRID_W, -1, 0];
export const gridScenarios = {
  calm: "Переменный ветер",
  squall: "Частые порывы",
  flood: "Паводок",
};
export const seaScenarios = {
  regular: "Обычная погода",
  storm: "Частые штормы",
  convoy: "Рейсы с конвоем",
};
export const convoyDays = [3, 7, 10];
export const highWater = (day) => day >= 9 && day <= 16;
export const ports = ["Гавань", "Верфь", "Маяк", "Обсерватория"];
export const chart = [
  [0.14, 0.67],
  [0.4, 0.23],
  [0.81, 0.2],
  [0.81, 0.78],
];
export const distances = [
  [0, 1, 3, 2],
  [1, 0, 2, 3],
  [3, 2, 0, 1],
  [2, 3, 1, 0],
];
const fuelCap = 6;
const gridId = (pos, key, box, gust) =>
  ((Number(box) * 2 + Number(key)) * cells + pos) * 2 + Number(gust);
const seaId = (port, fuel, done, hold, gust) =>
  (((port * 7 + fuel) * 4 + done) * 3 + hold) * 2 + Number(gust);
const decodeSea = (id) => ({
  gust: id % 2,
  hold: (id >> 1) % 3,
  done: Math.floor(id / 6) % 4,
  fuel: Math.floor(id / 24) % 7,
  port: Math.floor(id / 168),
});
const decodeGrid = (id) => ({
  gust: id % 2,
  pos: (id >> 1) % cells,
  key: Math.floor((id >> 1) / cells) % 2,
  box: Math.floor((id >> 1) / (2 * cells)),
});
export function gridLayout(seed) {
  const rng = randomFrom(seed ^ 0x7d1ccb1);
  const flip = rng() > 0.5,
    y = flip ? 0 : 4,
    far = 4 - y,
    near = flip ? 1 : 3;
  const camp = 9 * y + 1,
    cache = 9 * far + Math.floor(rng() * 2) + 1,
    target = 9 * y + 7;
  const bridgeCol = 3 + Math.floor(rng() * 3);
  const bridge = 9 * far + bridgeCol,
    ford = 9 * near + bridgeCol;
  const rocks = new Set();
  for (let row = 0; row < 5; row++)
    if (row !== far && row !== near) rocks.add(9 * row + bridgeCol);
  // One rock on each bank. Both outer vertical passages always stay connected.
  rocks.add(9 * (1 + Math.floor(rng() * 3)) + 2);
  rocks.add(9 * (1 + Math.floor(rng() * 3)) + 6);
  return { camp, cache, target, bridge, ford, rocks };
}
function dayWeather(gust, storm) {
  return gust ? (storm ? 0.7 : 0.47) : storm ? 0.45 : 0.22;
}
function branches(probBad, gustChance, good, bad) {
  const out = [];
  for (const [chance, way] of [
    [1 - probBad, good],
    [probBad, bad],
  ]) {
    if (chance <= 0) continue;
    for (const wind of [0, 1]) {
      out.push({
        ...way,
        p: chance * (wind ? gustChance : 1 - gustChance),
        next: way.next + wind,
        wind,
      });
    }
  }
  return out;
}

export function landDomain(seed, scenario = "calm") {
  const map = gridLayout(seed),
    storm = scenario === "squall",
    flood = scenario === "flood";
  const domain = {
    kind: "grid",
    scenario: Object.hasOwn(gridScenarios, scenario) ? scenario : "calm",
    days: flood ? 26 : 30,
    nstates: cells * 8,
    na: flood ? 5 : 4,
    map,
    initial: gridId(map.camp, 0, 0, storm),
    decode: decodeGrid,
    names: flood ? [...gridNames, "Переждать"] : gridNames,
    phase: (day) => (flood && highWater(day) ? "high" : "normal"),
    terminal: () => -12,
    options(id) {
      const s = decodeGrid(id);
      if (
        map.rocks.has(s.pos) ||
        (s.pos === map.bridge && !s.key) ||
        (s.pos === map.camp && s.box)
      )
        return [];
      const moves = [];
      for (let a = 0; a < 4; a++) {
        const [dx, dy] = directions[a],
          x = (s.pos % 9) + dx,
          y = Math.floor(s.pos / 9) + dy,
          n = y * 9 + x;
        if (
          x >= 0 &&
          x < 9 &&
          y >= 0 &&
          y < 5 &&
          !map.rocks.has(n) &&
          (n !== map.bridge || s.key)
        )
          moves.push(a);
      }
      if (flood) moves.push(4);
      return moves;
    },
    transitions(id, a, left = domain.days) {
      const s = decodeGrid(id);
      if (flood && a === 4) {
        return branches(
          0,
          dayWeather(s.gust, false),
          {
            next: gridId(s.pos, s.key, s.box, 0),
            reward: -1,
            done: false,
            event: "rest",
          },
          null,
        );
      }
      const n = s.pos + gridOffset[a];
      const box = Number(s.box || n === map.target),
        key = Number(s.key || n === map.cache);
      const completed = Boolean(box && n === map.camp);
      const good = {
        next: gridId(n, key, box, 0),
        reward: completed ? 59 : -1,
        done: completed,
        event: completed
          ? "return"
          : !s.box && box
            ? "find"
            : !s.key && key
              ? "key"
              : "walk",
      };
      // The exposed crossing costs one turn even when blown back; unsecured cargo can be lost.
      const bad = {
        next: gridId(s.pos, s.key, s.key ? s.box : 0, 0),
        reward: -10,
        done: false,
        event: s.box && !s.key ? "lost" : "slip",
      };
      const high = flood && highWater(domain.days - left + 1);
      const risk = high ? (s.gust ? 0.9 : 0.72) : s.gust ? 0.68 : 0.21;
      const slip = n === map.ford ? risk * (s.key ? 0.48 : 1) : 0;
      return branches(slip, dayWeather(s.gust, storm), good, bad);
    },
  };
  return domain;
}

export function seaDomain(seed, scenario = "regular") {
  const rng = randomFrom(seed ^ 0x08bf372),
    convoy = scenario === "convoy",
    storm = scenario === "storm" || convoy;
  const contracts = [
    {
      name: "Медикаменты",
      from: 0,
      to: 2,
      deadline: 5 + Math.floor(rng() * 2),
      fee: 21 + Math.floor(4 * rng()),
    },
    {
      name: "Запчасти",
      from: 1,
      to: 3,
      deadline: 9 + Math.floor(rng() * 2),
      fee: 25 + Math.floor(5 * rng()),
    },
  ];
  if (convoy) {
    contracts[0].deadline = 4;
    contracts[1].deadline = 8;
  }
  const domain = {
    kind: "horizon",
    scenario: Object.hasOwn(seaScenarios, scenario) ? scenario : "regular",
    days: convoy ? 11 : 13,
    nstates: 4 * 7 * 4 * 3 * 2,
    na: 9,
    contracts,
    phase: (day) => (convoy && convoyDays.includes(day) ? "guarded" : "normal"),
    initial: seaId(0, 4, 0, 0, storm),
    decode: decodeSea,
    names: [
      ...["В Гавань", "На Верфь", "К Маяку", "В Обсерваторию"],
      "Заправиться",
      "Взять медикаменты",
      "Взять запчасти",
      "Портовый заказ",
      "Вызвать буксир",
    ],
    terminal: (id) => (decodeSea(id).hold ? -5 : 0),
    options(id) {
      const s = decodeSea(id);
      if (s.hold > 0 && s.done & (1 << (s.hold - 1))) return [];
      const acts = [];
      for (let j = 0; j < 4; j++)
        if (j !== s.port && distances[s.port][j] <= s.fuel) acts.push(j);
      if (s.port < 2 && s.fuel < fuelCap) acts.push(4);
      contracts.forEach((c, j) => {
        if (!s.hold && c.from === s.port && !(s.done & (1 << j)))
          acts.push(5 + j);
      });
      if (s.port < 2) acts.push(7);
      else if (!s.fuel) acts.push(8);
      return acts;
    },
    transitions(id, a, left) {
      const s = decodeSea(id),
        day = domain.days - left + 1;
      let { port, fuel, hold, done } = s,
        reward = 0,
        event = "wait",
        failed = null,
        risk = 0;
      if (a < 4) {
        const burn = distances[port][a];
        fuel -= burn;
        reward = -1;
        event = "sail";
        const exposed = burn >= 2;
        risk = exposed ? (s.gust ? 0.52 : 0.14) : s.gust ? 0.08 : 0;
        if (convoy && convoyDays.includes(day)) risk = 0;
        failed = {
          next: seaId(port, fuel, done, hold, 0),
          reward,
          done: false,
          event: "delay",
        };
        port = a;
        if (hold && contracts[hold - 1].to === port) {
          const c = contracts[hold - 1];
          reward += day <= c.deadline ? c.fee : Math.floor(c.fee * 0.4);
          event = day <= c.deadline ? "deliver" : "late";
          done |= 1 << (hold - 1);
          hold = 0;
        }
      } else if (a === 4) {
        fuel = fuelCap;
        reward = s.port === 0 ? -3 : -4;
        event = "fuel";
      } else if (a === 5 || a === 6) {
        hold = a - 4;
        reward = -1;
        event = "load";
      } else if (a === 7) {
        reward = 1;
        event = "local";
      } else {
        port = 0;
        reward = -8;
        event = "tow";
      }
      const good = {
        next: seaId(port, fuel, done, hold, 0),
        reward,
        done: false,
        event,
      };
      return branches(risk, dayWeather(s.gust, storm), good, failed);
    },
  };
  return domain;
}

function expected(row, v) {
  return row.reduce(
    (sum, b) => sum + b.p * (b.reward + (b.done ? 0 : v[b.next])),
    0,
  );
}
function sampled(row, u) {
  let cumulative = 0;
  for (const b of row) {
    cumulative += b.p;
    if (u < cumulative) return b;
  }
  return row.at(-1);
}

// Time buckets are shared by exact planning and offline pooling. Never
// merge days with different tariffs, hazards or availability of an escort.
function phaseAt(domain, left) {
  const day = domain.days - left + 1;
  const deadlines =
    domain.contracts?.map((c) => Number(day <= c.deadline)).join("") ?? "";
  return deadlines + (domain.phase?.(day) ?? "");
}

// Two known-model baselines and a delivery-first dynamic program.
export function solve(domain, method = "exact") {
  if (!["exact", "schedule", "contracts"].includes(method))
    throw Error("Неизвестный метод планирования");
  const { days, nstates, na } = domain;
  const q = Array.from({ length: days + 1 }, () =>
    new Float64Array(nstates * na).fill(-Infinity),
  );
  const v = Array.from({ length: days + 1 }, () => new Float64Array(nstates));
  for (let id = 0; id < nstates; id++) v[0][id] = domain.terminal(id);
  const deliveryFirst = method === "contracts";
  const success = deliveryFirst ? new Float64Array(nstates) : null;
  if (deliveryFirst)
    for (let id = 0; id < nstates; id++)
      success[id] = Number(domain.decode(id).done === 3);
  const chances = deliveryFirst
    ? Array.from({ length: days + 1 }, () => new Float64Array(nstates * na))
    : null;
  const legal = Array.from({ length: nstates }, (_, id) => domain.options(id));
  const cache = new Map();
  for (let left = 1; left <= days; left++) {
    const phase = phaseAt(domain, left);
    if (!cache.has(phase)) {
      cache.set(
        phase,
        legal.map((actions, id) =>
          actions.map((a) => domain.transitions(id, a, left)),
        ),
      );
    }
    const transitions = cache.get(phase);
    const previousChance = deliveryFirst ? success.slice() : null;
    for (let id = 0; id < nstates; id++) {
      let best = -Infinity,
        bestChance = -1;
      legal[id].forEach((a, i) => {
        const row = transitions[id][i];
        let value;
        if (method === "schedule") {
          // Optimistic timetable assumes navigation always succeeds; weather still evolves.
          const onTime = row.filter(
            (b) => !["slip", "lost", "delay"].includes(b.event),
          );
          value =
            expected(onTime, v[left - 1]) /
            onTime.reduce((sum, b) => sum + b.p, 0);
        } else value = expected(row, v[left - 1]);
        q[left][id * na + a] = value;
        if (deliveryFirst) {
          const chance = row.reduce(
            (sum, b) => sum + b.p * previousChance[b.next],
            0,
          );
          chances[left][id * na + a] = chance;
          if (
            chance > bestChance + 1e-10 ||
            (Math.abs(chance - bestChance) <= 1e-10 && value > best)
          ) {
            bestChance = chance;
            best = value;
          }
        } else best = Math.max(best, value);
      });
      v[left][id] = Number.isFinite(best) ? best : 0;
      if (deliveryFirst) success[id] = Math.max(0, bestChance);
    }
  }
  return {
    q,
    v,
    method,
    scores(id, left) {
      return legal[id].map((a) => ({
        a,
        value: q[left][id * na + a],
        chance: chances?.[left][id * na + a],
      }));
    },
    act(id, left) {
      return this.scores(id, left).reduce((best, item) => {
        if (deliveryFirst && Math.abs(item.chance - best.chance) > 1e-10)
          return item.chance > best.chance ? item : best;
        return item.value > best.value ? item : best;
      }).a;
    },
  };
}
export function tape(seed, days) {
  const rng = randomFrom(seed ^ 0x179ba566);
  return Array.from({ length: days }, () => [rng(), rng()]);
}
// Separate weather and hazard uniforms keep the exogenous wind matched across policies.
export function realize(row, [hazard, weather]) {
  const windChance = row.filter((b) => b.wind).reduce((s, b) => s + b.p, 0);
  const wind = Number(weather < windChance),
    chosen = row.filter((b) => b.wind === wind);
  const sum = chosen.reduce((s, b) => s + b.p, 0);
  return sampled(
    chosen.map((b) => ({ ...b, p: b.p / sum })),
    hazard,
  );
}
// A lower bound, not an adviser with access to future weather. Each edge is a
// legal successful transition. This accounts for equipment, loads and fuel.
export function fastestRoute(domain, initial) {
  const delivered = (id) => {
    const state = domain.decode(id);
    return domain.kind === "grid"
      ? state.box && state.pos === domain.map.camp
      : state.done === 3;
  };
  if (delivered(initial)) return [];
  const queue = [{ id: initial, steps: [] }];
  const seen = new Set([initial]);
  for (let i = 0; i < queue.length; i++) {
    const { id, steps } = queue[i];
    for (const action of domain.options(id)) {
      const next = domain
        .transitions(id, action, Math.max(1, domain.days - steps.length))
        .find((b) => !["slip", "lost", "delay"].includes(b.event)).next;
      if (seen.has(next)) continue;
      const path = [...steps, action];
      if (delivered(next)) return path;
      seen.add(next);
      queue.push({ id: next, steps: path });
    }
  }
  return null;
}
// The collector interacts with the simulator. The learner below takes only
// completed log records, dimensions and legal masks; it has no transition API.
function surveyor(d, rng, preferEquipment, firstContract) {
  const distCache = new Map();
  function landAction(s, legal) {
    const target = s.box
      ? d.map.camp
      : preferEquipment && !s.key
        ? d.map.cache
        : d.map.target;
    const k = target + cells * s.key;
    if (!distCache.has(k)) {
      const dist = new Int16Array(cells).fill(1000),
        queue = [target];
      dist[target] = 0;
      for (let j = 0; j < queue.length; j++) {
        const pos = queue[j];
        for (const a of d.options(gridId(pos, s.key, 0, 0))) {
          const n = pos + gridOffset[a];
          if (dist[n] > dist[pos] + 1) {
            dist[n] = dist[pos] + 1;
            queue.push(n);
          }
        }
      }
      distCache.set(k, dist);
    }
    const dist = distCache.get(k);
    return legal.reduce((best, a) =>
      dist[s.pos + gridOffset[a]] < dist[s.pos + gridOffset[best]] ? a : best,
    );
  }
  function seaAction(s, legal) {
    if (s.hold) {
      const port = d.contracts[s.hold - 1].to;
      if (legal.includes(port)) return port;
      if (legal.includes(4)) return 4;
    } else {
      const order = [firstContract, 1 - firstContract];
      for (const i of order) {
        if (s.done & (1 << i)) continue;
        if (legal.includes(5 + i)) return 5 + i;
        const port = d.contracts[i].from;
        if (legal.includes(port)) return port;
        if (legal.includes(4)) return 4;
      }
    }
    if (legal.includes(7)) return 7;
    return legal[0];
  }
  return (id, legal) => {
    if (rng() < 0.3) return legal[Math.floor(rng() * legal.length)];
    const s = d.decode(id);
    return d.kind === "grid" ? landAction(s, legal) : seaAction(s, legal);
  };
}

export function collectLog(d, seed, episodes = 1200) {
  const rng = randomFrom(seed ^ 0x65830afd),
    records = [];
  const phaseByDay = Array.from({ length: d.days + 1 }, (_, left) => {
    // Calendar day and posted deadlines are observed when the transition is logged.
    if (left === 1) return "terminal";
    return phaseAt(d, left);
  });
  const behaviors = [0, 1, 2, 3].map((i) =>
    surveyor(d, rng, Boolean(i & 1), (i >> 1) & 1),
  );
  for (let episode = 0; episode < episodes; episode++) {
    const weather = tape((seed + 0x180000 + 613 * episode) >>> 0, d.days);
    const behavior = behaviors[episode % behaviors.length];
    let id = d.initial;
    for (let left = d.days; left > 0; left--) {
      const a = behavior(id, d.options(id));
      const b = realize(d.transitions(id, a, left), weather[d.days - left]);
      const terminal = b.done || left === 1;
      const reward =
        b.reward + (left === 1 && !b.done ? d.terminal(b.next) : 0);
      records.push({ episode, id, left, a, next: b.next, reward, terminal });
      id = b.next;
      if (terminal) break;
    }
  }
  return { episodes, records, phaseByDay };
}

export function fitOffline({ days, nstates, na, legal }, log) {
  const byTime = Array.from({ length: days + 1 }, () => new Map()),
    byPhase = new Map();
  const avgReturn = new Float64Array(days + 1),
    returnCount = new Uint32Array(days + 1);
  function add(map, k, record) {
    let bucket = map.get(k);
    if (!bucket) {
      bucket = [];
      map.set(k, bucket);
    }
    bucket.push(record);
  }
  let future = 0;
  for (let i = log.records.length - 1; i >= 0; i--) {
    const t = log.records[i],
      k = t.id * na + t.a,
      phase = log.phaseByDay[t.left];
    if (!byPhase.has(phase)) byPhase.set(phase, new Map());
    add(byTime[t.left], k, t);
    add(byPhase.get(phase), k, t);
    future = t.reward + (t.terminal ? 0 : future);
    avgReturn[t.left] += future;
    returnCount[t.left]++;
  }
  const q = Array.from({ length: days + 1 }, () =>
    new Float64Array(nstates * na).fill(-Infinity),
  );
  const evidence = Array.from(
    { length: days + 1 },
    () => new Uint32Array(nstates * na),
  );
  const pooled = Array.from(
    { length: days + 1 },
    () => new Uint8Array(nstates * na),
  );
  let previous = new Float64Array(nstates);
  for (let left = 1; left <= days; left++) {
    const v = new Float64Array(nstates);
    const phaseRows = byPhase.get(log.phaseByDay[left]);
    for (let id = 0; id < nstates; id++) {
      let best = -Infinity;
      for (const a of legal[id]) {
        const k = id * na + a,
          sameDay = byTime[left].get(k);
        const useExact = (sameDay?.length ?? 0) >= 6;
        const samples = useExact ? sameDay : phaseRows?.get(k);
        if (!samples?.length) continue;
        let sum = 0;
        for (const t of samples)
          sum += t.reward + (t.terminal ? 0 : previous[t.next]);
        const value = sum / samples.length;
        q[left][k] = value;
        evidence[left][k] = samples.length;
        pooled[left][k] = Number(!useExact);
        best = Math.max(best, value);
      }
      // When no permitted action has evidence, use the historical residual return
      // at this horizon as the bootstrap prior. It never labels an unseen action.
      v[id] = Number.isFinite(best)
        ? best
        : avgReturn[left] / Math.max(1, returnCount[left]);
    }
    previous = v;
  }
  return {
    method: "offline",
    episodes: log.episodes,
    steps: log.records.length,
    scores(id, left) {
      return legal[id].map((a) => ({
        a,
        value: q[left][id * na + a],
        support: evidence[left][id * na + a],
        pooled: Boolean(pooled[left][id * na + a]),
      }));
    },
    act(id, left) {
      const options = this.scores(id, left);
      if (!options.length) throw Error("Нет доступных действий");
      // Unseen actions cannot beat an observed one. If all are unseen use first legal.
      return options.reduce((best, s) => (s.value > best.value ? s : best)).a;
    },
  };
}
export const playerName = "Ваш маршрут";
export class Expedition {
  constructor(route, seed = 42, scenario) {
    this.route = route;
    this.seed = seed >>> 0;
    this.domain =
      route === "grid"
        ? landDomain(this.seed, scenario)
        : seaDomain(this.seed, scenario);
    this.methods =
      route === "grid"
        ? ["exact", "offline", "schedule"]
        : ["exact", "contracts", "offline"];
    const d = this.domain;
    this.plans = this.methods.map((m) =>
      m === "offline"
        ? fitOffline(
            {
              days: d.days,
              nstates: d.nstates,
              na: d.na,
              legal: Array.from({ length: d.nstates }, (_, id) =>
                d.options(id),
              ),
            },
            collectLog(d, this.seed),
          )
        : solve(d, m),
    );
    this.reset();
  }
  reset() {
    this.state = this.domain.initial;
    this.left = this.domain.days;
    this.score = 0;
    this.history = [];
    this.done = false;
    this.random = tape(this.seed, this.left);
  }
  choose(a) {
    const { domain: d, state: id, left } = this;
    if (this.done || !d.options(id).includes(a)) return null;
    const scores = this.plans.map((p) => p.scores(id, left));
    const picks = this.plans.map((p) => p.act(id, left));
    const weather = this.random[d.days - left];
    const apply = (k) => realize(d.transitions(id, k, left), weather);
    const b = apply(a);
    const earned = b.reward + (left === 1 && !b.done ? d.terminal(b.next) : 0);
    const record = {
      id,
      left,
      a,
      b,
      earned,
      scores,
      picks,
      alternatives: picks.map(apply),
      totalBefore: this.score,
    };
    this.history.push(record);
    this.left--;
    this.score += earned;
    this.state = b.next;
    this.done = b.done || this.left === 0;
    return record;
  }
  rewind() {
    const h = this.history.pop();
    if (!h) return;
    this.state = h.id;
    this.left = h.left;
    this.score = h.totalBefore;
    this.done = false;
  }
  runPolicy(plan, seed) {
    const d = this.domain,
      rand = tape(seed, d.days);
    let id = d.initial,
      score = 0,
      steps = 0;
    for (let left = d.days; left > 0; left--) {
      const a = plan.act(id, left),
        b = realize(d.transitions(id, a, left), rand[d.days - left]);
      steps++;
      score += b.reward;
      id = b.next;
      if (b.done) return { score, success: true, steps };
    }
    score += d.terminal(id);
    const end = d.decode(id);
    return { score, success: d.kind === "horizon" && end.done === 3, steps };
  }
  benchmark(count = 32) {
    return this.plans.map((p) => {
      const runs = Array.from({ length: count }, (_, i) => {
        const weatherSeed = (this.seed + 0x10000 + 113 * i) >>> 0;
        const { score, success, steps } = this.runPolicy(p, weatherSeed);
        return {
          mapSeed: this.seed,
          weatherSeed,
          policy: p.method,
          gain: score,
          success,
          steps,
        };
      });
      return {
        method: p.method,
        runs,
        mean: runs.reduce((s, v) => s + v.gain, 0) / count,
        wins: runs.filter((v) => v.success).length,
        count,
        min: Math.min(...runs.map((v) => v.gain)),
        max: Math.max(...runs.map((v) => v.gain)),
      };
    });
  }
}

export function navigationStudyData(game, study) {
  const route = game.route;
  const fitted = game.plans.find((p) => p.method === "offline"),
    grid = route === "grid";
  return {
    schema: 1,
    mapSeed: game.seed,
    scenario: game.domain.scenario,
    horizon: game.domain.days,
    units: {
      gain: "баллы, сумма до конца эпизода",
      steps: grid ? "шаги" : "дни",
      success: grid
        ? "регистратор доставлен в лагерь"
        : "оба груза доставлены, включая позднюю доставку",
    },
    fitted: {
      algorithm: "табличный offline fitted Q",
      episodes: fitted.episodes,
      transitions: fitted.steps,
      seed: game.seed,
      trainingWeatherSeeds: "(mapSeed + 1572864 + 613 * episodeIndex) mod 2^32",
      behavior:
        "маршрутная эвристика, вероятность равномерного случайного разрешённого действия 0,30",
      pooling:
        "при n < 6 одинаковые состояние, действие, тарифы и фаза риска. Последний день отдельно.",
    },
    evaluation:
      "32 независимых потока на одной карте, погода спарена по номеру дня; каждая политика проходит эпизод самостоятельно",
    summary: study.map(({ runs, ...summary }) => summary),
    rows: study.flatMap((s) => s.runs),
  };
}
