<h1>

**Live interactive report:** https://hiddenlif.github.io/VirtualLabSpatialTumor/

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/repository/cover-phone-dark.svg">
  <source media="(max-width: 560px)" srcset="docs/repository/cover-phone.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/repository/cover-dark.svg">
  <img src="docs/repository/cover.svg" width="100%" alt="Virtual Lab: spatial tumor atlas. Schematic drawing of overlapping tissue-like shapes in fine outline, with one square frame showing dense detail and an unlabelled scale bar">
</picture>
</h1>

## When does a better reconstruction give a worse estimate?

Ridge regression reduced channel error but increased error in the proximity estimate relative to the training median in **24 of 82** evaluable random masks and **7 of 84** contiguous bands. Two triplets lacked a defined reconstructed fraction. Seven patients contributed the 28 regions.

**[Read the paper](PAPER.pdf)** · [Text version](PAPER.md) · [Reader files](fieldguide/index.html) · [Changes](CHANGELOG.md)

**Try it offline.** Extract the full ZIP and open `fieldguide/index.html` in a browser. Start with the saved case. Change the mask and compare each patient’s contribution. These retrospective results describe the source data only.

**Verify the result.** From the extracted folder, run `python paired_audit.py`.

[Paired plan](docs/PAIRED_PLAN.md) · [Results](reports/paired-audit.json) · [Data attribution](DATA_ATTRIBUTION.md)

## Original Fieldnotes application

<p align="center"><a href="#run-locally"><b>Run</b></a> · <a href="docs/INVESTIGATION.md#a-retained-failure"><b>Case</b></a> · <a href="#executed-results"><b>Results</b></a> · <a href="#data-and-scope"><b>Data</b></a></p>

**Fieldnotes** is an interactive atlas of measured 2D colorectal cancer data. The app includes an audited subset of the data and a saved investigation.

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/repository/guide-phone-dark.svg">
  <source media="(max-width: 560px)" srcset="docs/repository/guide-phone.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/repository/guide-dark.svg">
  <img src="docs/repository/guide.svg" width="100%" alt="In one retained case the marker-high proximity statistic moved from 71.4% to 92.3% after reconstruction.">
</picture>

In one case, the marker-high proximity statistic rose from **71.4% to 92.3%** after reconstruction of a hidden protein channel. Even the method with the lowest channel error showed the same shift. The marker threshold alone cannot establish CD8 T-cell identity. [Read the case](docs/INVESTIGATION.md#a-retained-failure) · [Capture of the case in an earlier interface](reports/reconstruction-screen.png)

![Capture of the running Fieldnotes Spatial Lab application, showing a tissue region as a map of annotated cells beside its CD8-to-tumor proximity statistic](reports/atlas-screen-v2.png)

Capture of the running application, showing a different region from the case above. The earlier [design mockup](reports/spatial-lab-final.png) is also available.

The interface shares its palette, navigation and typography with [Culture Lab](https://github.com/hiddenlif/VirtualLabIPSCBioreactor), the iPSC bioreactor lab. The map retains actual source coordinates; annotated cells stay stationary. [Interface design and verification](design-qa.md).

## Run locally

Use Python **3.12 or newer**. The recorded environment was Python 3.13.15 on macOS ARM64 with the exact versions in `requirements.txt`.

```sh
git clone https://github.com/hiddenlif/VirtualLabSpatialTumor.git
cd VirtualLabSpatialTumor
python3 -m pip install -r requirements.txt
python3 -m spatial_lab.server --port 8841
```

Open **http://127.0.0.1:8841**. On macOS, `run.command` starts the same application once dependencies are installed. Stop with Ctrl+C. The local server uses loopback only; no external model service or credentials are needed. Interactive records persist in the ignored `.runtime/` directory.

## A useful first investigation

1. Open the tissue atlas and inspect source cells, protein channels and inferred territory. Patient and region selectors cover all 35 patients and 140 regions.
2. Select **P35 → reg070_A → Reconstruction**. Choose **Contiguous x-band 30%**, seed **101**, and marker ridge regression.
3. Run reconstruction. The retained failure case has an intensity RMSE of about **2.044 log units**, yet shifts marker-high proximity from **71.4% to 92.3%**. Reveal the held-out measurements to see why channel accuracy and downstream fidelity must be evaluated separately.
4. Compare a spatial interpolation or median baseline. Record an interpretation with its uncertainty.
5. Run sensitivity checks or a conditional movement scenario. Export the region dossier and source-cell CSV.

Reconstructed cells have amber rings. The truth toggle is explicitly for validation. Author cell identities are inferred annotations; processed fluorescence values are measured-derived signals. Tumor-rich territory and generated marker values are project inferences. Movement is simulated, in pixels per step.

## Executed results

- **258,385** source cells; **240,554** eligible after explicit annotation exclusions.
- **140** reference regions across **35** patients; **123** have sufficient tumor and CD8 cells for the primary proximity estimand.
- **504** reconstruction comparisons on seven reporting patients, kept separate from 21 training and seven development patients.
- **90** conditional movement runs. These do not predict migration or treatment response.
- **19** scientific, HTTP and source-binding tests passed. A fresh run reproduced eight substantive study artifacts exactly.

Marker regression reduced channel reconstruction error, but downstream proximity error did not improve consistently. No region met the adjusted depletion threshold under the planned null tests; limited randomization resolution and the cohort's sampling prevent interpreting this as absence of exclusion.

Read the [investigation and failures](docs/INVESTIGATION.md), [methods](docs/METHODS.md), [source audit](docs/SOURCE_AUDIT.md), and [verification record](docs/VERIFICATION.md).

## Reproduce

```sh
python3 -m unittest discover -s tests -v
python3 scripts/verify_results.py
python3 scripts/reproduce.py --out reports/my-reproduction
```

Use a new output directory. Originals are preserved. See [reproducibility](docs/REPRODUCIBILITY.md).

## Python code quality

```sh
python3 -m pip install -r requirements-dev.txt
ruff check .
ruff format --check .
```

Ruff is pinned to 0.17.2 and configured for Python 3.12+. The [cleanup verification](reports/ruff-cleanup-v1/README.md) records tests, source provenance and scientific replay results.

## Data and scope

The source is [Schürch's Mendeley Data V1 deposit](https://data.mendeley.com/datasets/mpjzbtfgfr/1), DOI **10.17632/mpjzbtfgfr.1**, licensed CC BY 4.0. The full 223 MB original CSV is retained locally and ignored for future Git. A 21 MB selected-column representation is included under `data/derived/`, with source hash, units, joins and attribution. See [data attribution](DATA_ATTRIBUTION.md).

This release analyzes processed 2D centroids. It does not rerun image segmentation, establish a registered tumor boundary, reconstruct patient-specific 3D tissue, or predict clinical outcomes. Ridge regression is the fitted model; the application has no autonomous LLM connection.

See the [public-release review](reports/public-release-review/README.md) for checks made at release.

### Reuse terms

| Material | Terms |
|---|---|
| Source dataset | CC BY 4.0, with [attribution](DATA_ATTRIBUTION.md) to the original authors |
| Project code | No project-code licence has been assigned |

The source dataset's CC BY 4.0 licence is separate from the project code and does not extend to it.
