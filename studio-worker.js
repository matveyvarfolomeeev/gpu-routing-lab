import { Decoder, tokenize, cumulative, sampleInterval } from "./decoder.mjs?v=f6eaa61482c8";
import { draws, generateGroup, tune } from "./decoder-training.mjs?v=f6eaa61482c8";
import {
  encodeCheckpoint,
  decodeCheckpoint,
  fingerprint,
} from "./decoder-checkpoint.mjs?v=f6eaa61482c8";

let base, current, previous, batch, experiment;

async function readFile(file) {
  const response = await fetch(new URL(file, import.meta.url));
  if (!response.ok)
    throw Error(
      "Не удалось получить файлы модели. Проверьте соединение и повторите.",
    );
  return response;
}

function status() {
  const { method, round, id } = current;
  return { method, round, id, canUndo: !!previous };
}

function initial() {
  return {
    model: base,
    critic: new Float32Array(base.config.width + 1),
    method: "base",
    round: 0,
    id: base.config.sha256,
  };
}

function use(state) {
  previous = current;
  current = state;
  batch = null;
  experiment = null;
  return status();
}

async function setup({ saved }) {
  const [config, buffer, wasm] = await Promise.all([
    readFile("./ru-decoder.json?v=f6eaa61482c8").then((r) => r.json()),
    readFile("./ru-decoder.bin?v=f6eaa61482c8").then((r) => r.arrayBuffer()),
    readFile("./linear.wasm?v=f6eaa61482c8")
      .then((r) => r.arrayBuffer())
      .then((bytes) => WebAssembly.compile(bytes))
      .catch(() => null),
  ]);
  if (
    config.format !== "rl-lab/decoder-1" ||
    buffer.byteLength !== 4 * config.parameterCount ||
    (await fingerprint(buffer)) !== config.sha256
  )
    throw Error("Файл модели не соответствует словарю. Обновите страницу.");
  base = new Decoder(config, new Float32Array(buffer), wasm);
  current = initial();
  let restoreError = "";
  if (saved) {
    try {
      current = await decodeCheckpoint(base, saved);
    } catch {
      restoreError = "Сохранённые веса не подходят. Открыта исходная модель.";
    }
  }
  return {
    config,
    backend: wasm ? "SIMD" : "JavaScript",
    state: status(),
    restoreError,
  };
}

function seedValue(value) {
  if (!Number.isInteger(value) || value < 0 || value > 2147483647)
    throw Error("Нужен целый seed от 0 до 2147483647.");
  return value;
}

function generate({ prompt, seed, size }) {
  const { prefix, unknown } = tokenize(base, prompt);
  const responses = generateGroup(current.model, prefix, seedValue(seed), size);
  batch = { prompt, seed, size, prefix, unknown, responses };
  experiment = null;
  return batch;
}

function compare({ prompt, seed }, models) {
  const { prefix, unknown } = tokenize(base, prompt);
  const tape = draws(seedValue(seed))();
  const actors = { before: current.model, ...models };
  const seen = new Map();
  const rows = {};
  for (const [name, actor] of Object.entries(actors)) {
    const tokens = actor.sample(prefix, tape);
    const key = tokens.join(".");
    if (!seen.has(key)) {
      const paths = {};
      for (const [source, model] of Object.entries(actors)) {
        const { logProbs } = model.forward(prefix, tokens);
        paths[source] = tokens.map((id, i) => Math.exp(logProbs[i][id]));
      }
      seen.set(key, { tokens, paths });
    }
    rows[name] = seen.get(key);
  }
  // Only here do the three generators share the same prefix. Subsequent
  // intervals would refer to different states and would confound the contrast.
  const at = rows.before.tokens.findIndex(
    (id, t) => rows.ppo.tokens[t] !== id || rows.grpo.tokens[t] !== id,
  );
  let fork = null;
  if (at !== -1) {
    const intervals = {};
    for (const [name, actor] of Object.entries(actors)) {
      const state = [...prefix, ...rows.before.tokens.slice(0, at)];
      const cache = actor.cache(state.length);
      for (const id of state) actor.append(cache, id);
      const scores = actor.logProbs(cache, state.length - 1);
      intervals[name] = sampleInterval(cumulative(scores), tape[at]);
    }
    fork = { at, draw: tape[at], intervals };
  }
  return { prompt, seed, unknown, rows, fork };
}

function alternatives({ path, index, evalPrompt }) {
  const prompt = evalPrompt || batch.prompt;
  const { prefix } = tokenize(base, prompt);
  const at = [...prefix, ...path.slice(0, index)];
  const chosen = path[index];
  const lists = {};
  const edges = {};
  const ids = new Set([chosen]);
  for (const [name, model] of Object.entries({
    before: current.model,
    ...experiment.models,
  })) {
    const tape = model.cache(at.length);
    for (const id of at) model.append(tape, id);
    const logs = model.logProbs(tape, at.length - 1);
    lists[name] = logs;
    if (evalPrompt) edges[name] = cumulative(logs);
    const order = Array.from(logs.keys()).sort((a, b) => logs[b] - logs[a]);
    order.slice(0, 3).forEach((id) => ids.add(id));
  }
  const options = [...ids]
    .map((id) => ({
      id,
      before: Math.exp(lists.before[id]),
      ppo: Math.exp(lists.ppo[id]),
      grpo: Math.exp(lists.grpo[id]),
    }))
    .sort((a, b) => b.before - a.before);
  return { options, edges };
}

async function handle(command, data, progress) {
  switch (command) {
    case "init":
      return setup(data);
    case "generate":
      return generate(data);
    case "train": {
      const result = tune(
        base,
        current.model,
        current.critic,
        batch,
        data.ratings,
        data.options,
        progress,
      );
      const preview = compare(
        { prompt: batch.prompt, seed: data.seed },
        result.models,
      );
      experiment = result;
      return { report: result.report, preview };
    }
    case "compare":
      return compare(data, experiment.models);
    case "alternatives":
      return alternatives(data);
    case "counter": {
      const { ratings, cfg } = experiment.report;
      const revised = ratings.slice();
      revised[data.index] = data.rating;
      const alt = tune(
        base,
        current.model,
        current.critic,
        batch,
        revised,
        cfg,
        progress,
      );
      const paths = {};
      for (const method of ["ppo", "grpo"])
        paths[method] = alt.report[method].final.rows.map((row) =>
          row.map((t) => t.p),
        );
      return { ...data, paths };
    }
    case "choose": {
      const { method } = data;
      if (!["ppo", "grpo"].includes(method))
        throw Error("Выберите версию модели.");
      return use({
        model: experiment.models[method],
        critic: experiment.nextCritic,
        method,
        round: current.round + 1,
        id: await fingerprint(await checkpoint(method)),
      });
    }
    case "undo": {
      if (!previous) throw Error("Нет предыдущей версии.");
      const restored = use(previous);
      previous = null;
      return { ...restored, canUndo: false };
    }
    case "reset":
      return use(initial());
    case "import":
      return use(await decodeCheckpoint(base, data.buffer));
    case "export":
      return checkpoint(data.method);
    default:
      throw Error("Неизвестная операция.");
  }
}

function checkpoint(method) {
  if (method === "current")
    return current.round
      ? encodeCheckpoint(
          current.model,
          current.critic,
          current.round,
          current.method,
        )
      : null;
  return encodeCheckpoint(
    experiment.models[method],
    experiment.nextCritic,
    current.round + 1,
    method,
  );
}

self.onmessage = async ({ data: { id, command, payload } }) => {
  try {
    const result = await handle(command, payload, (method, step) =>
      postMessage({ id, progress: { method, step } }),
    );
    postMessage({ id, result }, result instanceof ArrayBuffer ? [result] : []);
  } catch (error) {
    postMessage({ id, error: error.message });
  }
};
