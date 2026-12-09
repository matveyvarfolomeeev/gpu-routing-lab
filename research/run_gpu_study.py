"""Run a paired GPU benchmark from the published simulator.zip (Python 3.12)."""

import argparse
import json
import os
from pathlib import Path
import sys
import tempfile
from zipfile import ZipFile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--bundle",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "simulator.zip",
    )
    parser.add_argument(
        "--mission", choices=("burst", "fanout", "rollout"), default="burst"
    )
    parser.add_argument(
        "--split", choices=("development", "holdout"), default="holdout"
    )
    parser.add_argument("--quiet", type=int, default=64)
    parser.add_argument("--busy", type=int, default=8)
    parser.add_argument("--threshold", type=float, default=0.35)
    parser.add_argument(
        "--notice",
        action="store_true",
        help="При уведомлении о выкладке перейти на короткий батч",
    )
    args = parser.parse_args()
    rule = dict(
        quiet=args.quiet, busy=args.busy, threshold=args.threshold, notice=args.notice
    )
    os.environ["GPUROUTING_ENGINE"] = "numpy"
    with tempfile.TemporaryDirectory() as temp:
        with ZipFile(args.bundle) as archive:
            archive.extractall(temp)
        sys.path.insert(0, temp)
        from gpurouting.lab.episode_game import benchmark

        data = benchmark(args.mission, rule, args.split)
        json.dump(
            {"format": "rl-laboratory/gpu-benchmark/1", "data": data},
            sys.stdout,
            allow_nan=False,
        )


if __name__ == "__main__":
    main()
