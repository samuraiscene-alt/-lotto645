import json
import os
from pathlib import Path

import requests


def main():
    url = os.environ.get("LOTTO_SUPABASE_URL")
    key = os.environ.get("LOTTO_SUPABASE_DRAW_KEY")
    if not url or not key:
        raise SystemExit("Supabase draw sync is not configured")
    source = json.loads(Path("lotto_data.json").read_text(encoding="utf-8"))
    draws = [
        {"draw": row["draw"], "draw_date": row["date"], "numbers": sorted(row["nums"]), "bonus": row["bonus"]}
        for row in source
    ]
    response = requests.post(
        f"{url.rstrip('/')}/rest/v1/lotto_draws",
        headers={"apikey": key, "Prefer": "resolution=merge-duplicates,return=minimal"},
        params={"on_conflict": "draw"},
        json=draws,
        timeout=30,
    )
    response.raise_for_status()
    print(f"Supabase draw sync: {len(draws)} draws")


if __name__ == "__main__":
    main()
