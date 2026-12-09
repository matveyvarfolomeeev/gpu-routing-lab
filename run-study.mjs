/** Reproduce the browser's paired policy experiments with Node, without a UI. */
import { Expedition, navigationStudyData } from "./nav-model.mjs?v=76096207f921";
import { batchStudy, pairedStudyData } from "./uncertainty-model.mjs?v=76096207f921";
import { missions } from "./experiment-record.mjs?v=76096207f921";
const [route, protocol, seedText] = process.argv.slice(2);
if (!["bandit", "drift", "grid", "horizon"].includes(route)) {
  console.error(
    "node run-study.mjs <bandit|drift|grid|horizon> [сценарий] [seed]. Для GPU используйте python research/run_gpu_study.py --help.",
  );
  process.exit(route === "--help" ? 0 : 2);
}
const menu = missions[route].scenarios,
  scenario = protocol ?? menu[0];
const contextual = ["bandit", "drift"].includes(route);
const seed = Number(seedText ?? (contextual ? 1000 : 42));
if (
  !menu.includes(scenario) ||
  !Number.isSafeInteger(seed) ||
  seed < 0 ||
  seed > 2 ** 31 - 33
) {
  console.error("Нужны сценарий " + menu.join(" / ") + " и допустимый seed.");
  process.exit(2);
}
let data;
if (contextual) {
  const study = batchStudy(route, scenario, seed);
  study.alternate = batchStudy(
    route,
    menu.find((s) => s !== scenario),
    seed,
  );
  data = pairedStudyData(route, study);
} else {
  const game = new Expedition(route, seed, scenario);
  data = navigationStudyData(game, game.benchmark());
}
console.log(
  JSON.stringify(
    { format: "rl-laboratory/paired-study/1", route, data },
    null,
    2,
  ),
);
