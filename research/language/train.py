"""Train the small decoder on CPU and export the browser checkpoint.

Run from the repository root with Python 3.12, NumPy and PyTorch.
"""

import argparse
import hashlib
import json
import math
import random
import re
import time
from pathlib import Path

import torch
from torch import nn
from torch.nn import functional as F

from corpus import examples

PAD, START, ANSWER, END, UNKNOWN = range(5)
SPECIAL = ["<pad>", "<start>", "<answer>", "<end>", "<unk>"]
CONTEXT = 64
WIDTH = 96
HIDDEN = 224
HEADS = 4
LAYERS = 3
SEED = 7601


def split(text):
    return re.findall(r"[a-zа-яё]+|[0-9]+|[^\s]", text.lower())


def tokenize(vocab, text):
    return [vocab.get(word, UNKNOWN) for word in split(text)]


def assemble(pairs, vocab, noise=None):
    rng = random.Random(SEED)
    lengths = []
    data = torch.zeros(len(pairs), CONTEXT + 1, dtype=torch.long)
    for i, (prompt, answer) in enumerate(pairs):
        q = tokenize(vocab, prompt)
        if noise == "replace":
            q = [w if rng.random() > 0.045 else UNKNOWN for w in q]
        elif noise == "insert" and rng.random() < 0.22:
            # Simulate unfamiliar words without erasing the subject of the request.
            q.insert(rng.randint(0, len(q)), UNKNOWN)
        tokens = [START, *q, ANSWER, *tokenize(vocab, answer), END]
        assert len(tokens) <= CONTEXT + 1
        data[i, : len(tokens)] = torch.tensor(tokens)
        lengths.append(len(tokens))
    return data, lengths


class RMSNorm(nn.Module):
    def __init__(self):
        super().__init__()
        self.gain = nn.Parameter(torch.ones(WIDTH))

    def forward(self, x):
        return x * torch.rsqrt(x.square().mean(dim=-1, keepdim=True) + 1e-5) * self.gain


class Block(nn.Module):
    def __init__(self):
        super().__init__()
        self.pre = RMSNorm()
        self.qkv = nn.Linear(WIDTH, WIDTH * 3, bias=False)
        self.out = nn.Linear(WIDTH, WIDTH, bias=False)
        self.post = RMSNorm()
        self.up = nn.Linear(WIDTH, HIDDEN, bias=False)
        self.down = nn.Linear(HIDDEN, WIDTH, bias=False)

    def forward(self, x):
        batch, size, _ = x.shape
        q, k, v = (
            self.qkv(self.pre(x))
            .view(batch, size, 3, HEADS, WIDTH // HEADS)
            .permute(2, 0, 3, 1, 4)
        )
        attended = F.scaled_dot_product_attention(q, k, v, is_causal=True)
        x = x + self.out(attended.transpose(1, 2).reshape(batch, size, WIDTH))
        return x + self.down(F.gelu(self.up(self.post(x)), approximate="tanh"))


class Decoder(nn.Module):
    def __init__(self, vocabulary):
        super().__init__()
        self.word = nn.Embedding(vocabulary, WIDTH)
        self.position = nn.Embedding(CONTEXT, WIDTH)
        self.layers = nn.ModuleList(Block() for _ in range(LAYERS))
        self.norm = RMSNorm()
        self.readout = nn.Linear(WIDTH, vocabulary, bias=False)
        for parameter in self.parameters():
            if parameter.ndim == 2:
                nn.init.normal_(parameter, std=0.025)

    def features(self, tokens):
        x = self.word(tokens) + self.position.weight[: tokens.shape[1]]
        for layer in self.layers:
            x = layer(x)
        return self.norm(x)

    def forward(self, tokens):
        hidden = self.features(tokens)
        return self.readout(hidden), hidden


def loss_for(model, data):
    x, y = data[:, :-1], data[:, 1:]
    # The model is conditional: predict only generated text and its stop token.
    mask = (x == ANSWER).cumsum(dim=1).bool() & (y != PAD)
    scores = model.readout(model.features(x)[mask])
    return F.cross_entropy(scores, y[mask]), int(mask.sum())


@torch.no_grad()
def evaluate(model, data):
    total_loss = tokens = 0
    for part in data.split(32):
        loss, count = loss_for(model, part)
        total_loss += loss.item() * count
        tokens += count
    return total_loss / tokens


def export(model, vocab, out, info):
    out.mkdir(exist_ok=True, parents=True)
    data = b"".join(
        w.detach().numpy().astype("<f4").tobytes() for w in model.parameters()
    )
    manifest = {
        "format": "rl-lab/decoder-1",
        "vocab": list(vocab),
        "width": WIDTH,
        "hidden": HIDDEN,
        "layers": LAYERS,
        "heads": HEADS,
        "context": CONTEXT,
        "parameterCount": len(data) // 4,
        "sha256": hashlib.sha256(data).hexdigest(),
        "training": info,
    }
    for name, body in [
        ("ru-decoder.bin", data),
        (
            "ru-decoder.json",
            json.dumps(manifest, ensure_ascii=False, separators=(",", ":")).encode(),
        ),
    ]:
        temporary = out / (name + ".tmp")
        temporary.write_bytes(body)
        temporary.replace(out / name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--steps", type=int, default=9000)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--noise", choices=("insert", "replace"), default="insert")
    args = parser.parse_args()
    torch.manual_seed(SEED)
    torch.set_num_threads(args.threads)
    torch.set_num_interop_threads(1)
    pairs = list(dict.fromkeys(examples(65000, SEED)))
    tokens = sorted({word for pair in pairs for text in pair for word in split(text)})
    vocab = {token: i for i, token in enumerate(SPECIAL + tokens)}
    seen = set(pairs)
    test = [
        pair for pair in dict.fromkeys(examples(2500, SEED + 1)) if pair not in seen
    ][:512]
    data, lengths = assemble(pairs, vocab, args.noise)
    val_data, _ = assemble(test, vocab)
    model = Decoder(len(vocab))
    print(
        "vocabulary",
        len(vocab),
        "parameters",
        sum(p.numel() for p in model.parameters()),
        "pairs",
        len(pairs),
    )
    optimizer = torch.optim.AdamW(
        model.parameters(),
        lr=0.0025,
        betas=(0.9, 0.98),
        weight_decay=0.04,
        foreach=True,
    )
    begin = time.perf_counter()
    window = last = 0
    steps = args.steps
    count = 0
    minibatch = 24
    best = math.inf
    info = {
        "noise": args.noise,
        "seed": SEED,
        "examples": len(pairs),
        "validation": len(test),
        "batch": minibatch,
        "torch": str(torch.__version__),
        "threads": args.threads,
        "plannedSteps": steps,
    }
    lengths = torch.tensor(lengths)
    for step in range(1, steps + 1):
        ids = torch.randint(len(data), (minibatch,))
        batch = data[ids, : int(lengths[ids].max())]
        lr = (
            0.0025
            * min(step / 180, 1)
            * (0.18 + 0.82 * (math.cos(math.pi * step / steps) + 1) / 2)
        )
        optimizer.param_groups[0]["lr"] = lr
        optimizer.zero_grad(set_to_none=True)
        loss, n = loss_for(model, batch)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1)
        optimizer.step()
        window += loss.item()
        count += n
        if step % 500 == 0 or step in (1, 50, 200, steps):
            score = evaluate(model, val_data)
            print(
                f"{step} steps in {time.perf_counter() - begin:.1f}s, train {window / (step - last):.4f}, validation {score:.4f}, ppl {math.exp(score):.2f}"
            )
            window = 0
            last = step
            if score < best:
                best = score
                export(
                    model,
                    vocab,
                    args.out,
                    {**info, "steps": step, "tokens": count, "validationLoss": score},
                )


if __name__ == "__main__":
    main()
