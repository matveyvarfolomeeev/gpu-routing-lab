/** Numerical probe consumed by verify.py, separate from the published browser entry point. */
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [web, checkpoint, directory] = process.argv.slice(2);
const load = (name) => import(pathToFileURL(resolve(web, name)).href);
const { Decoder, tokenize } = await load("decoder.mjs");
const { defaults, generateGroup, prepareGroup, policyPass } = await load(
  "decoder-training.mjs",
);
const config = JSON.parse(
  readFileSync(join(checkpoint, "ru-decoder.json"), "utf8"),
);
const flat = new Float32Array(
  readFileSync(join(checkpoint, "ru-decoder.bin")).buffer,
);
const wasm = new WebAssembly.Module(readFileSync(join(web, "linear.wasm")));
const ratings = [5, 4, 1, 3];
const { prefix } = tokenize(
  new Decoder(config, flat),
  "Придумай историю про кота и маяк.",
);
const samples = generateGroup(new Decoder(config, flat, wasm), prefix, 123, 4);
const critic = Float32Array.from(
  { length: config.width + 1 },
  (_, i) => Math.sin(i) * 0.1,
);
const result = { prefix, samples, critic: [...critic], ratings, defaults };
for (const [backend, module] of [
  ["js", null],
  ["simd", wasm],
]) {
  const base = new Decoder(config, flat, module);
  const model = base.clone();
  // Move off the behavior policy to exercise the exact KL gradient and clipping.
  for (let i = 0; i < model.weights.length; i++)
    model.weights[i] += Math.sin(i * 31.12) * 0.0035;
  const head = model.tensors.readout;
  for (let i = 0; i < head.length; i++) head[i] *= 0.72;
  const group = prepareGroup(base, base, critic, prefix, samples, ratings);
  const features = model.forward(prefix, samples[0]);
  const check = {
    hidden: [...features.tape.hidden],
    selected: samples[0].map((id, i) => features.logProbs[i][id]),
  };
  for (const method of ["ppo", "grpo"]) {
    const grad = model.gradient();
    const pass = policyPass(model, group, method, defaults, grad);
    writeFileSync(join(directory, backend + "-" + method + ".bin"), grad.flat);
    check[method] = { score: pass.objective, clipped: pass.clipped };
  }
  result[backend] = check;
}
console.log(JSON.stringify(result));
