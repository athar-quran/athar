"""Convert raw Al-Quran Cloud API exports into the compact files the Athar web app loads.

Usage: python3 -I convert_quran.py <quran-uthmani raw> <ar.muyassar raw> <out_dir>
"""
import json
import sys


def load(path):
    with open(path, encoding="utf-8-sig") as f:
        text = f.read()
    start = text.find("{")  # tolerate a page saved with extra wrapping
    body = json.loads(text[start:text.rfind("}") + 1])
    assert body.get("code") == 200, "API response code is not 200"
    return body["data"]


def main(qpath, tpath, out):
    q, t = load(qpath), load(tpath)
    assert q["edition"]["identifier"] == "quran-uthmani", q["edition"]["identifier"]
    assert t["edition"]["identifier"] == "ar.muyassar", t["edition"]["identifier"]
    qs, ts = q["surahs"], t["surahs"]
    assert len(qs) == 114 and len(ts) == 114
    total = sum(len(s["ayahs"]) for s in qs)
    assert total == 6236, total
    for a, b in zip(qs, ts):
        assert a["number"] == b["number"] and len(a["ayahs"]) == len(b["ayahs"])
    quran = {
        "source": "Al-Quran Cloud API (api.alquran.cloud), edition quran-uthmani (Tanzil Project)",
        "surahs": [
            {
                "n": s["number"], "name": s["name"], "en": s["englishName"],
                "enT": s["englishNameTranslation"], "type": s["revelationType"],
                "a": [[x["text"], x["juz"], x["page"], x["hizbQuarter"]] for x in s["ayahs"]],
            }
            for s in qs
        ],
    }
    tafsir = {
        "source": "Al-Quran Cloud API, edition ar.muyassar (King Fahd Complex)",
        "t": [[x["text"] for x in s["ayahs"]] for s in ts],
    }
    pages = {x[2] for s in quran["surahs"] for x in s["a"]}
    for name, obj in (("quran.json", quran), ("tafsir.json", tafsir)):
        with open(f"{out}/{name}", "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    print(f"ok: 114 surahs, {total} ayahs, pages {min(pages)}-{max(pages)} ({len(pages)})")


if __name__ == "__main__":
    main(*sys.argv[1:4])
