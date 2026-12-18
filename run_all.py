"""Over90: rebuild everything from the Banco Central files.

    python run_all.py                  download what changed, rebuild, check and export
    python run_all.py --skip-download  rebuild from the zips already in data/raw
    python run_all.py --fixture DIR    run on the synthetic test CSV, writing outputs to DIR
    python run_all.py --check-remote   only compare the server with data/manifest.json
                                       (exit code 0 if something changed, 3 if not)
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "src"))

from over90 import docs, download, export, macro, pipeline, quality, render, sgs  # noqa: E402
from over90.config import Settings  # noqa: E402
from over90.fixture import fixture_settings  # noqa: E402

NO_CHANGE = 3


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--skip-download", action="store_true", help="use the zips already in data/raw")
    parser.add_argument("--fixture", metavar="DIR", help="run on the synthetic CSV and write outputs to DIR")
    parser.add_argument("--check-remote", action="store_true", help="compare the server with the manifest and exit")
    args = parser.parse_args(argv)

    settings = Settings()
    if args.check_remote:
        changes = download.check_remote(settings)
        print("\n".join(changes) if changes else "No change on the server.")
        return 0 if changes else NO_CHANGE
    if args.fixture:
        settings = fixture_settings(Path(args.fixture).resolve())

    previous_last = max((z["last_month"] for z in download.load_manifest(settings).get("zips", [])), default=None)
    con, zips, sgs_rows = pipeline.build(settings, download_data=not args.skip_download)
    quality.write_log(con, settings)
    failed = pipeline.failed_checks(con)
    new_last = con.execute("SELECT strftime(max(month), '%Y-%m') FROM fact_credit").fetchone()[0]
    if previous_last and not settings.fixture_csv and new_last < previous_last:
        failed.append(("latest_month", f"the data now end in {new_last}, before {previous_last} in the previous run"))
    if failed:
        for check_id, detail in failed:
            print(f"FAILED {check_id}: {detail}", file=sys.stderr)
        print("Quality gate failed: the site and Power BI data were not changed "
              "(only project_docs/quality_log.md was rewritten).", file=sys.stderr)
        con.close()
        return 1

    result = export.export_all(con, settings)
    if not settings.fixture_csv:
        # The READMEs cite the download size, so the manifest of this run is written first.
        download.write_manifest(settings, zips, sgs.manifest_entry(sgs_rows) | {"macro": macro.manifest_entry(con)})
    pages = render.render_site(settings)
    pages += docs.render_docs(settings)
    con.close()

    site_kb = sum(result["site"].values()) / 1024
    pbi_mb = sum(result["powerbi"].values()) / 1024 / 1024
    facts = result["facts"]
    total = facts["national"]["total"]
    print(f"Data through {facts['meta']['last_month']:%Y-%m}: national rate {total['rate']:.2f}% "
          f"({total['change_pp']:+.2f} p.p. in 12 months)")
    print(f"Site data {site_kb:.0f} KB in {len(result['site'])} files; Power BI data {pbi_mb:.1f} MB; {len(pages)} pages and documents")
    summary = settings.interim_dir / "last_run.json"
    summary.write_text(json.dumps({"site_bytes": result["site"], "powerbi_bytes": result["powerbi"]}, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
