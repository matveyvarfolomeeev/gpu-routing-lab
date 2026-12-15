"""Cross-check browser kernels and both full policy gradients with PyTorch."""

import argparse
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

import numpy as np
import torch

from train import Decoder, WIDTH, END, UNKNOWN


def read_weights(model, path):
    flat = torch.tensor(np.fromfile(path, dtype="<f4"))
    torch.nn.utils.vector_to_parameters(flat, model.parameters())
    return model


def objective(method, base, current, data):
    ids, samples, ratings = data["prefix"], data["samples"], data["ratings"]
    cfg = data["defaults"]
    rewards = (torch.tensor(ratings, dtype=torch.float32) - 3) / 2
    critic = torch.tensor(data["critic"])
    total = sum(len(response) for response in samples)
    value = torch.tensor(0.0)
    clipped = 0
    for i, sequence in enumerate(samples):
        x = torch.tensor([ids + sequence[:-1]])
        y = torch.tensor([id - (3 if id == END else 4) for id in sequence])
        s = len(ids) - 1
        logs, hidden = current(x)
        keep = [END, *range(UNKNOWN + 1, logs.shape[-1])]
        lp = logs[0, s:, keep].log_softmax(-1)
        with torch.no_grad():
            previous, old_hidden = base(x)
            old = previous[0, s:, keep].log_softmax(-1)
            if method == "ppo":
                estimate = old_hidden[0, s:] @ critic[:-1] / WIDTH**0.5 + critic[-1]
                advantage = rewards[i] - estimate
                weight = 1 / total
            else:
                advantage = (rewards[i] - rewards.mean()) / rewards.std(correction=0)
                weight = 1 / (len(samples) * len(sequence))
        kl = (lp.exp() * (lp - old)).sum(-1)
        ratio = (lp - old).gather(1, y[:, None]).squeeze(1).exp()
        raw = ratio * advantage
        bound = ratio.clamp(1 - cfg["epsilon"], 1 + cfg["epsilon"]) * advantage
        clipped += int((raw > bound).sum())
        value = value + weight * (torch.minimum(raw, bound) - cfg["beta"] * kl).sum()
        if i == 0:
            hidden_first = hidden.detach().flatten().numpy()
            selected = lp.gather(1, y[:, None]).detach().flatten().numpy()
    current.zero_grad(set_to_none=True)
    value.backward()
    grad = torch.cat([p.grad.flatten() for p in current.parameters()]).numpy()
    return float(value.detach()), clipped, grad, hidden_first, selected


def verify(web, checkpoint, directory):
    data = json.loads(
        subprocess.check_output(
            [
                "node",
                str(Path(__file__).with_name("probe.mjs")),
                str(web),
                str(checkpoint),
                str(directory),
            ]
        )
    )
    torch.set_num_threads(2)
    manifest = json.loads((checkpoint / "ru-decoder.json").read_text(encoding="utf-8"))
    n = len(manifest["vocab"])
    base = read_weights(Decoder(n), checkpoint / "ru-decoder.bin").eval()
    current = read_weights(Decoder(n), checkpoint / "ru-decoder.bin").eval()
    shift = (
        torch.arange(manifest["parameterCount"], dtype=torch.float64) * 31.12
    ).sin() * 0.0035
    flat = torch.nn.utils.parameters_to_vector(current.parameters()).detach()
    torch.nn.utils.vector_to_parameters((flat + shift).float(), current.parameters())
    with torch.no_grad():
        current.readout.weight.mul_(0.72)
    for method in ["ppo", "grpo"]:
        value, clipped, grad, hidden, selected = objective(method, base, current, data)
        for backend in ["js", "simd"]:
            result = data[backend]
            browser = np.fromfile(directory / f"{backend}-{method}.bin", dtype="<f4")
            relative = np.linalg.norm(grad - browser) / np.linalg.norm(grad)
            print(
                backend,
                method,
                "relative gradient error",
                relative,
                "clipped",
                clipped,
                "max logp error",
                np.abs(selected - np.array(result["selected"])).max(),
            )
            np.testing.assert_allclose(result["hidden"], hidden, atol=2e-4, rtol=2e-4)
            np.testing.assert_allclose(result["selected"], selected, atol=2e-4)
            assert result[method]["clipped"] == clipped and clipped > 0
            assert abs(result[method]["score"] - value) < 1e-5
            assert relative < 3e-4


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--web", type=Path, default=Path("gpurouting/lab/web"))
    parser.add_argument("--checkpoint", type=Path)
    args = parser.parse_args()
    with TemporaryDirectory() as work:
        verify(args.web, args.checkpoint or args.web, Path(work))
