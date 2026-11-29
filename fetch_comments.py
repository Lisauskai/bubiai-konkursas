#!/usr/bin/env python3
"""Lokalus tik skaitymo (GET-only) skriptas Instagram ir Facebook konkursų komentarams parsiųsti."""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
ENV_PATH = BASE_DIR / ".env"
CONTESTS_DATA_PATH = BASE_DIR / "data" / "konkursai.json"
IG_OUT_JSON = BASE_DIR / "ig_komentarai.json"
IG_OUT_CSV = BASE_DIR / "ig_komentarai.csv"
FB_OUT_JSON = BASE_DIR / "fb_komentarai.json"
FB_OUT_CSV = BASE_DIR / "fb_komentarai.csv"


class MetaApiError(RuntimeError):
    """Meta Graph API arba konfigūracijos klaida su aiškiu pranešimu lietuvių kalba."""

    def __init__(
        self,
        message: str,
        *,
        is_token_error: bool = False,
        is_permission_error: bool = False,
    ) -> None:
        super().__init__(message)
        self.is_token_error = is_token_error
        self.is_permission_error = is_permission_error


def setup_console_utf8() -> None:
    """Užtikrina lietuviškų raidžių ir emoji išvedimą Windows terminale."""
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass


def load_env(path: Path = ENV_PATH) -> dict[str, str]:
    """Nuskaito raktus iš vietinio .env failo be išorinių bibliotekų."""
    if not path.exists():
        raise MetaApiError(
            f"Nerastas .env failas ({path}). "
            "Sukurkite .env failą su META_ACCESS_TOKEN, IG_ACCOUNT_ID ir FB_PAGE_ID reikšmėmis."
        )

    env_vars: dict[str, str] = {}
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and (
            (value.startswith('"') and value.endswith('"'))
            or (value.startswith("'") and value.endswith("'"))
        ):
            value = value[1:-1]
        env_vars[key] = value
    return env_vars


def save_env_token(new_token: str, path: Path = ENV_PATH) -> None:
    """Atnaujina arba įrašo META_ACCESS_TOKEN tik į lokalų .env failą."""
    cleaned = new_token.strip().strip('"').strip("'")
    if not cleaned:
        raise MetaApiError("Įvestas tuščias Access Token.")

    lines: list[str] = []
    replaced = False
    if path.exists():
        for raw_line in path.read_text(encoding="utf-8").splitlines():
            if raw_line.strip().startswith("META_ACCESS_TOKEN="):
                lines.append(f"META_ACCESS_TOKEN={cleaned}")
                replaced = True
            else:
                lines.append(raw_line)
    if not replaced:
        lines.insert(0, f"META_ACCESS_TOKEN={cleaned}")

    path.write_text("\n".join(lines).rstrip() + "\n", encoding="utf-8")


def redact_url(url: str) -> str:
    """Paslepia access_token reikšmę, kad raktas niekada nepatektų į klaidos pranešimus."""
    return re.sub(r"([?&]access_token=)[^&]+", r"\1***", url)


def is_token_error(error_obj: dict) -> bool:
    code = error_obj.get("code")
    subcode = error_obj.get("error_subcode")
    msg = str(error_obj.get("message", "")).lower()
    if code in (190, 102) or subcode in (463, 467):
        return True
    return any(
        needle in msg
        for needle in (
            "expired",
            "session has expired",
            "invalid oauth",
            "error validating access token",
        )
    )


def api_get(url: str) -> dict:
    """Atlieka TIK GET užklausą į Meta Graph API (strict read-only)."""
    req = urllib.request.Request(
        url,
        headers={"Accept": "application/json"},
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw)
    except urllib.error.HTTPError as err:
        body = ""
        try:
            body = err.read().decode("utf-8", errors="replace")
            payload = json.loads(body)
        except Exception:
            payload = {}

        error_obj = payload.get("error") if isinstance(payload, dict) else None
        if isinstance(error_obj, dict):
            if is_token_error(error_obj):
                raise MetaApiError(
                    "Pasibaigė arba negalioja jūsų Meta Access Token galiojimas!\n"
                    f"Meta API pranešimas: {error_obj.get('message', 'Nežinoma klaida')}\n"
                    f"Sprendimas: Atnaujinkite META_ACCESS_TOKEN reikšmę faile {ENV_PATH} ir bandykite dar kartą.",
                    is_token_error=True,
                ) from err
            if "pages_read_user_content" in str(error_obj.get("message", "")):
                raise MetaApiError(
                    "Trūksta Facebook leidimo `pages_read_user_content` komentarams nuskaityti!\n"
                    f"Meta API pranešimas: {error_obj.get('message', body)}\n"
                    "Sprendimas: Meta Graph API Explorer / programėlėje pridėkite leidimą `pages_read_user_content`, "
                    f"sugeneruokite naują prieigos raktą ir atnaujinkite META_ACCESS_TOKEN faile {ENV_PATH}.",
                    is_permission_error=True,
                ) from err
            raise MetaApiError(
                f"Meta Graph API grąžino klaidą (HTTP {err.code}, kodas {error_obj.get('code')}): "
                f"{error_obj.get('message', body)}"
            ) from err
        raise MetaApiError(f"HTTP {err.code} kreipiantis į {redact_url(url)}: {body}") from err
    except urllib.error.URLError as err:
        raise MetaApiError(
            f"Nepavyko prisijungti prie Meta Graph API ({err.reason}). Patikrinkite interneto ryšį."
        ) from err


def format_caption_preview(text: str | None, max_len: int = 80) -> str:
    if not text:
        return "(be teksto)"
    one_line = " ".join(text.split())
    if len(one_line) <= max_len:
        return one_line
    return one_line[: max_len - 1] + "…"


def choose_platform_interactively() -> str:
    print("\nPasirinkite platformą:")
    print("  [1] Instagram konkursas")
    print("  [2] Facebook konkursas")
    while True:
        try:
            choice = input("Įveskite pasirinkimą (1 arba 2): ").strip()
        except EOFError as err:
            raise MetaApiError("Nepasirinkta platforma.") from err
        if choice == "1":
            return "ig"
        if choice == "2":
            return "fb"
        print("Įveskite 1 (Instagram) arba 2 (Facebook).")


def choose_post_interactively(posts: list[dict]) -> dict:
    while True:
        try:
            choice = input(f"Pasirinkite vieno įrašo numerį (1-{len(posts)}): ").strip()
        except EOFError as err:
            raise MetaApiError("Neįvestas įrašo numeris.") from err
        if choice.isdigit():
            num = int(choice)
            if 1 <= num <= len(posts):
                return posts[num - 1]
        print(f"Įveskite skaičių nuo 1 iki {len(posts)}.")


# ---------------- INSTAGRAM ----------------

def fetch_ig_posts(account_id: str, token: str, api_version: str) -> list[dict]:
    params = urllib.parse.urlencode(
        {
            "fields": "id,caption,comments_count,timestamp",
            "limit": 10,
            "access_token": token,
        }
    )
    url = f"https://graph.facebook.com/{api_version}/{account_id}/media?{params}"
    data = api_get(url)
    posts = data.get("data", [])
    return posts if isinstance(posts, list) else []


def fetch_ig_post_meta(media_id: str, token: str, api_version: str) -> dict:
    params = urllib.parse.urlencode(
        {
            "fields": "id,caption,comments_count,timestamp",
            "access_token": token,
        }
    )
    url = f"https://graph.facebook.com/{api_version}/{media_id}?{params}"
    return api_get(url)


def print_ig_posts(posts: list[dict]) -> None:
    print("\nNaujausi Instagram įrašai (paskutiniai 10):")
    print("-" * 78)
    for idx, post in enumerate(posts, start=1):
        ts = str(post.get("timestamp", ""))[:10]
        count = post.get("comments_count", "?")
        preview = format_caption_preview(post.get("caption"))
        print(f"[{idx}] ({ts}) Komentarų: {count} | ID: {post.get('id')}")
        print(f"    {preview}")
    print("-" * 78)


def fetch_ig_comments(
    media_id: str,
    token: str,
    api_version: str,
    *,
    verbose: bool = True,
) -> list[dict]:
    """Parsiunčia visus Instagram įrašo komentarus KARTU su atsakymais (replies)."""
    params = urllib.parse.urlencode(
        {
            "fields": "id,username,text,timestamp,replies.limit(50){id,username,text,timestamp}",
            "limit": 50,
            "access_token": token,
        }
    )
    next_url: str | None = (
        f"https://graph.facebook.com/{api_version}/{media_id}/comments?{params}"
    )
    seen_urls: set[str] = set()
    seen_ids: set[str] = set()
    comments: list[dict] = []
    page = 0

    def append_item(raw_item: dict) -> None:
        cid = str(raw_item.get("id", "")).strip()
        if cid and cid in seen_ids:
            return
        if cid:
            seen_ids.add(cid)
        comments.append(
            {
                "id": cid,
                "username": str(raw_item.get("username", "")).strip(),
                "text": str(raw_item.get("text", "")),
                "timestamp": str(raw_item.get("timestamp", "")),
                "platform": "instagram",
            }
        )

    while next_url:
        if next_url in seen_urls:
            break
        seen_urls.add(next_url)
        page += 1
        data = api_get(next_url)
        batch = data.get("data", [])
        if isinstance(batch, list):
            for item in batch:
                append_item(item)

                replies_obj = item.get("replies")
                if isinstance(replies_obj, dict):
                    rep_list = replies_obj.get("data", [])
                    if isinstance(rep_list, list):
                        for rep in rep_list:
                            append_item(rep)

                    rep_paging = replies_obj.get("paging") or {}
                    rep_next = rep_paging.get("next") if isinstance(rep_paging, dict) else None
                    rep_seen: set[str] = set()
                    while rep_next:
                        if rep_next in rep_seen:
                            break
                        rep_seen.add(rep_next)
                        rep_data = api_get(rep_next)
                        more_reps = rep_data.get("data", [])
                        if isinstance(more_reps, list):
                            for rep in more_reps:
                                append_item(rep)
                        more_paging = rep_data.get("paging") or {}
                        rep_next = more_paging.get("next") if isinstance(more_paging, dict) else None

        if verbose:
            print(f"Puslapis {page} | Parsiųsta komentarų (su atsakymais): {len(comments)}")
        paging = data.get("paging") or {}
        next_url = paging.get("next") if isinstance(paging, dict) else None

    return comments


# ---------------- FACEBOOK ----------------

def fetch_fb_page_token(page_id: str, user_token: str, api_version: str) -> tuple[str, str]:
    """Atmintyje paima Page Access Token per GET /me/accounts (niekur jo nesaugant diske)."""
    params = urllib.parse.urlencode(
        {
            "fields": "id,name,access_token",
            "access_token": user_token,
        }
    )
    next_url: str | None = f"https://graph.facebook.com/{api_version}/me/accounts?{params}"
    seen_urls: set[str] = set()

    while next_url:
        if next_url in seen_urls:
            break
        seen_urls.add(next_url)
        data = api_get(next_url)
        pages = data.get("data", [])
        if isinstance(pages, list):
            for page in pages:
                if str(page.get("id", "")) == str(page_id):
                    page_token = str(page.get("access_token", "")).strip()
                    page_name = str(page.get("name", "")).strip() or str(page_id)
                    if not page_token:
                        raise MetaApiError(
                            f"Puslapiui {page_name} ({page_id}) Meta API negrąžino access_token."
                        )
                    return page_token, page_name
        paging = data.get("paging") or {}
        next_url = paging.get("next") if isinstance(paging, dict) else None

    raise MetaApiError(
        f"Paskyroje nerastas Facebook puslapis su ID {page_id} per GET /me/accounts. "
        "Patikrinkite FB_PAGE_ID reikšmę .env faile ir ar Access Token turi pages_show_list / pages_read_engagement leidimus."
    )


def fetch_fb_posts(page_id: str, page_token: str, api_version: str) -> list[dict]:
    params = urllib.parse.urlencode(
        {
            "fields": "id,message,created_time",
            "limit": 10,
            "access_token": page_token,
        }
    )
    url = f"https://graph.facebook.com/{api_version}/{page_id}/posts?{params}"
    data = api_get(url)
    posts = data.get("data", [])
    return posts if isinstance(posts, list) else []


def fetch_fb_post_meta(post_id: str, page_token: str, api_version: str) -> dict:
    params = urllib.parse.urlencode(
        {
            "fields": "id,message,created_time",
            "access_token": page_token,
        }
    )
    url = f"https://graph.facebook.com/{api_version}/{post_id}?{params}"
    return api_get(url)


def print_fb_posts(posts: list[dict], page_name: str) -> None:
    print(f"\nNaujausi Facebook puslapio „{page_name}“ įrašai (paskutiniai 10):")
    print("-" * 78)
    for idx, post in enumerate(posts, start=1):
        ts = str(post.get("created_time", ""))[:10]
        preview = format_caption_preview(post.get("message"))
        print(f"[{idx}] ({ts}) ID: {post.get('id')}")
        print(f"    {preview}")
    print("-" * 78)


def fetch_fb_comments(
    post_id: str,
    page_token: str,
    api_version: str,
    *,
    verbose: bool = True,
) -> tuple[list[dict], int]:
    """Parsiunčia visus Facebook komentarus ir atsakymus su filter=stream per visus puslapius."""
    params = urllib.parse.urlencode(
        {
            "fields": "id,from,message,created_time",
            "filter": "stream",
            "limit": 50,
            "access_token": page_token,
        }
    )
    next_url: str | None = (
        f"https://graph.facebook.com/{api_version}/{post_id}/comments?{params}"
    )
    seen_urls: set[str] = set()
    seen_ids: set[str] = set()
    comments: list[dict] = []
    missing_from_count = 0
    page = 0

    while next_url:
        if next_url in seen_urls:
            break
        seen_urls.add(next_url)
        page += 1
        data = api_get(next_url)
        batch = data.get("data", [])
        if isinstance(batch, list):
            for item in batch:
                cid = str(item.get("id", "")).strip()
                if cid and cid in seen_ids:
                    continue
                if cid:
                    seen_ids.add(cid)
                from_obj = item.get("from")
                author_name = ""
                if isinstance(from_obj, dict):
                    author_name = str(from_obj.get("name", "")).strip()
                if not author_name:
                    missing_from_count += 1
                comments.append(
                    {
                        "id": cid,
                        "username": author_name,
                        "text": str(item.get("message", "")),
                        "timestamp": str(item.get("created_time", "")),
                        "platform": "facebook",
                    }
                )
        if verbose:
            print(f"Puslapis {page} | Parsiųsta komentarų (su atsakymais): {len(comments)}")
        paging = data.get("paging") or {}
        next_url = paging.get("next") if isinstance(paging, dict) else None

    if verbose and comments and missing_from_count > 0:
        print(
            f"\nPERSPĖJIMAS: {missing_from_count} iš {len(comments)} komentarų neturi autoriaus vardo (`from.name`).\n"
            "Norint matyti Facebook komentatorių vardus, Meta programėlėje / prieigos rakte būtina pridėti "
            "`pages_read_user_content` leidimą ir atnaujinti META_ACCESS_TOKEN faile .env.",
            file=sys.stderr,
        )

    return comments, missing_from_count


# ---------------- IŠSAUGOJIMAS ----------------

def save_outputs(
    json_path: Path,
    csv_path: Path,
    platform: str,
    post: dict,
    comments: list[dict],
) -> None:
    caption = post.get("caption") if platform == "instagram" else post.get("message")
    post_ts = post.get("timestamp") if platform == "instagram" else post.get("created_time")

    payload = {
        "platform": platform,
        "post_id": str(post.get("id", "")),
        "caption": caption or "",
        "post_timestamp": post_ts or "",
        "fetched_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "total_comments": len(comments),
        "comments": comments,
    }
    json_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    with csv_path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=["id", "username", "text", "timestamp", "platform"],
        )
        writer.writeheader()
        for row in comments:
            writer.writerow(row)


def build_contest_title(raw_text: str | None, max_len: int = 100) -> str:
    if not raw_text:
        return "Konkursas be pavadinimo"
    for raw_line in raw_text.splitlines():
        clean = " ".join(raw_line.split()).strip("\u200b ")
        if clean:
            if len(clean) <= max_len:
                return clean
            return clean[: max_len - 1] + "…"
    return "Konkursas be pavadinimo"


def upsert_prepared_contest(platform: str, post: dict, comments: list[dict]) -> Path:
    """Prideda arba atnaujina konkursą faile data/konkursai.json be jokių tokenų ar privačių ID."""
    CONTESTS_DATA_PATH.parent.mkdir(parents=True, exist_ok=True)

    existing_contests: list[dict] = []
    if CONTESTS_DATA_PATH.exists():
        try:
            loaded = json.loads(CONTESTS_DATA_PATH.read_text(encoding="utf-8"))
            if isinstance(loaded, dict) and isinstance(loaded.get("contests"), list):
                existing_contests = [c for c in loaded["contests"] if isinstance(c, dict)]
        except Exception:
            existing_contests = []

    raw_post_id = str(post.get("id", "")).strip()
    digest = hashlib.sha256(raw_post_id.encode("utf-8")).hexdigest()[:12]
    contest_id = f"{platform}-{digest}"

    caption = post.get("caption") if platform == "instagram" else post.get("message")
    post_ts = post.get("timestamp") if platform == "instagram" else post.get("created_time")
    clean_date = str(post_ts or "")[:10]

    sanitized_comments = [
        {
            "username": str(c.get("username", "")).strip(),
            "text": str(c.get("text", "")),
            "timestamp": str(c.get("timestamp", "")),
        }
        for c in comments
        if str(c.get("username", "")).strip()
    ]

    contest_entry = {
        "id": contest_id,
        "platform": platform,
        "title": build_contest_title(caption),
        "date": clean_date,
        "commentsCount": len(sanitized_comments),
        "comments": sanitized_comments,
    }

    updated_contests = [c for c in existing_contests if c.get("id") != contest_id]
    updated_contests.insert(0, contest_entry)

    catalog = {
        "updatedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        "contests": updated_contests,
    }
    CONTESTS_DATA_PATH.write_text(
        json.dumps(catalog, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return CONTESTS_DATA_PATH


def clear_prepared_contests() -> Path:
    """Išvalo data/konkursai.json sąrašą."""
    CONTESTS_DATA_PATH.parent.mkdir(parents=True, exist_ok=True)
    CONTESTS_DATA_PATH.write_text(
        json.dumps({"updatedAt": None, "contests": []}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return CONTESTS_DATA_PATH


def normalize_platform_arg(raw: str | None) -> str | None:
    if not raw:
        return None
    val = raw.strip().lower()
    if val in ("1", "ig", "instagram"):
        return "ig"
    if val in ("2", "fb", "facebook"):
        return "fb"
    raise MetaApiError("Netinkama --platform reikšmė. Naudokite 'ig' (1) arba 'fb' (2).")


def resolve_selected_post(
    posts: list[dict],
    post_arg: str | None,
    fallback_fetcher,
) -> dict:
    if not post_arg:
        return choose_post_interactively(posts)
    raw_sel = post_arg.strip()
    if raw_sel.isdigit():
        idx = int(raw_sel)
        if 1 <= idx <= len(posts):
            return posts[idx - 1]
    for p in posts:
        if str(p.get("id")) == raw_sel:
            return p
    return fallback_fetcher(raw_sel)


def main() -> None:
    setup_console_utf8()

    arg_parser = argparse.ArgumentParser(
        description="Tik skaitymo (GET-only) skriptas Instagram ir Facebook konkursų komentarams parsiųsti."
    )
    arg_parser.add_argument("--platform", help="Platforma: ig (1) arba fb (2).")
    arg_parser.add_argument("--list", action="store_true", help="Tik atspausdinti įrašų sąrašą ir išeiti.")
    arg_parser.add_argument("--post", help="Įrašo numeris iš sąrašo arba tikslus įrašo ID.")
    args = arg_parser.parse_args()

    try:
        env_vars = load_env(ENV_PATH)
        token = env_vars.get("META_ACCESS_TOKEN", "").strip()
        ig_account_id = env_vars.get("IG_ACCOUNT_ID", "").strip()
        fb_page_id = env_vars.get("FB_PAGE_ID", "").strip()
        api_version = env_vars.get("META_API_VERSION", "v27.0").strip() or "v27.0"

        if not token:
            raise MetaApiError(f"Faile {ENV_PATH} trūksta META_ACCESS_TOKEN.")

        platform = normalize_platform_arg(args.platform) or choose_platform_interactively()

        if platform == "ig":
            if not ig_account_id:
                raise MetaApiError(f"Faile {ENV_PATH} trūksta IG_ACCOUNT_ID.")
            posts = fetch_ig_posts(ig_account_id, token, api_version)
            if not posts:
                print("Nerasta jokių Instagram įrašų šioje paskyroje.")
                return
            print_ig_posts(posts)
            if args.list:
                return
            selected = resolve_selected_post(
                posts,
                args.post,
                lambda mid: fetch_ig_post_meta(mid, token, api_version),
            )
            media_id = str(selected["id"])
            print(f"\nParsiunčiami Instagram komentarai (su atsakymais) įrašui {media_id}...")
            comments = fetch_ig_comments(media_id, token, api_version)
            save_outputs(IG_OUT_JSON, IG_OUT_CSV, "instagram", selected, comments)
            catalog_path = upsert_prepared_contest("instagram", selected, comments)
            out_json, out_csv = IG_OUT_JSON, IG_OUT_CSV
        else:
            if not fb_page_id:
                raise MetaApiError(f"Faile {ENV_PATH} trūksta FB_PAGE_ID.")
            page_token, page_name = fetch_fb_page_token(fb_page_id, token, api_version)
            posts = fetch_fb_posts(fb_page_id, page_token, api_version)
            if not posts:
                print(f"Nerasta jokių Facebook įrašų puslapyje {page_name} ({fb_page_id}).")
                return
            print_fb_posts(posts, page_name)
            if args.list:
                return
            selected = resolve_selected_post(
                posts,
                args.post,
                lambda pid: fetch_fb_post_meta(pid, page_token, api_version),
            )
            post_id = str(selected["id"])
            print(f"\nParsiunčiami Facebook komentarai (su atsakymais) įrašui {post_id}...")
            comments, _ = fetch_fb_comments(post_id, page_token, api_version)
            save_outputs(FB_OUT_JSON, FB_OUT_CSV, "facebook", selected, comments)
            catalog_path = upsert_prepared_contest("facebook", selected, comments)
            out_json, out_csv = FB_OUT_JSON, FB_OUT_CSV

        print(f"\nBaigta! Išsaugota komentarų: {len(comments)}")
        print(f"- Paruošti konkursai (GitHub): {catalog_path}")
        print(f"- Lokali JSON kopija:          {out_json}")
        print(f"- Lokali CSV kopija:           {out_csv}")
        print("Atlikę git commit & push, konkursą iškart matysite svetainėje!")
    except MetaApiError as err:
        print(f"\nKLAIDA: {err}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
