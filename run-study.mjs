/** Reproduce the browser's paired policy experiments with Node, without a UI. */
import { Expedition, navigationStudyData } from "./nav-model.mjs?v=7034fe93f325";
import { batchStudy, pairedStudyData } from "./uncertainty-model.mjs?v=7034fe93f325";
import { missions } from "./experiment-record.mjs?v=7034fe93f325";
import { answers, replicate, train } from "./language-model.mjs?v=7034fe93f325";
import { lunchStudy } from "./lunch-model.mjs?v=7034fe93f325";

const [route, protocol, seedText, count] = process.argv.slice(2);
if (!["bandit", "drift", "grid", "horizon", "llm", "cafes"].includes(route)) {
  console.error(
    "node run-study.mjs <bandit|drift|grid|horizon> [сценарий] [seed]\n" +
      "node run-study.mjs llm [human|check|length] [seed] [групп]\n" +
      "node run-study.mjs cafes [дней] [проб]\n" +
      "Для GPU используйте python research/run_gpu_study.py --help.",
  );
  process.exit(route === "--help" ? 0 : 2);
}

function runStudy() {
  if (route === "cafes")
    return lunchStudy(Number(protocol ?? 4), Number(seedText ?? 1));
  if (route === "llm") {
    const votes = [0, 0, 1];
    const rounds = Number(count ?? 10);
    const settings = {
      source: protocol ?? "human",
      seed: Number(seedText ?? 42),
    };
    return {
      answers,
      ppo: train("ppo", votes, rounds, settings),
      grpo: train("grpo", votes, rounds, settings),
      replications: replicate(votes, rounds, settings),
    };
  }
  const menu = missions[route].scenarios;
  const scenario = protocol ?? menu[0];
  const contextual = ["bandit", "drift"].includes(route);
  const seed = Number(seedText ?? (contextual ? 1000 : 42));
  if (
    !menu.includes(scenario) ||
    !Number.isSafeInteger(seed) ||
    seed < 0 ||
    seed > 2 ** 31 - 33
  )
    throw Error("Нужны сценарий " + menu.join(" / ") + " и допустимый seed.");
  if (!contextual) {
    const game = new Expedition(route, seed, scenario);
    return navigationStudyData(game, game.benchmark());
  }
  const study = batchStudy(route, scenario, seed);
  study.alternate = batchStudy(
    route,
    menu.find((s) => s !== scenario),
    seed,
  );
  return pairedStudyData(route, study);
}

let data;
try {
  data = runStudy();
} catch (error) {
  console.error(error.message);
  process.exit(2);
}
console.log(
  JSON.stringify(
    { format: "rl-laboratory/paired-study/1", route, data },
    null,
    2,
  ),
);
