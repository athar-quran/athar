"""Makes the training lists. python training/prepare.py <out_dir> --reciters a,b,c --test-reciters d --ayahs 200

Audio: everyayah.com, one file per ayah. everyayah.com states no licence: get permission from the rights holders before
training a model that will be published or sold. Any other set can be used by writing the same .jsonl lines by hand.
Text: tools/data/tajweed/quran-uthmani.txt (Tanzil), read only, reduced to the 30 letters the engine writes.
Splits: some reciters are never trained on (--test-reciters), and 1 ayah in 10 is never trained on for anybody, so the
test measures new voices AND new text. Files are listed with their SHA-256 in data.json, so a run can be repeated exactly."""
import argparse
import hashlib
import json
import re
import subprocess
import unicodedata
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LETTERS = [l.rsplit(" ", 1)[0] for l in (ROOT / "web/asr/tokens.txt").read_text(encoding="utf-8").splitlines() if l][1:-1]


def spell(t):
    """Uthmani ayah -> letters the engine writes (no harakat)."""
    t = unicodedata.normalize("NFC", t)
    t = re.sub("[وي]\u0670", "ا", t).replace("\u0670", "ا").replace("\u0640\u0654", "ء").replace("\u0654", "ء")
    for a, b in (("ٱ", "ا"), ("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ى", "ي"), ("ة", "ه"), ("ؤ", "ء"), ("ئ", "ء"), ("ی", "ي")):
        t = t.replace(a, b)
    t = "".join(c for c in t if c in LETTERS or c == " ")
    return re.sub("ا+", "ا", re.sub(" +", " ", t)).strip()


def quran():
    q = {}
    for line in (ROOT / "tools/data/tajweed/quran-uthmani.txt").read_text(encoding="utf-8").splitlines():
        p = line.split("|")
        if len(p) == 3 and p[0].isdigit():
            s, a, t = int(p[0]), int(p[1]), p[2]
            if a == 1 and s not in (1, 9):  # the basmala is a separate file there
                t = " ".join(t.split()[4:])
            q[s, a] = spell(t)
    return q


def held_out(s, a):
    return int(hashlib.sha256(f"{s}:{a}".encode()).hexdigest(), 16) % 10 == 0


def fetch(out, r, s, a):
    wav = out / "wav" / r / f"{s:03}{a:03}.wav"
    if wav.exists():
        return
    wav.parent.mkdir(parents=True, exist_ok=True)
    for last in (False, True):
        try:
            mp3 = urllib.request.urlopen(f"https://everyayah.com/data/{r}/{s:03}{a:03}.mp3", timeout=30).read()
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", "pipe:0", "-ac", "1", "-ar", "16000", str(wav)], input=mp3, check=True)
            return
        except (OSError, subprocess.CalledProcessError) as e:
            if last:
                print("skipped", r, s, a, e)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("out"); p.add_argument("--reciters", required=True); p.add_argument("--test-reciters", required=True)
    p.add_argument("--ayahs", type=int, default=6236, help="ayahs per reciter, spread evenly over the Mushaf")
    p.add_argument("--max-seconds", type=float, default=30)
    o = p.parse_args()
    out, q = Path(o.out), quran()
    keys = sorted(q)[:: max(1, len(q) // o.ayahs)][: o.ayahs]
    train, test = o.reciters.split(","), o.test_reciters.split(",")
    assert not set(train) & set(test), "a test reciter must not be trained on"
    with ThreadPoolExecutor(6) as ex:
        list(ex.map(lambda x: fetch(out, *x), [(r, *k) for r in train + test for k in keys if r in train or held_out(*k)]))
    rows, files = {"train": [], "valid": [], "test": []}, {}
    for r in train + test:
        for s, a in keys:
            split = ("test" if held_out(s, a) else None) if r in test else ("valid" if held_out(s, a) else "train")
            if not split:
                continue
            wav = out / "wav" / r / f"{s:03}{a:03}.wav"
            if not wav.exists():
                continue  # the download failed twice; reported by fetch()
            dur = (wav.stat().st_size - 44) / 32000
            if not 0.5 < dur <= o.max_seconds:
                continue
            files[str(wav.relative_to(out))] = hashlib.sha256(wav.read_bytes()).hexdigest()
            rows[split].append({"audio_filepath": str(wav.resolve()), "duration": round(dur, 2), "text": q[s, a], "reciter": r, "surah": s, "ayah": a})
    info = {"train_reciters": train, "test_reciters": test, "ayahs": len(keys), "files": files}
    for k, v in rows.items():
        (out / f"{k}.jsonl").write_text("".join(json.dumps(x, ensure_ascii=False) + "\n" for x in v), encoding="utf-8")
        info[k] = {"clips": len(v), "hours": round(sum(x["duration"] for x in v) / 3600, 3)}
    info["data_id"] = hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()[:12]
    (out / "data.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    print({k: info[k] for k in ("data_id", "train", "valid", "test")})


if __name__ == "__main__":
    main()
