"""Scores every model the same way. Usage: score.py <manifest.jsonl> <results_dir> <out_dir>
Writes summary.json and summary.md (numbers only; no audio, no learner metadata)."""
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

from rapidfuzz.distance import Levenshtein

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import ERROR_KINDS, Canon, Locator, align, detect, load_quran, read_jsonl, strip_openers, wer_counts  # noqa: E402

TYPE_OK = {"wrong_word": {"wrong_word"}, "skip_word": {"skip_word"}, "reorder": {"reorder"},
           "skip_ayah": {"skip_span"}, "forgot_end": {"stopped_early"}}


def close(a, b):
    return a in b or b in a or Levenshtein.distance(a, b) <= 1


def split_sure(ref, hyp, errs):
    """The design's 'uncertain' verdict: a wrong word that is nearly the expected word (one contains the other,
    or one letter apart) or an extra fragment of 1-2 letters is 'say it again', not 'error'. Nothing is accepted
    silently: the app asks the user to repeat, and the same result three times becomes an error."""
    ops = align(ref, hyp)
    near_sub = {i for k, i, j in ops if k == "sub" and close(ref[i], hyp[j])}
    frag_ins = {i for k, i, j in ops if k == "ins" and len(hyp[j]) <= 2}
    sure = [(k, i) for k, i in errs if not ((k == "wrong_word" and i in near_sub) or (k == "extra_word" and i in frag_ins))]
    return sure, [e for e in errs if e not in sure]


def pct(a, b):
    return None if not b else round(100.0 * a / b, 1)


def merge():
    """score.py --merge <dir with summary*.json> <out_dir>: one table for all models."""
    src, outd = Path(sys.argv[2]), Path(sys.argv[3])
    outd.mkdir(parents=True, exist_ok=True)
    allm, clips = {}, 0
    for f in sorted(src.rglob("summary*.json")):
        s = json.loads(f.read_text(encoding="utf-8"))
        allm.update(s["models"])
        clips = max(clips, s["clips"])
    summary = {"clips": clips, "models": allm}
    (outd / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")
    (outd / "summary.md").write_text(to_md(summary), encoding="utf-8")
    print(to_md(summary))


def main():
    if sys.argv[1] == "--merge":
        return merge()
    man ={m["id"]: m for m in read_jsonl(sys.argv[1])}
    resd, outd = Path(sys.argv[2]), Path(sys.argv[3])
    outd.mkdir(parents=True, exist_ok=True)
    quran = load_quran()
    canon = Canon(quran)
    loc = Locator(quran, canon)
    summary = {"clips": len(man), "models": {}}
    for rf in sorted(resd.rglob("*.jsonl")):
        if rf.name == "manifest.jsonl":
            continue
        name = rf.stem
        meta_f = rf.with_name(f"{name}.meta.json")
        meta = json.loads(meta_f.read_text()) if meta_f.exists() else {}
        acc = defaultdict(lambda: [0, 0])  # key -> [errors, ref_words] / [hits, total]
        cer = defaultdict(lambda: [0, 0])
        examples = []
        diag = defaultdict(list)
        learner_stats = defaultdict(lambda: [0, 0, Counter()])
        for r in read_jsonl(rf):
            m = man.get(r["id"])
            if not m:
                continue
            g, sub = m["group"], m["sub"]
            hyp_raw = r["hyp"]
            if hyp_raw is None:
                acc[("failed", g)][0] += 1
                continue
            intended = m["intended"]
            hyp = strip_openers(canon.words(hyp_raw), intended)
            said = m["said"]
            # 1) accuracy against what was actually said
            if said is not None:
                e, n = wer_counts(said, hyp)
                key = f"{g}/{sub}"
                acc[("wer", key)][0] += e
                acc[("wer", key)][1] += n
                a, b = "".join(said), "".join(hyp)
                cer[key][0] += Levenshtein.distance(a, b)
                cer[key][1] += len(a)
                if g in ("clean", "noise", "learner", "multi", "midstart"):
                    acc[("wer", "ALL")][0] += e
                    acc[("wer", "ALL")][1] += n
                    oc = Counter(k for k, _, _ in align(said, hyp))
                    for kind, label in (("sub", "substituted"), ("del", "deleted"), ("ins", "added")):
                        acc[("words_" + label, "ALL")][0] += oc[kind]
                        acc[("words_" + label, "ALL")][1] += n
                    cer["ALL"][0] += Levenshtein.distance(a, b)
                    cer["ALL"][1] += len(a)
            # 2) memorisation verdicts against the intended passage
            ev = detect(intended, hyp)
            errs = [(k, i) for k, i in ev if k in ERROR_KINDS]
            sure, unsure = split_sure(intended, hyp, errs)
            if g == "learner":
                ls = learner_stats[sub]
                ls[0] += len(hyp)
                ls[1] += len(intended)
                ls[2].update(k for k, _ in errs)
            elif errs and len(diag[(g, sub)]) < 3:
                diag[(g, sub)].append((r["id"], errs[:4], " ".join(intended), " ".join(hyp)))
            if g in ("clean", "noise", "multi", "midstart") or (g == "learner" and sub == "correct") or sub == "hesitation":
                key = "hesitation" if sub == "hesitation" else ("learner_correct" if g == "learner" else g)
                acc[("false_alarm_clip", key)][0] += 1 if errs else 0
                acc[("false_alarm_clip", key)][1] += 1
                acc[("false_alarm_word", key)][0] += len(errs)
                acc[("false_alarm_word", key)][1] += len(intended)
                acc[("sure_alarm_clip", key)][0] += 1 if sure else 0
                acc[("sure_alarm_clip", key)][1] += 1
                acc[("ask_again_clip", key)][0] += 1 if (unsure and not sure) else 0
                acc[("ask_again_clip", key)][1] += 1
            if g == "learner" and sub == "in_correct":
                acc[("learner_flagged", "in_correct")][0] += 1 if errs else 0
                acc[("learner_flagged", "in_correct")][1] += 1
                acc[("learner_flagged_sure", "in_correct")][0] += 1 if sure else 0
                acc[("learner_flagged_sure", "in_correct")][1] += 1
            if g == "mistake" and sub not in ("hesitation", "repeat"):
                t = m["errs"][0]
                pos, span = t["pos"], t.get("len", 1)
                lo, hi = pos - 1, pos + span + (1 if sub == "reorder" else 0)
                near = [(k, i) for k, i in errs if lo <= i <= hi]
                if sub == "skip_ayah":
                    near = [(k, i) for k, i in errs if k in ("skip_span", "skip_word") and lo <= i <= hi]
                found = bool(near)
                typed = any(k in TYPE_OK[sub] for k, _ in near)
                far = [x for x in errs if x not in near]
                acc[("detect", sub)][0] += 1 if found else 0
                acc[("detect", sub)][1] += 1
                acc[("type_ok", sub)][0] += 1 if typed else 0
                acc[("type_ok", sub)][1] += 1
                acc[("extra_alarm", sub)][0] += 1 if far else 0
                acc[("extra_alarm", sub)][1] += 1
                acc[("detect_sure", sub)][0] += 1 if any(x in sure for x in near) else 0
                acc[("detect_sure", sub)][1] += 1
                acc[("extra_alarm_sure", sub)][0] += 1 if any(x in sure for x in far) else 0
                acc[("extra_alarm_sure", sub)][1] += 1
                if not found and len(examples) < 12:
                    examples.append({"id": r["id"], "type": sub, "heard": " ".join(hyp)[:200]})
            if sub == "repeat":
                rep = any(k == "repeat" for k, _ in ev)
                acc[("repeat_seen", "repeat")][0] += 1 if rep else 0
                acc[("repeat_seen", "repeat")][1] += 1
                acc[("false_alarm_clip", "repeat")][0] += 1 if errs else 0
                acc[("false_alarm_clip", "repeat")][1] += 1
                acc[("sure_alarm_clip", "repeat")][0] += 1 if sure else 0
                acc[("sure_alarm_clip", "repeat")][1] += 1
                acc[("ask_again_clip", "repeat")][0] += 1 if (unsure and not sure) else 0
                acc[("ask_again_clip", "repeat")][1] += 1
            # 3) finding the surah and ayah from the first K heard words
            if g in ("clean", "noise", "midstart") or (g == "learner" and sub == "correct"):
                lg = "learner" if g == "learner" else ("noise" if g == "noise" else "studio")
                for K in (3, 4, 6, 10):
                    st, where = loc.find(hyp[:K])
                    ok = st == "ok" and where == (m["surah"], m["ayah"])
                    wrong = st == "ok" and not ok
                    for k2, v in (("loc_ok", ok), ("loc_wrong", wrong), ("loc_unsure", st != "ok")):
                        acc[(k2, f"{lg}/K{K}")][0] += 1 if v else 0
                        acc[(k2, f"{lg}/K{K}")][1] += 1
        print(f"== {name}: example verdicts with errors (studio recordings only) ==")
        for key, items in sorted(diag.items()):
            for cid, e, ref_t, hyp_t in items:
                print(f"[{key[0]}/{key[1]}] {cid} {e}\n  ref: {ref_t}\n  hyp: {hyp_t}")
        for sub, (nh, nr, kinds) in learner_stats.items():
            print(f"[learner/{sub}] heard/expected words = {nh}/{nr}; error kinds {dict(kinds)}")
        res = {"meta": meta, "wer": {}, "cer": {}, "metrics": {}, "missed_examples": examples}
        for (kind, key), (a, b) in sorted(acc.items()):
            if kind == "wer":
                res["wer"][key] = {"wer": pct(a, b), "words": b}
            elif kind == "failed":
                res["metrics"][f"failed/{key}"] = a
            else:
                res["metrics"][f"{kind}/{key}"] = {"pct": pct(a, b), "n": b}
        for key, (a, b) in sorted(cer.items()):
            res["cer"][key] = {"cer": pct(a, b), "chars": b}
        summary["models"][name] = res
    (outd / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")
    (outd / "summary.md").write_text(to_md(summary), encoding="utf-8")
    print(to_md(summary))


def to_md(s):
    models = list(s["models"])
    L = [f"# ATHAR speech benchmark ({s['clips']} clips)", ""]

    def table(title, rows):
        L.append(f"## {title}")
        L.append("| | " + " | ".join(models) + " |")
        L.append("|---" * (len(models) + 1) + "|")
        for label, getter in rows:
            vals = []
            for mname in models:
                try:
                    v = getter(s["models"][mname])
                except (KeyError, TypeError):
                    v = None
                vals.append("-" if v is None else str(v))
            L.append(f"| {label} | " + " | ".join(vals) + " |")
        L.append("")

    keys_w = sorted({k for m in s["models"].values() for k in m["wer"]})
    table("Word error rate % (lower is better)", [(k, lambda r, k=k: r["wer"][k]["wer"]) for k in keys_w])
    table("Character error rate % (letters only, spaces ignored)", [(k, lambda r, k=k: r["cer"][k]["cer"]) for k in keys_w])
    keys_m = sorted({k for m in s["models"].values() for k in m["metrics"] if not k.startswith("failed")})
    table("Memorisation checking and surah finding (% of clips)", [(k, lambda r, k=k: r["metrics"][k]["pct"]) for k in keys_m])
    table("Speed on a 4-core CPU runner", [
        ("real-time factor", lambda r: r["meta"]["rtf"]),
        ("decode 2 s (ms)", lambda r: r["meta"]["decode_ms"]["2s"]),
        ("decode 5 s (ms)", lambda r: r["meta"]["decode_ms"]["5s"]),
        ("decode 10 s (ms)", lambda r: r["meta"]["decode_ms"]["10s"]),
        ("clips run", lambda r: r["meta"]["clips"]),
        ("clips failed", lambda r: r["meta"]["failed"]),
        ("load time (s)", lambda r: r["meta"]["load_s"]),
        ("peak RAM (MB)", lambda r: r["meta"]["peak_ram_mb"]),
        ("stopped at time budget", lambda r: r["meta"]["stopped_at_budget"]),
        ("30 s windows / hit token cap", lambda r: f'{r["meta"]["windows"]} / {r["meta"]["windows_hit_cap"]}'),
    ])
    return "\n".join(L)


if __name__ == "__main__":
    main()
