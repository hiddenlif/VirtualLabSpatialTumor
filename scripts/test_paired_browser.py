"""Test the real offline field guide in a private, temporary Chromium profile."""

import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GUIDE = ROOT / "fieldguide"
BROWSER = (
    os.environ.get("FIELDGUIDE_BROWSER")
    or shutil.which("chromium")
    or shutil.which("google-chrome")
    or str(
        Path(os.environ.get("PROGRAMFILES", ""))
        / "Google/Chrome/Application/chrome.exe"
    )
)


@unittest.skipUnless(
    Path(BROWSER).is_file(), "Set FIELDGUIDE_BROWSER to a Chrome binary"
)
class BrowserTests(unittest.TestCase):
    def render(self, setup, probe, width):
        original = (GUIDE / "index.html").read_text(encoding="utf8")
        # Run local scripts against a disposable copy. Never alter saved rows on disk.
        script = '<script src="app.js"></script>'
        self.assertIn(script, original)
        html = original.replace(
            script,
            f"<script>{setup}</script>{script}"
            + """
        <script>
          const read = () => {
            const panel = document.getElementById("paired-counts");
            if (!panel) return document.getElementById("status").textContent;
            return {
              caption: panel.querySelector("caption").textContent,
              cells: [...panel.querySelectorAll("tbody td")].map(td => td.textContent),
              note: panel.querySelector("p").textContent,
              layout: panel.scrollWidth <= panel.clientWidth + 1
            };
          };
          const switchMask = value => document.querySelector('#methods-controls input[value="' + value + '"]').click();
          const results = [];
        """
            + probe
            + """
          document.body.textContent = "PROBE:" + JSON.stringify(results) + ":END";
        </script>""",
        )
        runtime = ROOT / ".runtime"
        runtime.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(
            dir=runtime, ignore_cleanup_errors=True
        ) as tmp:
            folder = Path(tmp)
            page = folder / "test.html"
            for name in ("app.js", "data.js", "styles.css", "mark.svg"):
                shutil.copyfile(GUIDE / name, folder / name)
            page.write_text(html, encoding="utf8")
            command = [
                BROWSER,
                "--headless",
                "--disable-gpu",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-extensions",
                "--disable-background-networking",
                "--disable-sync",
                "--host-resolver-rules=MAP * ~NOTFOUND",
                f"--window-size={width},900",
                f"--user-data-dir={folder / 'chrome'}",
                "--dump-dom",
                page.as_uri(),
            ]
            proc = subprocess.run(
                command,
                timeout=25,
                capture_output=True,
                check=True,
            )
            match = re.search(r"PROBE:(.*?):END", proc.stdout.decode("utf8"))
            self.assertIsNotNone(match, proc.stderr.decode("utf8", "replace")[-350:])
            return json.loads(match[1])

    def test_both_masks_and_metric_switch(self):
        target = json.loads((ROOT / "reports/paired-audit.json").read_text())[
            "contrasts"
        ]
        for width in (390, 1280):
            with self.subTest(width=width):
                actual = self.render(
                    "",
                    """
                  results.push(read());
                  switchMask('random');
                  results.push(read());
                  const metric = document.querySelector('#methods-controls select');
                  metric.selectedIndex = 2;
                  metric.dispatchEvent(new Event('change'));
                  results.push(read());
                  switchMask('band');
                  results.push(read());
                """,
                    width,
                )
                self.assertEqual(actual[0], actual[-1])
                self.assertEqual(actual[1], actual[2])
                for mask, view in zip(("band", "random"), actual[:2], strict=True):
                    cells = []
                    for method in ("median", "spatial"):
                        row = target[mask + "_" + method]
                        cells.extend(
                            f"{row[k]} of {row['pairs']}"
                            for k in ("better_intensity", "discordant")
                        )
                    self.assertEqual(cells, view["cells"])
                    self.assertTrue(view["layout"])
                    self.assertEqual("reg019_B" in view["note"], mask == "random")

    def test_partial_missing_triplet_blocks_counts(self):
        result = self.render(
            """
          const affected=window.ROWS.find(r=>r.reconstructed_marker_high_access===null);
          affected.reconstructed_marker_high_access=affected.true_marker_high_access;
          affected.access_absolute_error=0;
          """,
            "results.push(read());",
            390,
        )
        self.assertIn("unexpected missing fraction", result[0])


if __name__ == "__main__":
    unittest.main()
