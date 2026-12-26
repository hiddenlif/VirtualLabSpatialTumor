# Secondary analysis plan

This is a retrospective check on existing reported results. The original means and retained cases were already known. This document fixes the secondary calculations before computing them. It does not establish prospective replication.

Use every method, reporting person, seed and region in reports/study-v1/reconstruction.csv. Match comparisons by person, region, mask pattern and seed. Require all three methods to share the same original statistic and count of hidden cells. Recompute the absolute error in marker-high proximity from the two fractions. Reject duplicates and incomplete triplets. No reranking or tuning.

Compare ridge with the training median and spatial interpolation within each mask. Inspect the difference in channel RMSE separately from the difference in absolute proximity error in percentage points. Negative favors ridge on that measure. Summarize paired differences by averaging seeds within regions, regions within each person, then weighting seven people equally. For each contrast show the range after removing each person once. Use the whole person as the unit for a paired percentile bootstrap of 10,000 draws with replacement (seed 81047). Report how often a strictly smaller intensity error accompanies strictly greater downstream error across the 84 matched region-seed pairs per mask. Pairs are repeated observations. Do not treat them as independent patients.

Reconcile the source count and the two documented examples against the original study tables. Use only public processed data. No patient-level inference or claims about biological mechanisms.

## Missingness amendment after first read

The initial complete-case assertion failed before any contrasts were computed. Random masks for reg019_B, seeds 101 and 107, lack a reconstructed fraction for all three methods. Preserve those six rows and flag the two undefined triplets. Keep all 84 pairs for channel RMSE per mask. For proximity and discordance, use 82 random-mask pairs and 84 band pairs. Average only the defined seeds in each region before averaging regions and people. Never turn an undefined fraction into zero. Abort if the pattern changes. This differs from averaging all available rows directly within a person.
