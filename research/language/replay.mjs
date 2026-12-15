/** Run a local RLM checkpoint or recompute a studio protocol without a browser. */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const { values } = parseArgs({
  options: {
    web: { type: "string", default: "." },
    model: { type: "string" },
    prompt: { type: "string" },
    seed: { type: "string", default: "42" },
    protocol: { type: "string" },
    help: { type: "boolean" },
  },
});
if (values.help || (!values.protocol && !values.prompt)) {
  console.error(
    'node replay.mjs --web <папка сайта> [--model веса.rlm] --prompt "Что такое награда?" [--seed 42]\n' +
      "node replay.mjs --web <папка сайта> [--model начальные-веса.rlm] --protocol опыт.json",
  );
  process.exit(values.help ? 0 : 2);
}
const web = (file) => import(pathToFileURL(resolve(values.web, file)).href);
const { Decoder, tokenize, textPieces } = await web("decoder.mjs");
const { fingerprint, decodeCheckpoint } = await web("decoder-checkpoint.mjs");
const { draws, generateGroup, tune } = await web("decoder-training.mjs");

function binary(file) {
  const b = readFileSync(file);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}
const protocol = values.protocol
  ? JSON.parse(readFileSync(values.protocol, "utf8"))
  : null;
if (
  protocol &&
  (protocol.route !== "transformer" || protocol.data?.version !== 1)
)
  throw Error("Нужен JSON из раздела «Своя модель».");
const data = protocol?.data;
const config = JSON.parse(
  readFileSync(join(values.web, "ru-decoder.json"), "utf8"),
);
const flat = binary(join(values.web, "ru-decoder.bin"));
if ((await fingerprint(flat)) !== config.sha256)
  throw Error("Контрольная сумма базовой модели не совпала.");
const kernel =
  data?.backend === "JavaScript"
    ? null
    : new WebAssembly.Module(binary(join(values.web, "linear.wasm")));
const base = new Decoder(config, new Float32Array(flat), kernel);
const start = values.model
  ? await decodeCheckpoint(base, binary(values.model))
  : {
      model: base,
      critic: new Float32Array(config.width + 1),
      id: config.sha256,
      round: 0,
    };

function sample(model, prompt, seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 2147483647)
    throw Error("Недопустимый seed.");
  const { prefix, unknown } = tokenize(model, prompt);
  const tokens = model.sample(prefix, draws(seed)());
  return {
    prompt,
    seed,
    unknown,
    tokens,
    text: textPieces(config.vocab, tokens).join(""),
  };
}

if (!data) {
  console.log(
    JSON.stringify(
      sample(start.model, values.prompt, Number(values.seed)),
      null,
      2,
    ),
  );
} else {
  if (data.base !== config.sha256 || data.start.id !== start.id)
    throw Error("Нужна та версия весов, с которой начат этот раунд.");
  const { prompt, seed, size } = data.batch;
  const { prefix } = tokenize(base, prompt);
  const responses = generateGroup(start.model, prefix, seed, size);
  if (JSON.stringify(responses) !== JSON.stringify(data.batch.responses))
    throw Error("Не удалось воспроизвести исходные ответы.");
  const { report, models } = tune(
    base,
    start.model,
    start.critic,
    { prefix, responses },
    data.training.ratings,
    data.training.cfg,
  );
  const summary = {
    round: start.round + 1,
    ratings: report.ratings,
    tokens: report.length,
  };
  for (const method of ["ppo", "grpo"]) {
    const { final, distance } = report[method];
    const expected = data.training[method].final.rows;
    const deltas = final.rows.flatMap((row, i) =>
      row.map((v, j) => Math.abs(v.p - expected[i][j].p)),
    );
    const maxError = Math.max(...deltas);
    if (!Number.isFinite(maxError) || maxError > 0.0001)
      throw Error("Расхождение итоговых вероятностей превышает допуск.");
    const output = sample(
      models[method],
      data.comparison.prompt,
      data.comparison.seed,
    );
    if (
      JSON.stringify(output.tokens) !==
      JSON.stringify(data.comparison.rows[method].tokens)
    )
      throw Error("Последовательность новых токенов не совпала.");
    summary[method] = {
      text: output.text,
      maxError,
      weightChangeL2: distance,
      kl: final.kl,
    };
  }
  console.log(JSON.stringify(summary, null, 2));
}
