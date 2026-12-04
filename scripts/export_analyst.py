"""Generate the analyst browser fixture from the checked-in Ops Lab export."""
import argparse
import json
from pathlib import Path

from deliveryiq.policy_lab import make_lab

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "ops-site" / "dist"
PREFIX = "window.DELIVERY_OPS = "


def read_snapshot(path):
    source = path.read_text().strip()
    if not source.startswith(PREFIX) or not source.endswith(";"):
        raise ValueError("Unrecognized operations snapshot.")
    return json.loads(source[len(PREFIX):-1])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    lab = make_lab(read_snapshot(DIST / "ops-data.js"))
    expected = "window.DELIVERY_ANALYST = " + json.dumps(lab, separators=(",", ":")) + ";\n"
    output = DIST / "analyst-data.js"
    if args.check:
        if output.read_text() != expected:
            parser.exit(1, "Analyst export is stale. Run python -m scripts.export_analyst.\n")
    else:
        output.write_text(expected)


if __name__ == "__main__":
    main()
