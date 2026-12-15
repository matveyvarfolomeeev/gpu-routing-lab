import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  Decoder,
  cumulative,
  sampleInterval,
  tokenize,
  END,
  ANSWER,
  UNKNOWN,
  textPieces,
} from "../../decoder.mjs";
import {
  defaults,
  draws,
  generateGroup,
  prepareGroup,
  policyPass,
  tune,
} from "../../decoder-training.mjs";
import {
  decodeCheckpoint,
  encodeCheckpoint,
  fingerprint,
} from "../../decoder-checkpoint.mjs";

const read = (name) =>
  readFileSync(new URL("../../" + name, import.meta.url));
const config = JSON.parse(read("ru-decoder.json"));
const bytes = read("ru-decoder.bin");
const wasm = new WebAssembly.Module(read("linear.wasm"));
const make = (mod = wasm) =>
  new Decoder(
    config,
    new Float32Array(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    ),
    mod,
  );
const critic = new Float32Array(config.width + 1);
const prompt = "Что такое награда?";
const model = make();
const { prefix } = tokenize(model, prompt);
const responses = generateGroup(model, prefix, 42, 4);

test("downloaded checkpoint agrees with the manifest, changing the question alters the full distribution", async () => {
  assert.equal(bytes.length, config.parameterCount * 4);
  assert.equal(await fingerprint(bytes), config.sha256);
  const a = model.forward(prefix, [END]).logProbs[0];
  const b = model.forward(tokenize(model, "Однажды кот нашёл").prefix, [END])
    .logProbs[0];
  assert.ok(
    a.reduce((sum, v, i) => sum + Math.abs(Math.exp(v) - Math.exp(b[i])), 0) >
      0.5,
  );
  assert.ok(Math.abs(a.reduce((sum, v) => sum + Math.exp(v), 0) - 1) < 1e-5);
  assert.ok(a.filter(Number.isFinite).length > 1000);
  assert.equal(a[UNKNOWN], -Infinity);
  assert.equal(a[ANSWER], -Infinity);
  assert.deepEqual(tokenize(model, "Робот на луне xyz").unknown.slice(-1), [
    "xyz",
  ]);
  assert.throws(() => tokenize(model, " xyz... "));
  assert.throws(() => tokenize(model, "робот ".repeat(23)));
});

test("autoregressive generation is seeded, causal and stops exactly at EOS or the limit", () => {
  assert.deepEqual(generateGroup(model, prefix, 42, 4), responses);
  assert.ok(new Set(responses.map((t) => t.join("."))).size >= 2);
  assert.notDeepEqual(generateGroup(model, prefix, 43, 4), responses);
  assert.ok(responses.every((ids) => ids.length === 40 || ids.at(-1) === END));
  for (const ids of responses) {
    const tape = draws(42)();
    const actual = model.forward(prefix, ids).logProbs;
    const shorter = model.forward(prefix, ids.slice(0, 3)).logProbs;
    assert.deepEqual(shorter, actual.slice(0, 3));
    assert.deepEqual(
      model.sample(prefix, tape.slice(0, 3)),
      responses[0].slice(0, 3),
    );
  }
  assert.ok(textPieces(model.vocab, responses[0]).join("").length > 4);
});

test("all blocks receive gradients and the JS and SIMD implementations update the same parameters", () => {
  const base = make(null);
  const group = prepareGroup(
    base,
    base,
    critic,
    prefix,
    responses,
    [1, 5, 4, 2],
  );
  const a = base.gradient(),
    b = model.gradient();
  const native = policyPass(base, group, "ppo", defaults, a);
  const fast = policyPass(model, group, "ppo", defaults, b);
  assert.ok(Math.abs(native.objective - fast.objective) < 1e-5);
  for (const block of b.blocks)
    for (const vector of Object.values(block))
      assert.ok(vector.some((v) => Math.abs(v) > 1e-7));
  for (const key of ["word", "position", "norm", "readout"])
    assert.ok(b[key].some((v) => Math.abs(v) > 1e-7));
  const squared = a.flat.reduce((sum, x, i) => sum + (x - b.flat[i]) ** 2, 0);
  assert.ok(squared / a.flat.reduce((sum, x) => sum + x * x, 0) < 1e-7);
});

test("fine-tuning starts from identical weights, leaves parents intact and learns a future critic", async () => {
  const result = tune(
    model,
    model,
    critic,
    { prefix, responses },
    [2, 5, 4, 1],
    { epochs: 2 },
  );
  const { models, report, nextCritic } = result;
  assert.ok(nextCritic.some((v) => Math.abs(v) > 1e-5));
  assert.ok(critic.every((v) => v === 0));
  for (const method of ["ppo", "grpo"]) {
    assert.ok(report[method].distance > 0);
    assert.ok(report[method].passes[0].rows.flat().every((t) => t.ratio === 1));
    const newPath = models[method].forward(prefix, responses[0]);
    assert.ok(
      report[method].final.rows[0].every(
        (t, i) =>
          Math.abs(t.p - Math.exp(newPath.logProbs[i][responses[0][i]])) < 1e-6,
      ),
    );
    const file = await encodeCheckpoint(models[method], nextCritic, 1, method);
    const restored = await decodeCheckpoint(model, file);
    assert.deepEqual(restored.model.weights, models[method].weights);
    assert.deepEqual(restored.critic, nextCritic);
    new Uint8Array(file)[1000] ^= 1;
    await assert.rejects(decodeCheckpoint(model, file));
    await assert.rejects(decodeCheckpoint(model, file.slice(1, 100)));
  }
  assert.notDeepEqual(models.ppo.weights, models.grpo.weights);
  assert.equal(await fingerprint(model.weights), config.sha256);
  const follow = prepareGroup(
    model,
    models.ppo,
    nextCritic,
    prefix,
    responses,
    [2, 5, 4, 1],
  );
  assert.ok(
    follow.rows.flatMap((r) => r.forecasts).some((v) => Math.abs(v) > 1e-4),
  );
});

test("neutral ratings leave both actors unchanged at the reference; identical high ratings give no GRPO advantage", () => {
  const neutral = tune(
    model,
    model,
    critic,
    { prefix, responses },
    [3, 3, 3, 3],
    { epochs: 1 },
  );
  assert.equal(neutral.report.ppo.distance, 0);
  assert.equal(neutral.report.grpo.distance, 0);
  const ties = tune(model, model, critic, { prefix, responses }, [5, 5, 5, 5], {
    epochs: 1,
  });
  assert.equal(ties.report.grpo.distance, 0);
  assert.ok(ties.report.ppo.distance > 0);
  for (const invalid of [
    [1, 2],
    [1, 2, 3, null],
    [1, 2, 3, 7],
  ])
    assert.throws(() =>
      tune(model, model, critic, { prefix, responses }, invalid),
    );
});

test("sampling uses the displayed intervals including boundaries and masked tokens", () => {
  const edges = cumulative(
    Float32Array.from([
      -Infinity,
      -Infinity,
      -Infinity,
      0,
      -Infinity,
      0,
      Math.log(2),
    ]),
  );
  const a = sampleInterval(edges, 0);
  assert.equal(a.id, END);
  assert.ok(Math.abs(a.right - 0.25) < 1e-7);
  assert.equal(sampleInterval(edges, a.right).id, 5);
  assert.equal(sampleInterval(edges, 1).id, 6);
  assert.equal(edges.at(-1), 1);
  const model = make();
  const { prefix } = tokenize(model, "Как работает PPO?");
  const tape = draws(42)();
  const path = model.sample(prefix, tape);
  const { logProbs } = model.forward(prefix, path);
  path.forEach((id, t) => {
    const choice = sampleInterval(cumulative(logProbs[t]), tape[t]);
    assert.equal(choice.id, id);
    assert.ok(choice.left <= tape[t] && tape[t] < choice.right);
    assert.ok(
      Math.abs(choice.right - choice.left - Math.exp(logProbs[t][id])) < 1e-6,
    );
  });
});
