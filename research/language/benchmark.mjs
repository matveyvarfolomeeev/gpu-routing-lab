/** Fixed smoke benchmark of name retention and diversity. No semantic quality claim. */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
const [folder = "gpurouting/lab/web", checkpoint = folder] =
  process.argv.slice(2);
const web = (name) => import(pathToFileURL(resolve(folder, name)).href);
const { Decoder, END, tokenize } = await web("decoder.mjs");
const { generateGroup } = await web("decoder-training.mjs");
const config = JSON.parse(
  readFileSync(join(checkpoint, "ru-decoder.json"), "utf8"),
);
const weights = readFileSync(join(checkpoint, "ru-decoder.bin"));
const wasm = new WebAssembly.Module(readFileSync(join(folder, "linear.wasm")));
const model = new Decoder(
  config,
  new Float32Array(weights.buffer, weights.byteOffset, weights.length / 4),
  wasm,
);
const cases = [
  ["Придумай историю про робота и маяк.", "робот"],
  ["Сочини историю про кота и сад.", "кот"],
  ["Придумай короткую сказку про белку и лес.", "белка"],
  ["Напиши рассказ про капитана и море.", "капитан"],
  ["Расскажи сказку про девочку и город.", "девочка"],
  ["Придумай историю про сову и космос.", "сова"],
];
const rows = [];
for (const [prompt, actor] of cases) {
  const { prefix, unknown } = tokenize(model, prompt);
  if (unknown.length) throw Error(prompt);
  const responses = Array.from({ length: 16 }, (_, i) =>
    generateGroup(model, prefix, 42 + 104729 * i, 4),
  ).flat();
  rows.push({
    prompt,
    count: responses.length,
    named: responses.filter((r) => r.includes(model.lookup.get(actor))).length,
    finished: responses.filter((r) => r.at(-1) === END).length,
    unique: new Set(responses.map((r) => r.join("."))).size,
  });
}
const total = Object.fromEntries(
  ["count", "named", "finished", "unique"].map((key) => [
    key,
    rows.reduce((s, r) => s + r[key], 0),
  ]),
);
console.log(
  JSON.stringify({ checkpoint: config.sha256, total, rows }, null, 2),
);
