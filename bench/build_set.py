"""Builds the real-audio test set for the ATHAR speech benchmark (deterministic, seed fixed).

Sources (audio is never uploaded or published; only clip ids, texts and numbers leave the runner):
  * everyayah.com per-ayah recordings of 8 professional reciters (likely in most models' training data)
  * word timings from cpfair/quran-align (CC BY 4.0) to cut words for deliberate memorisation mistakes
  * RetaSy/quranic_audio_dataset: real phone recordings by non-Arabic learners, labelled correct/in_correct

Output: <out>/clips/*.wav (16 kHz mono) and <out>/manifest.jsonl
"""
import io
import json
import os
import subprocess
import sys
import tarfile
import time
import zipfile
from pathlib import Path

import numpy as np
import requests
import soundfile as sf
from scipy import signal

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import BASMALA_TOKENS, Canon, load_quran  # noqa: E402

SR = 16000
SEED = int(os.environ.get("ATHAR_SEED", 20261219))  # another seed = other ayahs: a set nothing was tuned on
RECITERS = [
    "Alafasy_128kbps", "Husary_64kbps", "Minshawy_Murattal_128kbps", "Abdul_Basit_Murattal_64kbps",
    "Saood_ash-Shuraym_128kbps", "Abu_Bakr_Ash-Shaatree_128kbps", "Mohammad_al_Tablaway_128kbps", "Hani_Rifai_192kbps",
]
UA = {"User-Agent": "athar-speech-benchmark/1.0 (research, low volume)"}
MISTAKES = ["wrong_word", "skip_word", "reorder", "repeat", "hesitation", "forgot_end"]
NOISES = ["white10", "babble10", "brown5", "phone", "reverb"]


def get(url, tries=4):
    for t in range(tries):
        try:
            r = requests.get(url, headers=UA, timeout=60)
            if r.status_code == 200:
                return r.content
            if r.status_code == 404:
                return None
        except requests.RequestException:
            pass
        time.sleep(2 * (t + 1))
    return None


def decode(data, suffix=".mp3"):
    """Decode through a temporary file (some phone formats cannot be read from a pipe)."""
    import tempfile
    with tempfile.NamedTemporaryFile(suffix=suffix) as f:
        f.write(data)
        f.flush()
        p = subprocess.run(["ffmpeg", "-v", "error", "-i", f.name, "-ac", "1", "-ar", str(SR), "-f", "f32le", "pipe:1"],
                           capture_output=True, check=True)
    return np.frombuffer(p.stdout, dtype=np.float32).copy()


def cpfair_timings(work):
    """{folder: {(s,a): [[ws,we,start_ms,end_ms],...]}} from the quran-align release assets."""
    d = work / "cpfair"
    d.mkdir(parents=True, exist_ok=True)
    # fixed release asset (the GitHub API is rate-limited on shared runners)
    url = "https://github.com/cpfair/quran-align/releases/download/release-2016-11-24/quran-align-data-2016-11-24.zip"
    for a in [{"name": url.rsplit("/", 1)[1], "browser_download_url": url}]:
        f = d / a["name"]
        if not f.exists():
            data = get(a["browser_download_url"])
            if not data:
                raise SystemExit("word timing zip could not be downloaded")
            f.write_bytes(data)
        if f.suffix == ".zip":
            zipfile.ZipFile(f).extractall(d)
        elif f.name.endswith((".tar.gz", ".tgz", ".tar.bz2", ".tar.xz")):
            tarfile.open(f).extractall(d)
    files = [p for p in d.rglob("*") if p.is_file() and not p.name.startswith("._") and "__MACOSX" not in p.parts
             and not p.name.endswith(".zip")]
    print("cpfair files:", sorted(p.name for p in files)[:40])
    out = {}
    for folder in RECITERS:
        hit = [p for p in files if folder.lower() in p.name.lower()]
        if not hit:
            print(f"::warning::no cpfair timing file for {folder}")
            continue
        raw = hit[0].read_bytes().decode("utf-8-sig", errors="replace").strip()
        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            data = []
            for l in raw.splitlines():
                try:
                    data.append(json.loads(l.strip().rstrip(",")))
                except json.JSONDecodeError:
                    pass
        if isinstance(data, dict):
            data = data.get("data") or list(data.values())
        data = [e for e in data if isinstance(e, dict) and e.get("segments")]
        if not data:
            print(f"::warning::no usable timing in {hit[0].name}")
            continue
        out[folder] = {(e["surah"], e["ayah"]): e["segments"] for e in data}
    print("timing loaded for", len(out), "reciters")
    if len(out) < 6:
        raise SystemExit("too few reciters with word timing; stopping instead of building a weak test set")
    return out


def single_word_segments(segs, ntok):
    """Index word -> (start_ms, end_ms) for segments that cover exactly one word, monotonic only."""
    m, last = {}, -1
    for ws, we, st, en in segs:
        if st < last - 60 or en <= st or we > ntok:
            return {}
        last = en
        if we - ws == 1:
            m[ws] = (st, en)
    return m


def cut(ms):
    return int(round(ms * SR / 1000.0))


def join(*parts):
    """Concatenate with 5 ms crossfades to avoid clicks."""
    f = int(0.005 * SR)
    out = parts[0].astype(np.float32)
    for p in parts[1:]:
        p = p.astype(np.float32)
        if len(out) > f and len(p) > f:
            r = np.linspace(0, 1, f, dtype=np.float32)
            mid = out[-f:] * (1 - r) + p[:f] * r
            out = np.concatenate([out[:-f], mid, p[f:]])
        else:
            out = np.concatenate([out, p])
    return out


def silence(sec, rng):
    return (rng.standard_normal(int(sec * SR)) * 1e-4).astype(np.float32)


def add_noise(x, n, snr, rng):
    n = np.resize(n, len(x)).astype(np.float64)
    px, pn = np.mean(x.astype(np.float64) ** 2) + 1e-12, np.mean(n ** 2) + 1e-12
    return (x + n * np.sqrt(px / (pn * 10 ** (snr / 10)))).astype(np.float32)


def degrade(x, kind, rng, babble_src):
    if kind == "white10":
        return add_noise(x, rng.standard_normal(len(x)), 10, rng)
    if kind == "brown5":
        b = np.cumsum(rng.standard_normal(len(x)))
        b = b - np.convolve(b, np.ones(801) / 801, mode="same")
        return add_noise(x, b, 5, rng)
    if kind == "babble10":
        mix = np.zeros(len(x))
        for s in babble_src:
            mix += np.resize(s, len(x)) / (np.std(s) + 1e-9)
        return add_noise(x, mix, 10, rng)
    if kind == "phone":
        b, a = signal.butter(4, [300, 3400], btype="band", fs=SR)
        y = signal.lfilter(b, a, x)
        y = signal.resample_poly(signal.resample_poly(y, 1, 2), 2, 1)[: len(x)]
        y = y / (np.max(np.abs(y)) + 1e-9) * 0.9
        mu = 255.0
        q = np.sign(y) * np.log1p(mu * np.abs(y)) / np.log1p(mu)
        q = np.round(q * 127) / 127
        y = np.sign(q) * ((1 + mu) ** np.abs(q) - 1) / mu
        return add_noise(y.astype(np.float32), rng.standard_normal(len(y)), 25, rng)
    if kind == "reverb":
        t = np.arange(int(0.6 * SR)) / SR
        rir = rng.standard_normal(len(t)) * np.exp(-6.9 * t / 0.6)
        rir[0] = 1.0
        y = signal.fftconvolve(x, rir)[: len(x)]
        return (y / (np.max(np.abs(y)) + 1e-9) * 0.9).astype(np.float32)
    raise ValueError(kind)


def main():
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "bench-data")
    clips = out / "clips"
    clips.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(SEED)
    quran = load_quran()
    canon = Canon(quran)
    timing = cpfair_timings(out)
    manifest = []

    def save(cid, wav, group, sub, reciter, s, a, said, intended, errs):
        sf.write(clips / f"{cid}.wav", np.clip(wav, -1, 1), SR, subtype="PCM_16")
        manifest.append(dict(id=cid, group=group, sub=sub, reciter=reciter, surah=s, ayah=a, said=said,
                             intended=intended, errs=errs, dur=round(len(wav) / SR, 2)))

    # candidate ayahs: not the first ayah (basmala handling differs per reciter), 8-30 words, no muqatta'at
    keys = sorted(k for k, t in quran.items() if k[1] > 1 and 8 <= len(t) <= 30 and k != (42, 2)
                  and (k[0], k[1] + 2) in quran)
    audio_cache = {}

    def ayah_audio(folder, s, a):
        k = (folder, s, a)
        if k not in audio_cache:
            data = get(f"https://everyayah.com/data/{folder}/{s:03d}{a:03d}.mp3")
            audio_cache[k] = decode(data) if data else None
            time.sleep(0.15)
        return audio_cache[k]

    clean_pool = {}
    for r_i, folder in enumerate(RECITERS):
        tm = timing.get(folder, {})
        picks = [keys[i] for i in rng.choice(len(keys), size=60, replace=False)]
        got = []
        for (s, a) in picks:
            if len(got) >= 25:
                break
            segs = single_word_segments(tm.get((s, a), []), len(quran[(s, a)]))
            x = ayah_audio(folder, s, a)
            if x is None or len(x) < SR or len(segs) < 5:
                continue
            got.append((s, a, x, segs))
        print(f"{folder}: {len(got)} ayahs with audio and word timing")
        clean_pool[folder] = got
        for n, (s, a, x, segs) in enumerate(got):
            toks = quran[(s, a)]
            ref = canon.words(toks)
            base = f"{r_i}_{s:03d}_{a:03d}"
            if n < 15:
                save(f"clean_{base}", x, "clean", "studio", folder, s, a, ref, ref, [])
            if n < 5:
                # start in the middle of the ayah (recite from anywhere)
                w0 = min(k for k in segs if k >= 2) if any(k >= 2 for k in segs) else None
                if w0 is not None:
                    said = canon.words(toks[w0:])
                    save(f"mid_{base}", x[before(x, segs, w0):], "midstart", "studio", folder, s, a, said, said, [])
            if n >= 15:
                for t_i in range(2):
                    kind = MISTAKES[(n * 2 + t_i + r_i) % len(MISTAKES)]
                    res = make_mistake(kind, x, toks, segs, canon, rng, got, n)
                    if res:
                        wav, said, errs = res
                        save(f"err_{kind}_{base}", wav, "mistake", kind, folder, s, a, said, ref, errs)

    # noise and microphone conditions on 5 clean ayahs per reciter
    for r_i, folder in enumerate(RECITERS):
        others = [clean_pool[f][0][2] for f in RECITERS if f != folder and clean_pool.get(f)][:3]
        for n, (s, a, x, segs) in enumerate(clean_pool.get(folder, [])[:5]):
            ref = canon.words(quran[(s, a)])
            for kind in NOISES:
                save(f"noise_{kind}_{r_i}_{s:03d}_{a:03d}", degrade(x, kind, rng, others), "noise", kind, folder, s, a, ref, ref, [])

    # three ayahs in a row with the microphone on (control) and the same with the middle ayah skipped
    for r_i, folder in enumerate(RECITERS):
        for (s, a, _x, _sg) in clean_pool.get(folder, [])[5:8]:
            xs = [ayah_audio(folder, s, a + d) for d in range(3)]
            if any(v is None for v in xs):
                continue
            refs = [canon.words(quran[(s, a + d)]) for d in range(3)]
            gap = silence(0.6, rng)
            full = refs[0] + refs[1] + refs[2]
            save(f"multi_{r_i}_{s:03d}_{a:03d}", join(xs[0], gap, xs[1], gap, xs[2]), "multi", "3ayahs", folder, s, a, full, full, [])
            save(f"err_skip_ayah_{r_i}_{s:03d}_{a:03d}", join(xs[0], gap, xs[2]), "mistake", "skip_ayah", folder, s, a,
                 refs[0] + refs[2], full, [{"type": "skip_ayah", "pos": len(refs[0]), "len": len(refs[1])}])

    if not os.environ.get("ATHAR_NO_LEARNERS"):
        learners(out, quran, canon, save, rng)

    with open(out / "manifest.jsonl", "w", encoding="utf-8") as f:
        for m in manifest:
            f.write(json.dumps(m, ensure_ascii=False) + "\n")
    from collections import Counter
    c = Counter((m["group"], m["sub"]) for m in manifest)
    print("clips:", len(manifest), dict(sorted((f"{g}/{s}", n) for (g, s), n in c.items())))
    print("audio hours:", round(sum(m["dur"] for m in manifest) / 3600, 2))


def before(x, segs, k):
    """Cut point just before word k: the quietest 20 ms between the end of word k-1 and the start of word k."""
    st = segs[k][0]
    prev_end = segs[k - 1][1] if (k - 1) in segs else st - 150
    lo, hi = min(prev_end, st) - 40, max(prev_end, st) + 40
    a, b = max(0, cut(lo)), min(len(x), cut(hi))
    fr = 320
    if b - a < fr + 80:
        return cut(st)
    best, pos = None, a
    for p in range(a, b - fr, 80):
        en = float(np.mean(x[p:p + fr] ** 2))
        if best is None or en < best:
            best, pos = en, p + fr // 2
    return pos


def after(x, segs, k):
    """Cut point just after word k."""
    if (k + 1) in segs:
        return before(x, segs, k + 1)
    return min(len(x), cut(segs[k][1] + 60))


def make_mistake(kind, x, toks, segs, canon, rng, pool, n):
    """Cut real recorded words to make one deliberate memorisation mistake. Returns (wav, said_words, errs).
    Cuts are placed at the quietest point between words, so no half words are left behind."""
    ref = canon.words(toks)
    if len(ref) != len(toks):
        return None  # keep token and word positions identical
    ks = sorted(k for k in segs if 1 <= k < len(toks) - 1)
    if not ks:
        return None
    i = int(ks[len(ks) // 2])
    st, en = before(x, segs, i), after(x, segs, i)
    if kind == "skip_word":
        return join(x[:st], x[en:]), ref[:i] + ref[i + 1:], [{"type": "skip_word", "pos": i}]
    if kind == "hesitation":
        return join(x[:en], silence(2.5, rng), x[en:]), ref, [{"type": "hesitation", "pos": i + 1}]
    if kind == "forgot_end":
        m = max(2, int(len(ref) * 0.6))
        keep = [k for k in range(m) if k in segs]
        if not keep:
            return None
        last = max(keep)
        return join(x[:after(x, segs, last)], silence(2.0, rng)), ref[:last + 1], [{"type": "forgot_end", "pos": last + 1}]
    if kind == "repeat":
        if i - 1 not in segs:
            return None
        s0 = before(x, segs, i - 1)
        return join(x[:en], silence(0.25, rng), x[s0:]), ref[:i + 1] + ref[i - 1:], [{"type": "repeat", "pos": i}]
    if kind == "reorder":
        if i + 1 not in segs or ref[i] == ref[i + 1]:
            return None
        s2, e2 = before(x, segs, i + 1), after(x, segs, i + 1)
        return join(x[:st], x[s2:e2], x[st:s2], x[e2:]), ref[:i] + [ref[i + 1], ref[i]] + ref[i + 2:], [{"type": "reorder", "pos": i}]
    if kind == "wrong_word":
        # a real word by the same reciter from another ayah, different from the expected word
        for j in rng.permutation(len(pool)):
            if j == n:
                continue
            s2, a2, x2, segs2 = pool[j]
            cands = [k for k in segs2 if 1 <= k]
            rng.shuffle(cands)
            for k in cands:
                w2 = canon.word(load_quran_cached()[(s2, a2)][k])
                if w2 and w2 != ref[i] and len(w2) >= 3:
                    donor = x2[before(x2, segs2, k):after(x2, segs2, k)]
                    return join(x[:st], donor, x[en:]), ref[:i] + [w2] + ref[i + 1:], [{"type": "wrong_word", "pos": i}]
        return None
    raise ValueError(kind)

_Q = None


def load_quran_cached():
    global _Q
    if _Q is None:
        _Q = load_quran()
    return _Q


def learners(out, quran, canon, save, rng):
    """Real learner phone recordings (RetaSy). Labels: correct / in_correct (by crowd annotators)."""
    try:
        from huggingface_hub import HfApi, hf_hub_download
        import pyarrow.parquet as pq
        repo = "RetaSy/quranic_audio_dataset"
        files = sorted(f for f in HfApi().list_repo_files(repo, repo_type="dataset") if f.endswith(".parquet"))
        rows = []
        for fn in files:
            t = pq.read_table(hf_hub_download(repo, fn, repo_type="dataset"),
                              columns=["audio", "Surah", "Aya", "final_label", "duration_ms"])
            rows.extend(t.to_pylist())
            if len(rows) > 3000:
                break
    except Exception as e:  # dataset unavailable: the report will say so
        print(f"::warning::learner dataset not loaded: {type(e).__name__}")
        return
    by_text = {}
    for (s0, a0), toks0 in quran.items():
        if a0 == 1 and s0 not in (1, 9):
            toks0 = toks0[BASMALA_TOKENS:]
        by_text.setdefault(" ".join(canon.words(toks0)), []).append((s0, a0))
    want = {"correct": 150, "in_correct": 100}
    got = {"correct": 0, "in_correct": 0}
    order = rng.permutation(len(rows))
    bad = 0
    from collections import Counter
    why = Counter()
    print("learner labels:", dict(Counter(r.get("final_label") for r in rows)))
    print("learner samples (surah, aya, ms, audio keys):",
          [(r.get("Surah"), r.get("Aya"), r.get("duration_ms"), sorted((r.get("audio") or {}).keys())) for r in rows[:6]])
    for idx in order:
        r = rows[int(idx)]
        lab = r.get("final_label")
        if lab not in want or got[lab] >= want[lab]:
            continue
        # the dataset's "Aya" field is the verse text: find its number by exact word match with our own mushaf text
        hits = by_text.get(" ".join(canon.words(str(r.get("Aya") or ""))))
        if not hits:
            bad += 1
            continue
        s, a = hits[0]
        if (s, a) not in quran:
            why["not in quran"] += 1
            continue
        if not (1500 <= (r.get("duration_ms") or 0) <= 25000):
            why["duration"] += 1
            continue
        toks = quran[(s, a)]
        if a == 1 and s not in (1, 9):
            toks = toks[BASMALA_TOKENS:]
        ref = canon.words(toks)
        if len(ref) < 2:
            continue
        au = r["audio"] or {}
        path = str(au.get("path") or "")
        suffix = os.path.splitext(path)[1] or ".wav"
        try:
            x = decode(au.get("bytes") or b"", suffix)
        except subprocess.CalledProcessError:
            why["decode " + suffix] += 1
            continue
        if len(x) < SR:
            why["too short"] += 1
            continue
        got[lab] += 1
        save(f"learner_{lab}_{got[lab]:03d}", x, "learner", lab, "learner", s, a, ref if lab == "correct" else None, ref, [])
    print(f"learner clips: {got} (rows read {len(rows)}, text not matched to an ayah {bad}, skipped {dict(why)})")


if __name__ == "__main__":
    main()
