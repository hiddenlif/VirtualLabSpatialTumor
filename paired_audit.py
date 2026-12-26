"""Replay the paired spatial error audit without third-party packages."""

import csv
import hashlib
import json
import math
import sys
from collections import defaultdict
from pathlib import Path
from random import Random
from statistics import fmean

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "reports/study-v1/reconstruction.csv"
TARGET = ROOT / "reports/paired-audit.json"
WEB = ROOT / "fieldguide/data.js"
METHODS = {"median", "spatial", "ridge"}
UNDEFINED = {("random", 10, "reg019_B", seed) for seed in (101, 107)}


def proximity_error(row):
    original = row["true_marker_high_access"]
    estimate = row["reconstructed_marker_high_access"]
    require(original is not None and 0 <= original <= 1, "invalid source fraction")
    if estimate is None:
        return None
    require(0 <= estimate <= 1, "invalid reconstruction fraction")
    return abs(estimate - original)


def require(ok, why):
    if not ok:
        raise ValueError(why)


def records():
    with SOURCE.open(encoding="utf8", newline="") as f:
        for row in csv.DictReader(f):
            for k, v in row.items():
                if k in ("region", "method", "pattern", "target", "model_sha256"):
                    continue
                row[k] = (
                    None
                    if not v
                    else int(v)
                    if k in ("patient", "seed", "hidden_cells")
                    else float(v)
                )
            yield row


def index(rows):
    paired = defaultdict(dict)
    for d in rows:
        key = tuple(d[k] for k in ("pattern", "patient", "region", "seed"))
        require(
            key[0] in ("random", "band") and key[3] in (101, 107, 113),
            "unexpected condition",
        )
        require(d["method"] not in paired[key], "duplicate method")
        require(math.isfinite(d["rmse_log1p"]) and d["rmse_log1p"] >= 0, "bad RMSE")
        require(d["method"] in METHODS, "unexpected method")
        require(d["hidden_cells"] > 0, "invalid mask size")
        actual = proximity_error(d)
        stored = d["access_absolute_error"]
        require(
            (actual is None) == (stored is None),
            "undefined fraction requires undefined error",
        )
        if actual is not None:
            require(abs(actual - stored) < 1e-10, "error differs from reported value")
        paired[key][d["method"]] = d
    require(len(paired) == 168, "incomplete grid")
    for key, group in paired.items():
        require(set(group) == METHODS, "missing method")
        undefined = {
            row["reconstructed_marker_high_access"] is None for row in group.values()
        }
        require(len(undefined) == 1, "partially undefined triplet")
        require((True in undefined) == (key in UNDEFINED), "unexpected missing pattern")
        require(
            len(
                {
                    (d["hidden_cells"], d["true_marker_high_access"])
                    for d in group.values()
                }
            )
            == 1,
            "different targets or mask sizes",
        )
    regions = json.loads((SOURCE.parent / "regions.json").read_text(encoding="utf8"))
    expected = {
        (mask, region["patient"], region["region"], seed)
        for region in regions
        if region["patient"] in (5, 10, 15, 20, 25, 30, 35)
        for mask in ("random", "band")
        for seed in (101, 107, 113)
    }
    require(set(paired) == expected, "region or person differs from reporting grid")
    return paired


def compare(values):
    rng = Random(81047)
    boot = sorted(fmean(rng.choices(values, k=len(values))) for _ in range(10000))
    loo = [fmean(values[:j] + values[j + 1 :]) for j in range(len(values))]
    return {
        "mean": fmean(values),
        "bootstrap": [boot[250], boot[9749]],
        "leave_one_out": [min(loo), max(loo)],
        "negative_people": sum(v < 0 for v in values),
    }


def validate_examples(pairs):
    for region, seed, hidden, start, end in (
        ("reg070_A", 101, 533, 71.4, 92.3),
        ("reg070_B", 113, 228, 46.7, 28.6),
    ):
        methods = pairs["band", 35, region, seed]
        for row in methods.values():
            require(
                row["hidden_cells"] == hidden
                and round(100 * row["true_marker_high_access"], 1) == start
                and round(100 * row["reconstructed_marker_high_access"], 1) == end,
                "retained example mismatch: " + region,
            )
    first = pairs["band", 35, "reg070_A", 101]
    ridge = first["ridge"]["rmse_log1p"]
    require(
        round(ridge, 3) == 2.044
        and all(ridge < first[m]["rmse_log1p"] for m in ("median", "spatial")),
        "retained intensity ranking changed",
    )
    require(
        all(round(100 * proximity_error(d), 1) == 20.9 for d in first.values()),
        "retained discrepancy changed",
    )


def run(rows):
    pairs = index(rows)
    validate_examples(pairs)
    totals = {}
    for pattern in ("band", "random"):
        for other in ("median", "spatial"):
            grouped = defaultdict(list)
            for (p, who, region, seed), g in sorted(pairs.items()):
                if p == pattern:
                    a, b = g["ridge"], g[other]
                    if (p, who, region, seed) in UNDEFINED:
                        diff = None
                    else:
                        diff = 100 * (proximity_error(a) - proximity_error(b))
                    grouped[who].append(
                        (a["rmse_log1p"] - b["rmse_log1p"], diff, region)
                    )
            require(all(len(v) == 12 for v in grouped.values()), "unbalanced person")

            def per_person(rows, j):
                regions = defaultdict(list)
                for row in rows:
                    if row[j] is not None:
                        regions[row[2]].append(row[j])
                require(len(regions) == 4, "unestimable region")
                return fmean(fmean(values) for values in regions.values())

            summary = [
                compare([per_person(val, j) for val in grouped.values()])
                for j in (0, 1)
            ]
            values = [
                row[:2]
                for person in grouped.values()
                for row in person
                if row[1] is not None
            ]
            totals[pattern + "_" + other] = {
                "channel": summary[0],
                "proximity_pp": summary[1],
                "discordant": sum(x < 0 and y > 0 for x, y in values),
                "better_intensity": sum(x < 0 for x, y in values),
                "pairs": len(values),
                "undefined": sum(len(records) for records in grouped.values())
                - len(values),
            }
    return {
        "source_sha256": hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
        "rows": len(rows),
        "contrasts": totals,
    }


def main():
    rows = list(records())
    receipt = json.loads((SOURCE.parent / "RUN.json").read_text(encoding="utf8"))
    for source in (SOURCE, SOURCE.parent / "regions.json"):
        require(
            hashlib.sha256(source.read_bytes()).hexdigest()
            == receipt["artifacts"][source.name],
            "source does not match historical receipt: " + source.name,
        )
    result = run(rows)
    files = {
        TARGET: json.dumps(result, sort_keys=True, indent=2) + "\n",
        WEB: "window.ROWS = "
        + json.dumps(rows, separators=(",", ":"), allow_nan=False)
        + ";\n",
    }
    for path, text in files.items():
        if sys.argv[1:] == ["--write"]:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(text.encode())
        else:
            require(path.read_text("utf8") == text, "replay mismatch: " + path.name)
    for k, d in result["contrasts"].items():
        print(
            k,
            d["discordant"],
            d["better_intensity"],
            round(d["channel"]["mean"], 4),
            round(d["proximity_pp"]["mean"], 4),
            *[round(x, 4) for x in d["proximity_pp"]["leave_one_out"]],
        )


if __name__ == "__main__":
    main()
