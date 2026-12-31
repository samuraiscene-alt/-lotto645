import json
import os
from pathlib import Path

import requests


def main():
    url = os.environ["LOTTO_SUPABASE_URL"]
    oidc = requests.get(
        os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"],
        params={"audience": "supabase:lotto-645:winning-draws"},
        headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]},
        timeout=15,
    )
    oidc.raise_for_status()
    token = oidc.json()["value"]
    source = json.loads(Path("lotto_data.json").read_text(encoding="utf-8"))
    draws = [
        {"draw": row["draw"], "draw_date": row["date"], "numbers": sorted(row["nums"]), "bonus": row["bonus"]}
        for row in source
    ]
    response = requests.post(
        f"{url.rstrip('/')}/functions/v1/sync-lotto-draws",
        headers={"Authorization": f"Bearer {token}"},
        json=draws,
        timeout=30,
    )
    if not response.ok:
        raise SystemExit(f"Supabase draw sync failed: HTTP {response.status_code} {response.text[:400]}")
    result = response.json()
    if result["mode"] == "verify" and result["missing"] != 0:
        raise SystemExit(f"Verification expected all current draws: {result}")
    print(f"Supabase draw sync: {result}")


if __name__ == "__main__":
    main()
