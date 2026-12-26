# When a better reconstruction changes the spatial conclusion

## Abstract

How often does lower channel error accompany a worse spatial estimate? We compared three existing reconstructions on 28 regions from seven reporting patients. In 24 of 82 evaluable random masks, ridge regression improved channel error over the training median while increasing error in the downstream statistic. The corresponding count for contiguous bands was seven of 84. Changing the missingness pattern changed the direction of the patient-weighted difference. The seven patients limit what these comparisons establish.

## Evidence and question

The [source study](https://doi.org/10.1016/j.cell.2020.07.005) describes spatial organization in colorectal cancer. The analysis here uses derived statistics from the [published processed data](https://doi.org/10.17632/mpjzbtfgfr.1). See the [attribution and changes](DATA_ATTRIBUTION.md). The source authors did not perform this secondary comparison.

A method can minimize error in a measured intensity while changing which observations cross a threshold. The [original investigation](docs/INVESTIGATION.md) documented this possibility in a retained failure case. This audit asks how often the two objectives disagreed across the complete reporting split. The headline means and the example cases were already known. This is a retrospective analysis of saved predictions.

## Design and missing data

The [plan and amendment](docs/PAIRED_PLAN.md) specify the contrasts. We checked the [504 source rows](reports/study-v1/reconstruction.csv) for duplicates, matched region, seed and mask type across methods and checked that the target statistic and mask counts agree. All three methods had to be present. The two outcomes are root mean squared error on the log intensity scale and absolute error in marker-high proximity, expressed in percentage points. Smaller is better for each.

A complete-case check found six undefined fractions in the source. For region reg019_B the median, spatial and ridge reconstructions all lack proximity under random seeds 101 and 107. We retained their intensity errors and excluded those two triplets from the proximity comparison. We did not impute a value. The remaining seed supplies that region's proximity estimate. Averaging by region before patient therefore differs from averaging available rows directly within a person. The original published tables remain unchanged.

Each patient contributes four regions. We first averaged seeds within regions, then regions within each person, then the seven patient means. We subtracted each comparator's error from ridge error on the same rows. Negative differences favor ridge. The intervals below resample the seven patients with replacement 10,000 times using seed 81047. They describe sensitivity to the people represented here. They do not cover training a new model.

## Paired results

| Mask and comparator | Channel difference | Proximity difference in points | Bootstrap range in points | Opposing outcomes |
| --- | ---: | ---: | ---: | ---: |
| Random vs median | −0.361 | +0.047 | −0.016 to +0.123 | 24 / 82 |
| Random vs spatial | −0.436 | +0.119 | +0.020 to +0.252 | 28 / 82 |
| Band vs median | −0.359 | −0.385 | −0.970 to −0.046 | 7 / 84 |
| Band vs spatial | −0.236 | −0.401 | −0.972 to −0.073 | 6 / 84 |

Opposing outcomes count matched region-seed pairs for which ridge reduced intensity error and strictly increased proximity error. Each pair represents another view of a region. The denominators should never be interpreted as independent patient counts.

The sign of the average proximity difference persisted in all seven leave-one-person-out fits for each comparison. Against the median, the random-mask difference ranged from +0.016 to +0.066 points. The band difference ranged from −0.449 to −0.101. The random-mask bootstrap range still spans zero. Leave-one-out and bootstrap reweighting pose different questions.

## Why the worst case matters

On reg070_A, band seed 101, all three reconstructions changed the statistic from 71.4% to 92.3%. Ridge had the smallest intensity error. It still shared the full 20.9-point discrepancy. Because the downstream errors tied, this case is absent from the strict disagreement count. A comparison based solely on which method wins would miss a large failure shared by every method. The [field guide](fieldguide/index.html) keeps the original and reconstructed values side by side.

## Limits and replay

This is a thresholded marker summary from a single dataset. It cannot establish cell identity, clinical utility or behavior outside the seven reporting patients. Shared training predictions, masks and small denominators constrain inference. Repeated masks do not expand the underlying cohort.

Run `python paired_audit.py` from the repository root. The standard-library check rebuilds the contrasts, verifies the two documented examples and compares the browser data with the original rows. [All numerical results](reports/paired-audit.json) include the source fingerprint and leave-one-out bounds. Use `python scripts/verify_results.py` with the original dependencies for source binding and the earlier study summaries.
