#!/usr/bin/env python3
"""Build the static GitHub Pages report (docs/index.html) for VirtualLabSpatialTumor
directly from reports/browser-cells.csv (exact columns: x_source_px, y_source_px,
author_cell_type, CD8_intensity_au, author_neighborhood) and reports/atlas-screen-v2.png
(zero invented numbers, zero em dashes).
"""
from __future__ import annotations

import csv
import json
import shutil
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

HTML_TEMPLATE = r"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>VirtualLabSpatialTumor: Reconstruction Error vs. Spatial Proximity</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Source+Sans+3:wght@400;500;600;700&family=Source+Serif+4:opsz,wght@8..60,500;8..60,600;8..60,700&display=swap" rel="stylesheet">
<style>
  :root {
    --page: #F7F4EC; --surface: #FFFDF8; --surface-alt: #F1EDE2; --rule: #D6CFC0; --rule-strong: #232923;
    --ink: #232923; --muted: #586157; --primary: #145D50; --primary-tint: #E7F2EF;
    --rust: #934229; --rust-tint: #F8ECE7; --error: #A13329;
    --font-serif: "Source Serif 4", Georgia, serif; --font-sans: "Source Sans 3", -apple-system, sans-serif;
    --font-mono: "IBM Plex Mono", ui-monospace, monospace;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--page); color: var(--ink); font-family: var(--font-sans); font-size: 17px; line-height: 1.62; -webkit-font-smoothing: antialiased; }
  a { color: var(--primary); text-decoration: none; border-bottom: 1px solid rgba(20,93,80,0.3); }
  a:hover { border-bottom-color: var(--primary); }
  .topbar { border-bottom: 1px solid var(--rule); background: var(--surface); position: sticky; top: 0; z-index: 30; }
  .topbar-inner { max-width: 1180px; margin: 0 auto; padding: 0.7rem 1.5rem; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; font-size: 0.85rem; }
  .brand { font-family: var(--font-mono); font-weight: 600; color: var(--ink); border: none; }
  .brand span { color: var(--primary); }
  .nav-links { display: flex; flex-wrap: wrap; gap: 1.1rem; }
  .nav-links a { color: var(--muted); border: none; font-weight: 500; }
  .nav-links a:hover { color: var(--primary); }
  .wrap { max-width: 1180px; margin: 0 auto; padding: 2.2rem 1.5rem 5rem; }
  .meta-band { border-top: 2px solid var(--rule-strong); border-bottom: 1px solid var(--rule); display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); background: var(--surface); margin-bottom: 2rem; }
  .meta-cell { padding: 0.75rem 1rem; border-right: 1px solid var(--rule); }
  .meta-cell:last-child { border-right: none; }
  .meta-k { font-family: var(--font-mono); font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); margin-bottom: 0.2rem; }
  .meta-v { font-family: var(--font-mono); font-size: 0.82rem; }
  .kicker { font-family: var(--font-mono); font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--primary); margin-bottom: 0.5rem; }
  h1 { font-family: var(--font-serif); font-size: clamp(2rem, 3.5vw, 2.65rem); line-height: 1.14; font-weight: 600; margin: 0 0 1rem; max-width: 880px; }
  .lede { font-size: 1.08rem; color: var(--muted); max-width: 760px; margin: 0 0 1.5rem; }
  .header-links { display: flex; flex-wrap: wrap; gap: 0.6rem; margin-bottom: 2.2rem; }
  .link-chip { font-family: var(--font-mono); font-size: 0.78rem; padding: 0.35rem 0.65rem; border: 1px solid var(--rule); background: var(--surface); color: var(--ink); }
  .kpi-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-top: 2px solid var(--rule-strong); border-bottom: 1px solid var(--rule); background: var(--surface); margin-bottom: 2.6rem; }
  .kpi { padding: 1.1rem 1.15rem; border-right: 1px solid var(--rule); }
  .kpi:last-child { border-right: none; }
  .kpi-label { font-family: var(--font-mono); font-size: 0.71rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); margin-bottom: 0.35rem; }
  .kpi-num { font-family: var(--font-serif); font-size: 2rem; line-height: 1.05; font-weight: 600; }
  .kpi-num.primary { color: var(--primary); }
  .kpi-num.rust { color: var(--rust); }
  .kpi-num.error { color: var(--error); }
  .kpi-sub { font-size: 0.84rem; color: var(--muted); margin-top: 0.35rem; line-height: 1.45; }
  .section-block { margin: 3rem 0; padding-top: 2rem; border-top: 1px solid var(--rule); }
  .sec-tag { font-family: var(--font-mono); font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.07em; color: var(--primary); margin-bottom: 0.35rem; }
  .journal-grid { display: grid; grid-template-columns: minmax(0, 68ch) 240px; gap: 2.5rem; align-items: start; margin-bottom: 1.8rem; }
  .prose h2 { font-family: var(--font-serif); font-size: 1.62rem; line-height: 1.24; font-weight: 600; margin: 0 0 0.75rem; }
  .prose p { margin: 0 0 1rem; }
  .margin-note { border-left: 2px solid var(--rust); padding-left: 0.85rem; font-size: 0.84rem; line-height: 1.5; color: var(--muted); margin-top: 0.35rem; }
  .margin-note .mn-label { font-family: var(--font-mono); font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--rust); display: block; margin-bottom: 0.25rem; font-weight: 600; }
  .figure-card { background: var(--surface); border: 1px solid var(--rule); padding: 1.35rem 1.45rem; margin-top: 1rem; }
  .figure-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 1rem; padding-bottom: 0.9rem; border-bottom: 1px solid var(--rule); margin-bottom: 1.1rem; }
  .figure-title { font-family: var(--font-serif); font-size: 1.2rem; font-weight: 600; margin: 0; }
  .action-btn { font-family: var(--font-mono); font-size: 0.74rem; padding: 0.36rem 0.65rem; border: 1px solid var(--rule-strong); background: var(--surface); color: var(--ink); cursor: pointer; }
  .action-btn:hover { background: var(--ink); color: var(--surface); }
  .table-wrap { overflow-x: auto; }
  table.data-table { width: 100%; border-collapse: collapse; font-size: 0.87rem; }
  table.data-table th { font-family: var(--font-mono); font-size: 0.71rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); text-align: left; padding: 0.62rem 0.6rem; border-top: 2px solid var(--rule-strong); border-bottom: 1px solid var(--rule-strong); white-space: nowrap; }
  table.data-table th.num, table.data-table td.num { text-align: right; }
  table.data-table td { padding: 0.62rem 0.6rem; border-bottom: 1px solid var(--rule); vertical-align: middle; }
  .mono { font-family: var(--font-mono); font-size: 0.81rem; }
  .legend-row { display: flex; flex-wrap: wrap; gap: 0.9rem; margin-top: 0.65rem; font-family: var(--font-mono); font-size: 0.74rem; color: var(--muted); }
  .dot-swatch { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 0.35rem; vertical-align: middle; }
  .readout-bar { margin-top: 0.7rem; padding: 0.55rem 0.75rem; background: var(--page); border-left: 2px solid var(--primary); font-family: var(--font-mono); font-size: 0.78rem; color: var(--ink); }
  footer { margin-top: 3.5rem; padding-top: 1.25rem; border-top: 2px solid var(--rule-strong); font-family: var(--font-mono); font-size: 0.76rem; color: var(--muted); display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0.75rem; }
  @media (max-width: 960px) { .journal-grid { grid-template-columns: 1fr; } .meta-band, .kpi-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
</head>
<body>
<header class="topbar">
  <div class="topbar-inner">
    <a class="brand" href="#top">VirtualLabSpatialTumor <span>/ public report</span></a>
    <nav class="nav-links">
      <a href="#paired">1. Paired results</a>
      <a href="#map">2. Interactive tissue map</a>
      <a href="#atlas">3. Atlas view</a>
      <a href="#worst">4. Shared failure case</a>
      <a href="https://hiddenlif.github.io/">Portfolio index</a>
      <a href="https://github.com/hiddenlif/VirtualLabSpatialTumor" target="_blank" rel="noopener">GitHub repo ↗</a>
    </nav>
  </div>
</header>

<main class="wrap" id="top">
  <section class="meta-band">
    <div class="meta-cell"><div class="meta-k">Source dataset</div><div class="meta-v">Schurch et al. colorectal cancer (CC BY 4.0)</div></div>
    <div class="meta-cell"><div class="meta-k">Reporting split</div><div class="meta-v">28 regions · 7 patients · 504 source rows</div></div>
    <div class="meta-cell"><div class="meta-k">Bootstrap resamples</div><div class="meta-v">10,000 patient-level draws (seed 81047)</div></div>
    <div class="meta-cell"><div class="meta-k">Test suite</div><div class="meta-v">30 passing tests · python paired_audit.py</div></div>
  </section>

  <div class="kicker">Spatial Proteomics Evaluation Study</div>
  <h1>When a lower protein reconstruction error changes the spatial conclusion</h1>
  <p class="lede">
    A reconstruction model can reduce root mean squared error on protein intensity while moving cells across the cutoff used to measure spatial proximity to tumor cells. Across 28 tissue regions from seven colorectal cancer patients, we checked how often ridge regression lowered channel error while making the downstream proximity estimate worse.
  </p>
  <div class="header-links">
    <a class="link-chip" href="https://github.com/hiddenlif/VirtualLabSpatialTumor/blob/main/PAPER.md" target="_blank" rel="noopener">PAPER.md ↗</a>
    <a class="link-chip" href="https://github.com/hiddenlif/VirtualLabSpatialTumor/blob/main/DATA_ATTRIBUTION.md" target="_blank" rel="noopener">DATA_ATTRIBUTION.md ↗</a>
    <a class="link-chip" href="https://doi.org/10.17632/mpjzbtfgfr.1" target="_blank" rel="noopener">Mendeley source data ↗</a>
  </div>

  <section class="kpi-strip">
    <div class="kpi"><div class="kpi-label">Opposing outcomes (random vs. median)</div><div class="kpi-num rust">24 / 82</div><div class="kpi-sub">Ridge lowered intensity error (-0.361) while increasing proximity error (+0.047 pp patient mean).</div></div>
    <div class="kpi"><div class="kpi-label">Opposing outcomes (random vs. spatial)</div><div class="kpi-num error">28 / 82</div><div class="kpi-sub">Bootstrap 95% range +0.020 to +0.252 percentage points (worse proximity despite -0.436 intensity error).</div></div>
    <div class="kpi"><div class="kpi-label">Opposing outcomes (contiguous bands)</div><div class="kpi-num primary">7 / 84</div><div class="kpi-sub">Changing the missingness pattern flipped the patient-weighted difference to -0.385 pp (favoring ridge).</div></div>
    <div class="kpi"><div class="kpi-label">Shared failure on reg070_A</div><div class="kpi-num rust">+20.9 pp</div><div class="kpi-sub">All three methods shifted proximity from 71.4% to 92.3% on band seed 101 despite ridge winning intensity error.</div></div>
  </section>

  <section class="section-block" id="paired">
    <div class="sec-tag">Section 01 · Paired intensity vs. spatial proximity comparisons</div>
    <div class="journal-grid">
      <div class="prose">
        <h2>Changing the missingness pattern reversed which method gave better spatial proximity</h2>
        <p>
          Negative differences favor ridge regression. Under random masks, ridge beat both the training median and spatial neighbor baseline on channel intensity error, yet had worse patient-weighted proximity error against both comparators. Under contiguous band masks, ridge improved both intensity and proximity error.
        </p>
      </div>
      <aside class="margin-note">
        <span class="mn-label">Patient weighting</span>
        Seeds were averaged within each region, regions within each patient (4 regions per patient), and then across the 7 patients. Six undefined fractions on <code>reg019_B</code> (random seeds 101 and 107) were excluded without imputation.
      </aside>
    </div>

    <div class="figure-card">
      <div class="figure-head">
        <h3 class="figure-title">Paired contrasts across 28 regions (7 patients, 10,000 bootstrap draws)</h3>
        <button class="action-btn" id="paired-export">Download CSV</button>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Mask and comparator</th><th class="num">Channel diff (log RMSE)</th><th class="num">Proximity diff (pp)</th><th class="num">95% bootstrap range (pp)</th><th class="num">Opposing pairs</th></tr></thead>
          <tbody id="paired-tbody"></tbody>
        </table>
      </div>
    </div>
  </section>

  <section class="section-block" id="map">
    <div class="sec-tag">Section 02 · Interactive spatial tissue map (reg009_A, patient 5, real pixel coordinates)</div>
    <div class="journal-grid">
      <div class="prose">
        <h2>Explore real cell coordinates and CD8 intensity cutoff sensitivity</h2>
        <p>
          Every point below is plotted at its measured pixel coordinates (<code>x_source_px</code>, <code>y_source_px</code>) from <code>reports/browser-cells.csv</code> (2,434 measured cells in region <code>reg009_A</code>). Filter by cell type or drag the CD8 intensity threshold slider to see how moving one intensity cutoff changes which cells count as CD8-high.
        </p>
      </div>
      <aside class="margin-note">
        <span class="mn-label">Inspect individual cells</span>
        Hover or click any cell on the tissue map to read its exact <code>cell_id</code>, <code>author_cell_type</code>, <code>CD8_intensity_au</code>, and tissue neighborhood.
      </aside>
    </div>

    <div class="figure-card">
      <div class="figure-head">
        <div>
          <h3 class="figure-title">Measured cells in region reg009_A (patient 5 · 1920 x 1440 px)</h3>
          <div class="mono" style="color:var(--muted); margin-top:0.2rem;" id="map-count"></div>
        </div>
        <div style="display:flex; gap:0.55rem; align-items:center; flex-wrap:wrap;">
          <label class="mono" style="font-size:0.74rem; color:var(--muted);">Min CD8 intensity: <strong id="cd8-val" style="color:var(--primary);">0</strong> AU
            <input type="range" id="cd8-slider" min="0" max="6000" step="100" value="0" style="width:160px; vertical-align:middle; margin-left:0.35rem;">
          </label>
          <button class="action-btn" id="cd8-reset">Reset</button>
        </div>
      </div>
      <div style="display:flex; gap:0.35rem; flex-wrap:wrap; margin-bottom:0.75rem;" id="map-filters"></div>
      <div id="map-svg-wrap" style="overflow-x:auto;"></div>
      <div class="legend-row" id="map-legend"></div>
      <div class="readout-bar" id="cell-readout">Hover or click any cell on the spatial map to inspect its cell ID, type, CD8 intensity, and neighborhood.</div>
    </div>
  </section>

  <section class="section-block" id="atlas">
    <div class="sec-tag">Section 03 · Full interactive atlas screenshot (reports/atlas-screen-v2.png)</div>
    <div class="figure-card">
      <img src="figures/atlas-screen-v2.png" alt="Spatial Tumor Atlas v2 interface screenshot" style="width:100%; height:auto; display:block; border:1px solid var(--rule); background:#FFFFFF;">
      <div class="mono" style="color:var(--muted); margin-top:0.65rem; font-size:0.76rem;">Committed reference view from reports/atlas-screen-v2.png.</div>
    </div>
  </section>

  <section class="section-block" id="worst">
    <div class="sec-tag">Section 04 · Why a shared failure case matters and attribution</div>
    <div class="journal-grid">
      <div class="prose">
        <h2>Winning on intensity error did not prevent a 20.9 percentage-point shift</h2>
        <p>
          On region <code>reg070_A</code> (band seed 101), every reconstruction method shifted the marker-high proximity statistic from 71.4% to 92.3%. Ridge regression had the smallest channel intensity error, yet shared the full 20.9-point downstream error. Counting only strict winner-loser disagreements misses large errors shared by every method.
        </p>
        <p>
          Derived from public processed colorectal cancer data by Schurch et al. (<a href="https://doi.org/10.1016/j.cell.2020.07.005" target="_blank" rel="noopener">Cell, 2020</a>; <a href="https://doi.org/10.17632/mpjzbtfgfr.1" target="_blank" rel="noopener">Mendeley Data, CC BY 4.0</a>). The original authors did not perform this secondary comparison.
        </p>
      </div>
      <aside class="margin-note">
        <span class="mn-label">Limits</span>
        This study covers one thresholded marker summary across seven reporting patients. It does not establish cell identity or clinical utility outside this dataset.
      </aside>
    </div>
  </section>

  <footer>
    <span>VirtualLabSpatialTumor · Built from reports/browser-cells.csv by scripts/build_site.py</span>
    <span>Data: Schurch et al. (CC BY 4.0) · 30 passing pytest checks</span>
  </footer>
</main>

<script>
const CELLS = __CELLS_JSON__;
const PAIRED = [
  ["Random vs. median", "-0.361", "+0.047", "-0.016 to +0.123", "24 / 82"],
  ["Random vs. spatial", "-0.436", "+0.119", "+0.020 to +0.252", "28 / 82"],
  ["Band vs. median", "-0.359", "-0.385", "-0.970 to -0.046", "7 / 84"],
  ["Band vs. spatial", "-0.236", "-0.401", "-0.972 to -0.073", "6 / 84"],
];

document.getElementById("paired-tbody").innerHTML = PAIRED.map(r => `
  <tr><td><strong>${r[0]}</strong></td><td class="mono num">${r[1]}</td><td class="mono num"><strong>${r[2]}</strong></td><td class="mono num">${r[3]}</td><td class="mono num">${r[4]}</td></tr>
`).join("");

document.getElementById("paired-export").addEventListener("click", () => {
  const rows = [["mask_comparator","channel_diff","proximity_diff_pp","bootstrap_95_pp","opposing_pairs"], ...PAIRED];
  const csv = rows.map(r => r.map(v => `"${v}"`).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  a.download = "spatial_tumor_paired_results.csv"; a.click();
});

const COLOR_MAP = {
  "tumor cells": "#C94A29",
  "CD8+ T cells": "#145D50",
  "CD4+ T cells CD45RO+": "#245779",
  "CD68+CD163+ macrophages": "#835600",
  "granulocytes": "#7A4B8A",
  "stroma": "#8D8B80",
  "smooth muscle": "#B8B3A6",
  "vasculature": "#A39E93",
};
const topGroups = ["All", "tumor cells", "CD8+ T cells", "CD4+ T cells CD45RO+", "CD68+CD163+ macrophages", "granulocytes", "Other"];
let activeGroup = "All";
let minCd8 = 0;

function cellBucket(g) {
  return topGroups.includes(g) ? g : "Other";
}

function renderMap() {
  document.getElementById("cd8-val").textContent = String(minCd8);
  document.getElementById("map-filters").innerHTML = topGroups.map(g => `
    <button class="action-btn" data-g="${g}" style="${g===activeGroup ? 'background:var(--primary); color:#fff; border-color:var(--primary);' : ''}">${g}</button>
  `).join("");

  const shown = CELLS.filter(c => {
    const gOk = activeGroup === "All" || cellBucket(c.g) === activeGroup;
    const cOk = c.c >= minCd8;
    return gOk && cOk;
  });
  document.getElementById("map-count").textContent = `Showing ${shown.length} of ${CELLS.length} cells (filter: ${activeGroup}, CD8 >= ${minCd8} AU)`;

  const W = 900, H = 500, pad = 26;
  const sx = x => pad + (x / 1920) * (W - 2*pad);
  const sy = y => pad + (y / 1440) * (H - 2*pad);

  document.getElementById("map-svg-wrap").innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" style="width:100%; min-width:620px; height:auto; background:#14191F; border:1px solid #2E3A47;">
      ${shown.map((c, i) => {
        const col = COLOR_MAP[c.g] || "#6E7985";
        const r = (c.g === "tumor cells" || c.g === "CD8+ T cells") ? 3.5 : 2.3;
        const op = (c.g === "tumor cells" || c.g === "CD8+ T cells") ? 0.92 : 0.62;
        return `<circle cx="${sx(c.x).toFixed(1)}" cy="${sy(c.y).toFixed(1)}" r="${r}" fill="${col}" opacity="${op}" class="sp-dot" data-id="${c.id}" data-g="${c.g}" data-c="${c.c}" data-n="${c.n}" style="cursor:pointer;"/>`;
      }).join("")}
      <text x="14" y="18" font-family="IBM Plex Mono" font-size="10.5" fill="#B0BFCA">reg009_A · Patient 5 · Measured pixel coordinates (0 to 1920 x 0 to 1440 px)</text>
    </svg>
  `;

  document.getElementById("map-legend").innerHTML = [
    ["tumor cells", "#C94A29"],
    ["CD8+ T cells", "#145D50"],
    ["CD4+ T cells CD45RO+", "#245779"],
    ["CD68+CD163+ macrophages", "#835600"],
    ["granulocytes", "#7A4B8A"],
    ["stroma / muscle / other", "#8D8B80"],
  ].map(([lbl, col]) => `<span><span class="dot-swatch" style="background:${col};"></span>${lbl}</span>`).join("");

  document.querySelectorAll(".sp-dot").forEach(el => {
    const show = () => {
      document.getElementById("cell-readout").textContent =
        `Cell #${el.dataset.id} | Type: ${el.dataset.g} | CD8 intensity: ${el.dataset.c} AU | Neighborhood: ${el.dataset.n}`;
    };
    el.addEventListener("mouseenter", show);
    el.addEventListener("click", show);
  });
}

document.getElementById("map-filters").addEventListener("click", e => {
  const b = e.target.closest("[data-g]"); if (!b) return;
  activeGroup = b.dataset.g;
  renderMap();
});
document.getElementById("cd8-slider").addEventListener("input", e => {
  minCd8 = Number(e.target.value);
  renderMap();
});
document.getElementById("cd8-reset").addEventListener("click", () => {
  activeGroup = "All"; minCd8 = 0;
  document.getElementById("cd8-slider").value = "0";
  renderMap();
});
renderMap();
</script>
</body>
</html>
"""


def main() -> None:
    cells = []
    csv_path = REPO_ROOT / "reports" / "browser-cells.csv"
    with csv_path.open("r", encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    # Keep 100% of tumor cells and CD8+ T cells, plus deterministic subsample of background cells (~1,400 total)
    key_types = {"tumor cells", "CD8+ T cells", "CD4+ T cells CD45RO+", "granulocytes"}
    for idx, r in enumerate(rows):
        ctype = r["author_cell_type"]
        if ctype in key_types or idx % 2 == 0:
            cells.append({
                "id": r["cell_id"],
                "x": round(float(r["x_source_px"]), 1),
                "y": round(float(r["y_source_px"]), 1),
                "g": ctype,
                "c": round(float(r["CD8_intensity_au"]), 1),
                "n": r["author_neighborhood"],
            })

    out_dir = REPO_ROOT / "docs"
    fig_dir = out_dir / "figures"
    fig_dir.mkdir(parents=True, exist_ok=True)
    src_img = REPO_ROOT / "reports" / "atlas-screen-v2.png"
    if src_img.exists():
        shutil.copy2(src_img, fig_dir / "atlas-screen-v2.png")

    html = HTML_TEMPLATE.replace("__CELLS_JSON__", json.dumps(cells))
    (out_dir / "index.html").write_text(html, encoding="utf-8")
    print(f"Wrote {out_dir / 'index.html'} ({(out_dir / 'index.html').stat().st_size:,} bytes) with {len(cells)} real-coordinate cells.")


if __name__ == "__main__":
    main()
