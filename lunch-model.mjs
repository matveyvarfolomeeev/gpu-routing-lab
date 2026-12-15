import { randomFrom } from "./environments.mjs?v=f6eaa61482c8";

export const prior = { home: [2, 3, 4], garden: [] };
export const menus = {
  first: { home: [5, 2, 3, 3], garden: [4, 5, 4, 4] },
  other: { home: [4, 3, 5, 4], garden: [1, 5, 5, 4] },
};

function average(samples) {
  if (!samples.length) return null;
  return samples.reduce((sum, n) => sum + n, 0) / samples.length;
}

// Each action fixes one day. The agent completes only the unspecified suffix.
export function lunches(menu, actions) {
  const history = { home: [...prior.home], garden: [] };
  const visits = [];
  let total = 0;
  let next = "home";
  for (let day = 0; day < menu.home.length; day++) {
    const cafe = actions[day] ?? next;
    const points = menu[cafe][day];
    history[cafe].push(points);
    total += points;
    const home = average(history.home);
    const garden = average(history.garden);
    next = garden !== null && garden > home ? "garden" : "home";
    visits.push({ cafe, points, total, next, home, garden });
  }
  return visits;
}

export function playLunches(menu, firstCafe) {
  return lunches(menu, [firstCafe]);
}

export function packetPoints(delivered, express) {
  return (delivered ? 5 : 0) - Number(express);
}

// Draw a full month even for a shorter experiment. Moving the horizon keeps
// the same potential observations on the same calendar days for both policies.
function month(random) {
  const gardenMean = random() < 0.5 ? 2 : 4;
  const score = (mean) => mean + Math.floor(3 * random()) - 1;
  return {
    home: Array.from({ length: 30 }, () => score(3)),
    garden: Array.from({ length: 30 }, () => score(gardenMean)),
  };
}

export function newMenu(seed) {
  const random = randomFrom(seed);
  for (let i = 0; i < 8; i++) random();
  const { home, garden } = month(random);
  return { home: home.slice(0, 4), garden: garden.slice(0, 4) };
}

export function lunchFork(menu, path, day) {
  const prefix = path.slice(0, day).map((visit) => visit.cafe);
  return ["home", "garden"].map((cafe) => {
    const visits = lunches(menu, [...prefix, cafe]);
    return { cafe, points: visits[day].points, total: visits.at(-1).total };
  });
}

export function lunchStudy(days, trials) {
  if (
    !Number.isInteger(days) ||
    days < 1 ||
    days > 30 ||
    !Number.isInteger(trials) ||
    trials < 0 ||
    trials > days
  )
    throw Error("Проверьте число дней и проб.");
  const seed = 42;
  const random = randomFrom(seed);
  const actions = Array(trials).fill("garden");
  const rows = [];
  let wins = 0,
    losses = 0,
    baseline = 0,
    agent = 0;
  for (let i = 0; i < 256; i++) {
    const menu = month(random);
    const control = menu.home.slice(0, days).reduce((a, b) => a + b, 0);
    const score = lunches(menu, actions)[days - 1].total;
    rows.push({ menu: i + 1, control, score });
    wins += Number(score > control);
    losses += Number(score < control);
    baseline += control;
    agent += score;
  }
  return {
    days,
    trials,
    seed,
    rows,
    wins,
    losses,
    ties: rows.length - wins - losses,
    controlMean: baseline / rows.length,
    agentMean: agent / rows.length,
  };
}
