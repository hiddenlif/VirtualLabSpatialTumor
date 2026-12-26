"""Independent count and weighting checks against the original CSV."""

import csv
import json
import unittest
from itertools import product
from random import Random
from statistics import mean

from paired_audit import SOURCE, TARGET, index, records, run


class PairedEvidence(unittest.TestCase):
    def test_partial_availability_is_never_complete(self):
        for method in ("ridge", "median", "spatial"):
            for number in (1, 2):
                rows = list(records())
                group = [
                    r
                    for r in rows
                    if r["region"] == "reg019_B"
                    and r["seed"] == 101
                    and r["pattern"] == "random"
                    and r["method"] != method
                ]
                for row in group[:number]:
                    row["reconstructed_marker_high_access"] = row[
                        "true_marker_high_access"
                    ]
                    row["access_absolute_error"] = 0.0
                with (
                    self.subTest(method=method, defined=number),
                    self.assertRaisesRegex(ValueError, "partially undefined"),
                ):
                    index(rows)

    def test_identical_counts_at_wrong_missing_keys(self):
        rows = list(records())
        for row in rows:
            if row["region"] == "reg019_B" and row["pattern"] == "random":
                if row["seed"] == 101:
                    row["reconstructed_marker_high_access"] = row[
                        "true_marker_high_access"
                    ]
                    row["access_absolute_error"] = 0.0
                elif row["seed"] == 113:
                    row["reconstructed_marker_high_access"] = None
                    row["access_absolute_error"] = None
        with self.assertRaisesRegex(ValueError, "missing pattern"):
            index(rows)

    def test_region_swap_preserving_totals(self):
        rows = list(records())
        for row in rows:
            if row["seed"] == 113 and row["region"] in ("reg009_A", "reg019_A"):
                row["patient"] = 15 - row["patient"]
        with self.assertRaisesRegex(ValueError, "reporting grid"):
            index(rows)

    def test_both_examples_use_all_three_methods(self):
        for region, seed in (("reg070_A", 101), ("reg070_B", 113)):
            rows = list(records())
            row = next(
                r
                for r in rows
                if r["region"] == region
                and r["seed"] == seed
                and r["pattern"] == "band"
                and r["method"] == "median"
            )
            # Reflect the estimate around truth. The absolute error remains identical.
            row["reconstructed_marker_high_access"] = (
                2 * row["true_marker_high_access"]
                - row["reconstructed_marker_high_access"]
            )
            with self.assertRaisesRegex(ValueError, "retained example"):
                run(rows)

    def test_retained_rmse_order(self):
        rows = list(records())
        row = next(
            r
            for r in rows
            if r["region"] == "reg070_A"
            and r["seed"] == 101
            and r["pattern"] == "band"
            and r["method"] == "spatial"
        )
        row["rmse_log1p"] = 1.9
        with self.assertRaisesRegex(ValueError, "intensity ranking"):
            run(rows)

    def test_accepted_rounding_drift_cannot_turn_ties_into_discordance(self):
        rows = list(records())
        before = run(rows)
        for row in rows:
            if row["method"] == "ridge" and row["access_absolute_error"] is not None:
                row["access_absolute_error"] += 1e-12
        self.assertEqual(run(list(reversed(rows))), before)

    def test_rebuild_four_contrasts_without_stored_errors(self):
        with SOURCE.open(encoding="utf8", newline="") as stream:
            data = list(csv.DictReader(stream))
        saved = json.loads(TARGET.read_text())["contrasts"]
        people = sorted({int(r["patient"]) for r in data})
        for pattern, other in product(("band", "random"), ("median", "spatial")):
            results = saved[pattern + "_" + other]
            table = {
                (d["region"], d["seed"], d["method"]): d
                for d in data
                if d["pattern"] == pattern
            }
            per_person = []
            valid = lower = contrary = 0
            for person in people:
                regions = sorted(
                    {r["region"] for r in data if int(r["patient"]) == person}
                )
                region_values = []
                for region in regions:
                    channel = []
                    proximity = []
                    for seed in ("101", "107", "113"):
                        a, b = (table[region, seed, m] for m in ("ridge", other))
                        channel.append(float(a["rmse_log1p"]) - float(b["rmse_log1p"]))
                        if not a["reconstructed_marker_high_access"]:
                            continue
                        original = float(a["true_marker_high_access"])
                        ridge = abs(
                            float(a["reconstructed_marker_high_access"]) - original
                        )
                        alternative = abs(
                            float(b["reconstructed_marker_high_access"]) - original
                        )
                        proximity.append(100 * (ridge - alternative))
                        valid += 1
                        lower += channel[-1] < 0
                        contrary += channel[-1] < 0 and ridge > alternative
                    region_values.append((mean(channel), mean(proximity)))
                per_person.append(
                    tuple(mean(column) for column in zip(*region_values, strict=True))
                )
            self.assertEqual(
                (valid, lower, contrary),
                tuple(
                    results[key] for key in ("pairs", "better_intensity", "discordant")
                ),
            )
            for column, metric in zip(
                zip(*per_person, strict=True), ("channel", "proximity_pp"), strict=True
            ):
                self.assertAlmostEqual(mean(column), results[metric]["mean"], places=13)
                deleted = [(sum(column) - v) / 6 for v in column]
                for expected, actual in zip(
                    (min(deleted), max(deleted)),
                    results[metric]["leave_one_out"],
                    strict=True,
                ):
                    self.assertAlmostEqual(expected, actual, places=12)
                rng = Random(81047)
                draws = sorted(
                    sum(column[int(7 * rng.random())] for _ in people) / 7
                    for _ in range(10000)
                )
                bounds = results[metric]["bootstrap"]
                self.assertAlmostEqual(draws[250], bounds[0], places=12)
                self.assertAlmostEqual(draws[9749], bounds[1], places=12)
