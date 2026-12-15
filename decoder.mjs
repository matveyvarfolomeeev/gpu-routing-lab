// Word-level causal Transformer. Tensor storage matches tools/language/train.py.
// All parameters, including embeddings, attention and the readout, are trainable.
export const START = 1,
  ANSWER = 2,
  END = 3,
  UNKNOWN = 4;
const F = Float32Array;

// Build the same inverse-CDF lookup for generation and the interactive
// sampling diagram. Renormalise the small rounding error in Float32 log p.
export function cumulative(logs) {
  const edges = new Float64Array(logs.length);
  let total = 0;
  for (let i = END; i < logs.length; i++) {
    total += Math.exp(logs[i]);
    edges[i] = total;
  }
  for (let i = END; i < edges.length; i++) edges[i] /= total;
  return edges;
}

export function sampleInterval(edges, uniform) {
  // The range control can land on 1, just outside the RNG's [0,1).
  const u = Math.min(uniform, 1 - Number.EPSILON / 2);
  let lo = END,
    hi = edges.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (edges[mid] > u) hi = mid;
    else lo = mid + 1;
  }
  return { id: lo, left: edges[lo - 1], right: edges[lo] };
}

export function tokenize(model, prompt) {
  const words = prompt.toLowerCase().match(/[a-zа-яё]+|[0-9]+|[^\s]/gu) || [];
  const ids = words.map((word) => model.lookup.get(word) ?? UNKNOWN);
  const unknown = [...new Set(words.filter((_, i) => ids[i] === UNKNOWN))];
  if (!ids.length || ids.length > 22)
    throw Error("Введите от 1 до 22 токенов. Знаки препинания тоже считаются.");
  if (!ids.some((id) => id !== UNKNOWN && /[a-zа-яё]/.test(model.vocab[id])))
    throw Error(
      "Модель не узнала ни одного слова. Уточните тему или выберите пример.",
    );
  return { prefix: [START, ...ids, ANSWER], unknown, words };
}

export function textPieces(vocab, tokens) {
  let cap = true,
    space = false;
  return tokens.map((id) => {
    if (id === END) return "";
    const token = vocab[id];
    let word = token;
    if (["ppo", "grpo", "rl", "llm", "rlhf", "kl", "gpu"].includes(word))
      word = word.toUpperCase();
    else if (cap) word = word[0].toUpperCase() + word.slice(1);
    const gap = space && !/^[.,?!»-]$/.test(token);
    if (token !== "«") cap = /^[.?!]$/.test(token);
    space = token !== "«" && token !== "-";
    return (gap ? " " : "") + word;
  });
}

// Row-major weights [out, in]. A single row is also the incremental decoding step.
function linear(x, offset, w, width, y, start) {
  const end = w.length;
  for (let i = 0; i < end; i += width) {
    let v = 0;
    for (let j = 0; j < width; j++) v += x[offset + j] * w[i + j];
    y[start++] = v;
  }
}

// Accumulate both derivatives. dx can already contain the residual path.
function linearBack(x, offset, w, width, dy, start, dx, dw) {
  for (let i = 0; i < w.length; i += width) {
    const g = dy[start++];
    if (!g) continue;
    for (let j = 0; j < width; j++) {
      dx[offset + j] += g * w[i + j];
      dw[i + j] += g * x[offset + j];
    }
  }
}

// Only the two dense kernels run in WebAssembly. Both implementations share
// the same attention, objective, optimizer and little-endian checkpoint.
function simdKernels(module, weights, config) {
  const { width, hidden, vocab } = config;
  if (
    width % 8 ||
    hidden % 8 ||
    Math.max(width, hidden) > 1024 ||
    Math.max(width * 3, hidden, vocab.length) > 2048
  )
    throw Error("Размер слоя не поддерживается ядром SIMD.");
  const wasm = new WebAssembly.Instance(module).exports;
  const end = 16384 + 2 * weights.byteLength;
  wasm.memory.grow(Math.max(0, Math.ceil(end / 65536) - 1));
  const arena = new F(wasm.memory.buffer);
  const params = arena.subarray(4096, 4096 + weights.length);
  params.set(weights);
  return {
    weights: params,
    grad: arena.subarray(4096 + weights.length, 4096 + 2 * weights.length),
    linear(x, offset, w, width, y, start) {
      arena.set(x.subarray(offset, offset + width), 0);
      wasm.forward(w.byteOffset, w.byteOffset + w.byteLength, 4 * width);
      y.set(arena.subarray(2048, 2048 + w.length / width), start);
    },
    linearBack(x, offset, w, width, dy, start, dx, dw) {
      arena.set(x.subarray(offset, offset + width), 0);
      arena.set(dx.subarray(offset, offset + width), 1024);
      arena.set(dy.subarray(start, start + w.length / width), 2048);
      wasm.backward(
        w.byteOffset,
        w.byteOffset + w.byteLength,
        4 * width,
        dw.byteOffset,
      );
      dx.set(arena.subarray(1024, 1024 + width), offset);
    },
  };
}

function normalize(x, gain, out, p) {
  let squares = 0;
  for (let i = 0; i < gain.length; i++) squares += x[p + i] ** 2;
  const inv = 1 / Math.sqrt(squares / gain.length + 1e-5);
  for (let i = 0; i < gain.length; i++) out[p + i] = x[p + i] * inv * gain[i];
  return inv;
}

function normBack(x, gain, inv, dy, dx, dg, p) {
  let dot = 0;
  for (let i = 0; i < gain.length; i++) {
    dot += dy[p + i] * gain[i] * x[p + i];
    dg[i] += x[p + i] * inv * dy[p + i];
  }
  const scale = (dot * inv * inv) / gain.length;
  for (let i = 0; i < gain.length; i++)
    dx[p + i] += inv * (gain[i] * dy[p + i] - x[p + i] * scale);
}

const root = Math.sqrt(2 / Math.PI);
function geluTan(x) {
  return Math.tanh(root * (x + 0.044715 * x * x * x));
}

function geluSlope(x) {
  const t = geluTan(x);
  return 0.5 * (1 + t + x * (1 - t * t) * root * (1 + 3 * 0.044715 * x * x));
}

function tensors(config, flat) {
  const { width: d, hidden: h, context, vocab, layers } = config;
  let p = 0;
  const take = (n) => flat.subarray(p, (p += n));
  const word = take(vocab.length * d);
  const position = take(context * d);
  const blocks = Array.from({ length: layers }, () => ({
    pre: take(d),
    qkv: take(3 * d * d),
    out: take(d * d),
    post: take(d),
    up: take(h * d),
    down: take(d * h),
  }));
  const norm = take(d),
    readout = take(vocab.length * d);
  if (p !== flat.length)
    throw Error("Размер весов не соответствует архитектуре.");
  return { word, position, blocks, norm, readout };
}

export class Decoder {
  constructor(config, weights, module = null) {
    this.config = config;
    this.vocab = config.vocab;
    this.lookup = new Map(config.vocab.map((w, i) => [w, i]));
    this.module = module;
    this.ops = module
      ? simdKernels(module, weights, config)
      : { linear, linearBack, weights };
    this.weights = this.ops.weights;
    this.tensors = tensors(config, this.weights);
  }

  clone() {
    return new Decoder(
      this.config,
      this.module ? this.weights : this.weights.slice(),
      this.module,
    );
  }

  gradient() {
    const flat = this.ops.grad?.fill(0) ?? new F(this.weights.length);
    return { flat, ...tensors(this.config, flat) };
  }

  cache(capacity) {
    const { width: d, hidden: h, heads, layers } = this.config;
    if (capacity > this.config.context || capacity <= 0)
      throw Error("Слишком длинная последовательность для этой модели.");
    const matrix = () => new F(capacity * d);
    const blocks = Array.from({ length: layers }, () => ({
      pre: matrix(),
      s1: new F(capacity),
      qkv: new F(capacity * d * 3),
      attention: new F(capacity * heads * capacity),
      mixed: matrix(),
      residual: matrix(),
      post: matrix(),
      s2: new F(capacity),
      up: new F(capacity * h),
      activated: new F(capacity * h),
      out: matrix(),
    }));
    return {
      capacity,
      tokens: [],
      embedded: matrix(),
      blocks,
      inv: new F(capacity),
      hidden: matrix(),
    };
  }

  append(tape, token) {
    const { linear } = this.ops;
    const { width: d, hidden: h } = this.config;
    const t = tape.tokens.length,
      p = t * d;
    if (
      t >= tape.capacity ||
      !Number.isInteger(token) ||
      token < 0 ||
      token >= this.vocab.length
    )
      throw Error("Токен вне словаря или контекста.");
    tape.tokens.push(token);
    let x = tape.embedded;
    const w = this.tensors;
    for (let i = 0; i < d; i++)
      x[p + i] = w.word[token * d + i] + w.position[p + i];
    for (let l = 0; l < w.blocks.length; l++) {
      const layer = w.blocks[l],
        b = tape.blocks[l];
      b.s1[t] = normalize(x, layer.pre, b.pre, p);
      linear(b.pre, p, layer.qkv, d, b.qkv, p * 3);
      attentionForward(this.config, tape.capacity, b, t);
      linear(b.mixed, p, layer.out, d, b.residual, p);
      for (let i = 0; i < d; i++) b.residual[p + i] += x[p + i];
      b.s2[t] = normalize(b.residual, layer.post, b.post, p);
      linear(b.post, p, layer.up, d, b.up, t * h);
      for (let i = t * h; i < (t + 1) * h; i++)
        b.activated[i] = 0.5 * b.up[i] * (1 + geluTan(b.up[i]));
      linear(b.activated, t * h, layer.down, h, b.out, p);
      for (let i = 0; i < d; i++) b.out[p + i] += b.residual[p + i];
      x = b.out;
    }
    tape.inv[t] = normalize(x, w.norm, tape.hidden, p);
  }

  // At position t the next token is still unknown. Only text and EOS can be sampled.
  logProbs(tape, t, out = new F(this.vocab.length)) {
    const { linear } = this.ops;
    const d = this.config.width;
    linear(tape.hidden, t * d, this.tensors.readout, d, out, 0);
    out[0] = out[START] = out[ANSWER] = out[UNKNOWN] = -Infinity;
    let max = -Infinity;
    for (const score of out) if (score > max) max = score;
    let z = 0;
    for (let i = END; i < out.length; i++) z += Math.exp(out[i] - max);
    const normalizer = max + Math.log(z);
    for (let i = END; i < out.length; i++) out[i] -= normalizer;
    return out;
  }

  sample(prefix, draws) {
    const tape = this.cache(prefix.length + draws.length - 1);
    for (const token of prefix) this.append(tape, token);
    const tokens = [];
    for (let i = 0; i < draws.length; i++) {
      const scores = this.logProbs(tape, tape.tokens.length - 1);
      const { id: token } = sampleInterval(cumulative(scores), draws[i]);
      tokens.push(token);
      if (token === END) break;
      if (i < draws.length - 1) this.append(tape, token);
    }
    return tokens;
  }

  forward(prefix, tokens) {
    const tape = this.cache(prefix.length + tokens.length - 1);
    for (const id of prefix) this.append(tape, id);
    const logProbs = [];
    for (let i = 0; i < tokens.length; i++) {
      if (i) this.append(tape, tokens[i - 1]);
      logProbs.push(this.logProbs(tape, tape.tokens.length - 1));
    }
    return { tape, logProbs, start: prefix.length - 1 };
  }

  backward(pass, dLogits, grad) {
    const { linearBack } = this.ops;
    const { tape, start } = pass;
    const { width: d, hidden: h } = this.config;
    const w = this.tensors;
    const n = tape.tokens.length;
    const matrix = () => new F(n * d);
    const dh = matrix(),
      dx = matrix();
    for (let t = start; t < n; t++) {
      linearBack(
        tape.hidden,
        t * d,
        w.readout,
        d,
        dLogits[t - start],
        0,
        dh,
        grad.readout,
      );
      normBack(
        tape.blocks.at(-1).out,
        w.norm,
        tape.inv[t],
        dh,
        dx,
        grad.norm,
        t * d,
      );
    }
    // Process a whole layer before the preceding one: a later token contributes
    // to the keys/values of earlier tokens, including the prompt.
    for (let l = w.blocks.length - 1; l >= 0; l--) {
      const b = tape.blocks[l],
        layer = w.blocks[l],
        g = grad.blocks[l];
      const input = l ? tape.blocks[l - 1].out : tape.embedded;
      const dAct = new F(n * h),
        dPost = matrix(),
        dMix = matrix();
      const dQkv = new F(n * 3 * d),
        dPre = matrix();
      for (let t = 0; t < n; t++) {
        const p = t * d;
        linearBack(b.activated, t * h, layer.down, h, dx, p, dAct, g.down);
        for (let i = t * h; i < (t + 1) * h; i++) dAct[i] *= geluSlope(b.up[i]);
        linearBack(b.post, p, layer.up, d, dAct, t * h, dPost, g.up);
        normBack(b.residual, layer.post, b.s2[t], dPost, dx, g.post, p);
        linearBack(b.mixed, p, layer.out, d, dx, p, dMix, g.out);
        attentionBackward(this.config, tape.capacity, b, t, dMix, dQkv);
      }
      for (let t = 0; t < n; t++) {
        const p = t * d;
        linearBack(b.pre, p, layer.qkv, d, dQkv, p * 3, dPre, g.qkv);
        normBack(input, layer.pre, b.s1[t], dPre, dx, g.pre, p);
      }
    }
    for (let t = 0; t < n; t++) {
      const base = tape.tokens[t] * d;
      for (let j = 0; j < d; j++) {
        grad.word[base + j] += dx[t * d + j];
        grad.position[t * d + j] += dx[t * d + j];
      }
    }
  }
}

function attentionForward({ width: d, heads }, capacity, b, t) {
  const size = d / heads;
  const scale = 1 / Math.sqrt(size);
  const a = b.attention,
    qkv = b.qkv;
  for (let h = 0; h < heads; h++) {
    const row = (t * heads + h) * capacity,
      q = t * 3 * d + h * size;
    let max = -Infinity;
    for (let k = 0; k <= t; k++) {
      const key = k * 3 * d + d + h * size;
      let dot = 0;
      for (let j = 0; j < size; j++) dot += qkv[q + j] * qkv[key + j];
      a[row + k] = dot * scale;
      max = Math.max(a[row + k], max);
    }
    let sum = 0;
    for (let k = 0; k <= t; k++) {
      a[row + k] = Math.exp(a[row + k] - max);
      sum += a[row + k];
    }
    const p = t * d + h * size;
    for (let k = 0; k <= t; k++) {
      const value = k * 3 * d + 2 * d + h * size;
      a[row + k] /= sum;
      for (let j = 0; j < size; j++)
        b.mixed[p + j] += a[row + k] * qkv[value + j];
    }
  }
}

function attentionBackward({ width: d, heads }, capacity, b, t, dMix, dQkv) {
  const size = d / heads,
    scale = 1 / Math.sqrt(size);
  const qkv = b.qkv;
  for (let h = 0; h < heads; h++) {
    const row = (t * heads + h) * capacity,
      q = t * 3 * d + h * size,
      p = t * d + h * size;
    for (let k = 0; k <= t; k++) {
      const key = k * 3 * d + d + h * size,
        value = key + d;
      const weight = b.attention[row + k];
      // d softmax(logits)_k contracts with V[k] - the attention-weighted mean.
      let diff = 0;
      for (let j = 0; j < size; j++) {
        diff += dMix[p + j] * (qkv[value + j] - b.mixed[p + j]);
        dQkv[value + j] += weight * dMix[p + j];
      }
      const ds = diff * weight * scale;
      for (let j = 0; j < size; j++) {
        dQkv[q + j] += ds * qkv[key + j];
        dQkv[key + j] += ds * qkv[q + j];
      }
    }
  }
}
