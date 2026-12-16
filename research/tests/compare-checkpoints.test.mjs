import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Decoder, tokenize } from "../../decoder.mjs";
import { draws, generateGroup, tune } from "../../decoder-training.mjs";
import { encodeCheckpoint, fingerprint } from "../../decoder-checkpoint.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const cli = join(root, "research/language/replay.mjs");
const folder = mkdtempSync(join(tmpdir(), "rlm compare "));
after(() => rmSync(folder, { recursive: true, force: true }));

function run(...args) {
  const result = spawnSync(process.execPath, [cli, "--web", root, ...args], {
    cwd: folder,
    encoding: "utf8",
    timeout: 20_000,
  });
  if (result.error) throw result.error;
  return result;
}

function readReport(...args) {
  const result = run(...args);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

const prompt = "Что такое награда?";
const config = JSON.parse(readFileSync(join(root, "ru-decoder.json"), "utf8"));
const weights = readFileSync(join(root, "ru-decoder.bin"));
const model = new Decoder(
  config,
  new Float32Array(weights.buffer, weights.byteOffset, weights.length / 4),
  new WebAssembly.Module(readFileSync(join(root, "linear.wasm"))),
);
const { prefix } = tokenize(model, prompt);
const { models, nextCritic } = tune(
  model,
  model,
  new Float32Array(config.width + 1),
  { prefix, responses: generateGroup(model, prefix, 42, 4) },
  [2, 5, 4, 1],
  { epochs: 2 },
);
async function savePolicy(method) {
  const file = join(folder, `policy ${method}.rlm`);
  const bytes = await encodeCheckpoint(models[method], nextCritic, 1, method);
  writeFileSync(file, new Uint8Array(bytes));
  return file;
}

const ppo = await savePolicy("ppo");
const grpo = await savePolicy("grpo");

test("paired replay matches individual samples and locates the first different token", async () => {
  const args = ["--prompt", prompt, "--seed", "7"];
  const report = readReport(...args, "--model", ppo, "--compare", grpo);
  assert.equal(report.prompt, prompt);
  assert.equal(report.seed, 7);
  const tape = draws(7)();
  for (const [side, file, method] of [
    ["left", ppo, "ppo"],
    ["right", grpo, "grpo"],
  ]) {
    const single = readReport(...args, "--model", file);
    const row = report.rows[side];
    assert.deepEqual(row.tokens, single.tokens);
    assert.equal(row.text, single.text);
    assert.equal(row.method, method);
    assert.equal(row.round, 1);
    assert.equal(row.id, await fingerprint(readFileSync(file)));
  }
  const { left, right } = report.rows;
  const at = left.tokens.findIndex((id, i) => id !== right.tokens[i]);
  assert.ok(at >= 0, "test checkpoints should generate different paths");
  assert.equal(report.fork.at, at);
  assert.equal(report.fork.draw, tape[at]);
  for (const side of ["left", "right"]) {
    const row = report.rows[side];
    const interval = report.fork.intervals[side];
    assert.equal(interval.id, row.tokens[at]);
    assert.ok(interval.left <= tape[at] && tape[at] < interval.right);
    const scores = models[row.method].forward(prefix, row.tokens).logProbs[at];
    const probability = Math.exp(scores[interval.id]);
    assert.ok(Math.abs(interval.right - interval.left - probability) < 1e-6);
  }
});

test("the base model can be compared with a checkpoint, even for seed zero", () => {
  const args = ["--prompt", prompt, "--seed", "0"];
  const paired = readReport(...args, "--compare", grpo);
  const plain = readReport(...args);
  assert.deepEqual(paired.rows.left.tokens, plain.tokens);
  assert.equal(paired.rows.left.method, "base");
  assert.equal(paired.rows.left.round, 0);
  assert.equal(paired.rows.left.id, config.sha256);
  assert.equal(paired.seed, 0);
  const same = readReport(...args, "--model", ppo, "--compare", ppo);
  assert.equal(same.fork, null);
  const differentWeights = readReport(...args, "--model", ppo, "--compare", grpo);
  assert.deepEqual(differentWeights.rows.left.tokens, differentWeights.rows.right.tokens);
  assert.equal(differentWeights.fork, null);
});

test("paired replay rejects damaged weights and ambiguous inputs", () => {
  const broken = join(folder, "damaged.rlm");
  const data = readFileSync(grpo);
  data[500] ^= 1;
  writeFileSync(broken, data);
  for (const args of [
    ["--prompt", prompt, "--compare", broken],
    ["--prompt", prompt, "--compare", ppo, "--seed", "-1"],
    ["--compare", ppo],
    ["--prompt", prompt, "--compare", ppo, "--protocol", "missing.json"],
  ]) {
    const result = run(...args);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, "");
  }
});
