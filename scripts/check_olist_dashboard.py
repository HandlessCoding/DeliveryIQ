"""Smoke-test the dashboard against the full, loaded Olist v2 dataset."""
from pathlib import Path

from streamlit.testing.v1 import AppTest


def main():
    app = AppTest.from_file(str(Path(__file__).resolve().parents[1] / "app.py"), default_timeout=30).run()
    assert not app.exception and not app.error, (app.exception, app.error)
    assert [tile.value for tile in app.metric] == ["96,470", "6,534", "6.8%", "2,971"]
    app.multiselect[0].set_value(["RJ"]).run()
    assert not app.exception, app.exception
    assert [tile.value for tile in app.metric][:3] == ["12,350", "1,495", "12.1%"]
    app.radio[0].set_value("Late rate").run()
    assert not app.exception, app.exception
    print("Dashboard totals, Rio filter, and ranking toggle passed.")


if __name__ == "__main__":
    main()
