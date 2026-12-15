import { Decoder } from "./decoder.mjs?v=f6eaa61482c8";

// A fixed-size Float32 payload after a length-prefixed UTF-8 header.
// No executable code, prompts, sampled answers or ratings in this file.
const format = "rl-lab/transformer-1";
const hashBytes = 32;
const sha = async (data) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", data));
export async function fingerprint(data) {
  return Array.from(await sha(data), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export async function encodeCheckpoint(model, critic, round, method) {
  const header = new TextEncoder().encode(
    JSON.stringify({
      format,
      base: model.config.sha256,
      method,
      round,
    }),
  );
  const size = 4 + header.length + model.weights.byteLength + critic.byteLength;
  const bytes = new Uint8Array(size + hashBytes);
  new DataView(bytes.buffer).setUint32(0, header.length, true);
  bytes.set(header, 4);
  bytes.set(
    new Uint8Array(
      model.weights.buffer,
      model.weights.byteOffset,
      model.weights.byteLength,
    ),
    4 + header.length,
  );
  bytes.set(
    new Uint8Array(critic.buffer, critic.byteOffset, critic.byteLength),
    size - critic.byteLength,
  );
  bytes.set(await sha(bytes.subarray(0, size)), size);
  return bytes.buffer;
}

export async function decodeCheckpoint(base, buffer) {
  const { config } = base;
  const payload = (config.parameterCount + config.width + 1) * 4;
  if (
    !(buffer instanceof ArrayBuffer) ||
    buffer.byteLength < payload + 4 + hashBytes ||
    buffer.byteLength > payload + 1024 + 4 + hashBytes
  )
    throw Error(
      "Размер файла не соответствует модели. Нужен файл .rlm из этой лаборатории.",
    );
  const length = new DataView(buffer).getUint32(0, true);
  const end = buffer.byteLength - hashBytes;
  if (length + 4 + payload !== end) throw Error("Файл весов обрезан.");
  const digest = await sha(new Uint8Array(buffer, 0, end));
  if (!new Uint8Array(buffer, end).every((v, i) => v === digest[i]))
    throw Error("Контрольная сумма весов не совпала.");
  const info = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 4, length)),
  );
  if (
    info?.format !== format ||
    info.base !== config.sha256 ||
    !["ppo", "grpo"].includes(info.method) ||
    !Number.isSafeInteger(info.round) ||
    info.round < 1 ||
    info.round >= 1e7
  )
    throw Error("Эти веса относятся к другой версии модели.");
  const numbers = new Float32Array(buffer.slice(4 + length, end));
  if (!numbers.every((v) => Number.isFinite(v) && Math.abs(v) < 100))
    throw Error("В файле есть недопустимые параметры.");
  const weights = numbers.slice(0, config.parameterCount);
  return {
    model: new Decoder(config, weights, base.module),
    critic: numbers.slice(config.parameterCount),
    method: info.method,
    round: info.round,
    id: await fingerprint(buffer),
  };
}
