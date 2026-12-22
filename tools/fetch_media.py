#!/usr/bin/env python3
"""Fetch photos (and DWDS word frequencies) for Ohrwurm, once, on your Mac.

    python3 tools/fetch_media.py            # fetch what's missing
    python3 tools/fetch_media.py --refresh  # fetch everything again
    python3 tools/fetch_media.py --only "der Zug"   # redo one word

Photo source order:
  1. Pexels  (needs PEXELS_API_KEY in .env)      -> downloaded, works offline
  2. Unsplash (needs UNSPLASH_ACCESS_KEY in .env) -> hotlinked, as Unsplash's rules require
  3. Wikimedia Commons (no key)                   -> downloaded, works offline

Keys live only in .env (git-ignored). Nothing secret ends up in the app.
Output: img/words/*.jpg (800x600) and content/media.js (credits + frequencies).
Results are cached in content/media.json, so a word is never looked up twice.
"""
import json, os, re, sys, time, urllib.error, urllib.parse, urllib.request, io

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = "OhrwurmPersonalApp/1.0 (personal language-learning app)"
OUT_W, OUT_H = 800, 600


def load_env():
    env = {}
    p = os.path.join(ROOT, ".env")
    if os.path.exists(p):
        for line in open(p, encoding="utf-8"):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"').strip("'")
    return env


def get(url, headers=None, raw=False, tries=4):
    req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                data = r.read()
            return data if raw else json.loads(data)
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == tries - 1:
                raise
            wait = int(e.headers.get("Retry-After") or 0) or 5 * 2 ** attempt
            print(f"    (rate limited, waiting {wait}s)")
            time.sleep(min(wait, 60))


def slug(s):
    s = s.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def save_jpeg(data, path):
    """Crop to 4:3 and resize to 800x600 so every photo is treated the same."""
    try:
        from PIL import Image
    except ImportError:
        open(path, "wb").write(data)
        return
    im = Image.open(io.BytesIO(data)).convert("RGB")
    w, h = im.size
    target = OUT_W / OUT_H
    if w / h > target:
        nw = int(h * target); im = im.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
    else:
        nh = int(w / target); im = im.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
    im = im.resize((OUT_W, OUT_H), Image.LANCZOS)
    im.save(path, "JPEG", quality=78, optimize=True, progressive=True)


def strip_html(s):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", s or "")).strip()


# ---------- sources ----------
def from_pexels(q, key):
    d = get("https://api.pexels.com/v1/search?" + urllib.parse.urlencode({"query": q, "per_page": 5, "orientation": "landscape"}),
            {"Authorization": key})
    for p in d.get("photos", []):
        return {"src": p["src"]["large"], "credit": p["photographer"], "creditUrl": p["photographer_url"],
                "license": "Pexels License", "source": "Pexels", "sourceUrl": p["url"], "download": True}


def from_pixabay(q, key):
    d = get("https://pixabay.com/api/?" + urllib.parse.urlencode({"key": key, "q": q, "image_type": "photo",
            "orientation": "horizontal", "safesearch": "true", "per_page": 5, "lang": "en"}))
    for p in d.get("hits", []):
        user = p.get("user") or "Pixabay"
        return {"src": p["largeImageURL"], "credit": user,
                "creditUrl": f"https://pixabay.com/users/{user}-{p.get('user_id', '')}/",
                "license": "Pixabay Content License", "source": "Pixabay", "sourceUrl": p["pageURL"], "download": True}


def from_unsplash(q, key):
    d = get("https://api.unsplash.com/search/photos?" + urllib.parse.urlencode({"query": q, "per_page": 5, "orientation": "landscape"}),
            {"Authorization": "Client-ID " + key})
    for p in d.get("results", []):
        try:  # Unsplash asks apps to register a "download" when a photo is used
            get(p["links"]["download_location"], {"Authorization": "Client-ID " + key})
        except Exception:
            pass
        ref = "?utm_source=ohrwurm&utm_medium=referral"
        return {"src": p["urls"]["regular"] + "&w=800&h=600&fit=crop", "credit": p["user"]["name"],
                "creditUrl": p["user"]["links"]["html"] + ref, "license": "Unsplash License", "source": "Unsplash",
                "sourceUrl": "https://unsplash.com/" + ref, "download": False}


OK_LICENSES = re.compile(r"^(CC0|Public domain|PD|CC BY(-SA)? [0-9.]+)", re.I)


NOT_PHOTO = re.compile(r"paint|drawing|illustrat|engraving|lithograph|poster|\bmap\b|logo|diagram|cartoon|clipart|sketch|artwork|museum", re.I)


def from_commons(q):
    for query in (q + ' incategory:"Quality images"', q + " filetype:bitmap"):
        params = {"action": "query", "format": "json", "generator": "search", "gsrsearch": query, "gsrnamespace": 6,
                  "gsrlimit": 25, "prop": "imageinfo", "iiprop": "url|extmetadata|size|mime", "iiurlwidth": 960}
        d = get("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(params))
        pages = sorted(d.get("query", {}).get("pages", {}).values(), key=lambda p: p.get("index", 99))
        for p in pages:
            ii = p["imageinfo"][0]; m = ii.get("extmetadata", {})
            lic = strip_html(m.get("LicenseShortName", {}).get("value", ""))
            cats = m.get("Categories", {}).get("value", "")
            if ii.get("mime") != "image/jpeg" or ii["width"] < 800 or not (0.7 <= ii["width"] / ii["height"] <= 2.4):
                continue
            if not OK_LICENSES.match(lic) or NOT_PHOTO.search(p["title"] + " " + cats):
                continue
            artist = strip_html(m.get("Artist", {}).get("value", "")) or "Unknown"
            return {"src": ii.get("thumburl") or ii["url"], "credit": artist[:60], "creditUrl": ii["descriptionurl"],
                    "license": lic, "source": "Wikimedia Commons", "sourceUrl": ii["descriptionurl"], "download": True}
        time.sleep(1)


def dwds_freq(word):
    lemma = word.split(" / ")[0].split(" ")[-1]
    try:
        return get("https://www.dwds.de/api/frequency/?" + urllib.parse.urlencode({"q": lemma})).get("frequency")
    except Exception:
        return None


def words_from_data():
    src = open(os.path.join(ROOT, "data.js"), encoding="utf-8").read()
    block = src.split("const WORDS = [", 1)[1].split("];", 1)[0]
    return re.findall(r'^\s*\["([^"]+)"', block, re.M)


def main():
    env = load_env()
    args = sys.argv[1:]
    refresh = "--refresh" in args
    only = args[args.index("--only") + 1] if "--only" in args else None
    queries = {k: v for k, v in json.load(open(os.path.join(ROOT, "content/photo-queries.json"), encoding="utf-8")).items() if not k.startswith("_")}
    cache_p = os.path.join(ROOT, "content/media.json")
    cache = json.load(open(cache_p, encoding="utf-8")) if os.path.exists(cache_p) else {"photos": {}, "freq": {}}
    os.makedirs(os.path.join(ROOT, "img/words"), exist_ok=True)

    sources = []
    if env.get("PEXELS_API_KEY"): sources.append(("Pexels", lambda q: from_pexels(q, env["PEXELS_API_KEY"])))
    if env.get("PIXABAY_API_KEY"): sources.append(("Pixabay", lambda q: from_pixabay(q, env["PIXABAY_API_KEY"])))
    if env.get("UNSPLASH_ACCESS_KEY"): sources.append(("Unsplash", lambda q: from_unsplash(q, env["UNSPLASH_ACCESS_KEY"])))
    sources.append(("Wikimedia", from_commons))
    print("Photo sources:", ", ".join(n for n, _ in sources))

    for key, q in queries.items():
        if only and key != only: continue
        cached = cache["photos"].get(key)
        if cached and cached.get("q") == q and not refresh and not only: continue
        hit = None
        for name, fn in sources:
            try:
                hit = fn(q)
            except Exception as e:
                print(f"  {name} failed for {key!r}: {e}")
            if hit: break
        if not hit:
            print(f"  no photo for {key!r} ({q})" + (" — keeping the old one" if cached else "")); continue
        if hit.pop("download"):
            fname = f"img/words/{slug(key)}.jpg"
            save_jpeg(get(hit["src"], raw=True), os.path.join(ROOT, fname))
            hit["src"] = fname
        hit["q"] = q
        cache["photos"][key] = hit
        print(f"  {key:16} <- {hit['source']}: {hit['credit']} ({hit['license']})")
        time.sleep(4)

    for w in words_from_data():
        if w in cache["freq"] and not refresh: continue
        f = dwds_freq(w)
        if f is not None: cache["freq"][w] = f
        time.sleep(0.2)

    json.dump(cache, open(cache_p, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    photos = {k: {kk: vv for kk, vv in v.items() if kk != "q"} for k, v in cache["photos"].items()}
    with open(os.path.join(ROOT, "content/media.js"), "w", encoding="utf-8") as f:
        f.write("// Generated by tools/fetch_media.py — do not edit by hand.\n")
        f.write("const PHOTOS = " + json.dumps(photos, ensure_ascii=False, indent=1) + ";\n")
        f.write("const FREQ = " + json.dumps(cache["freq"], ensure_ascii=False) + ";\n")
    print(f"Done: {len(photos)} photos, {len(cache['freq'])} word frequencies.")


if __name__ == "__main__":
    main()
