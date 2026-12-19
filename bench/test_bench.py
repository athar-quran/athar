"""Unit tests for the speech benchmark (no models, no audio downloads). Run: python -m unittest bench/test_bench.py
Quran words used here are read from the project's own mushaf file, never typed in."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import common  # noqa: E402
import run_model  # noqa: E402
import score  # noqa: E402


class Alignment(unittest.TestCase):
    def test_wer_counts(self):
        self.assertEqual(common.wer_counts(["a", "b", "c"], ["a", "b", "c"]), (0, 3))
        self.assertEqual(common.wer_counts(["a", "b", "c"], ["a", "x", "c"]), (1, 3))
        self.assertEqual(common.wer_counts(["a", "b", "c"], ["a", "c"]), (1, 3))
        self.assertEqual(common.wer_counts(["a", "b", "c"], ["a", "b", "y", "c"]), (1, 3))

    def test_detect_kinds(self):
        ref = ["w1", "w2", "w3", "w4", "w5", "w6"]
        kinds = lambda hyp: {k for k, _ in common.detect(ref, hyp)}
        self.assertEqual(kinds(ref), set())
        self.assertIn("wrong_word", kinds(["w1", "w2", "zz", "w4", "w5", "w6"]))
        self.assertIn("skip_word", kinds(["w1", "w2", "w4", "w5", "w6"]))
        self.assertIn("reorder", kinds(["w1", "w2", "w4", "w3", "w5", "w6"]))
        self.assertIn("stopped_early", kinds(["w1", "w2", "w3"]))
        rep = common.detect(ref, ["w1", "w2", "w3", "w2", "w3", "w4", "w5", "w6"])
        self.assertTrue(all(k == "repeat" for k, _ in rep) and rep, rep)  # a repeat is never an error
        one = common.detect(ref, ["w1", "w2", "w3", "w3", "w4", "w5", "w6"])
        self.assertTrue(one and all(k == "repeat" for k, _ in one), one)
        # a word that is not in the passage nearby is still an error, also next to a repeat
        self.assertIn("extra_word", kinds(["w1", "w2", "zz", "w3", "w4", "w5", "w6"]))
        self.assertIn("extra_word", kinds(["w1", "w2", "w3", "w2", "w3", "zz", "w4", "w5", "w6"]))


class SureOrAskAgain(unittest.TestCase):
    def test_close(self):
        self.assertTrue(score.close("abcd", "xabcd"))   # one word inside the other
        self.assertTrue(score.close("abcd", "abce"))    # one letter apart
        self.assertFalse(score.close("abcd", "wxyz"))

    def test_split(self):
        ref = ["aaaa", "bbbb", "cccc", "dddd"]
        for hyp, want_sure, want_unsure in (
            (["aaaa", "bbbx", "cccc", "dddd"], 0, 1),          # near-miss word -> say it again
            (["aaaa", "qqqq", "cccc", "dddd"], 1, 0),          # different word -> sure error
            (["aaaa", "bbbb", "z", "cccc", "dddd"], 0, 1),     # 1-letter fragment -> say it again
            (["aaaa", "cccc", "dddd"], 1, 0),                  # skipped word -> sure error
        ):
            errs = [(k, i) for k, i in common.detect(ref, hyp) if k in common.ERROR_KINDS]
            sure, unsure = score.split_sure(ref, hyp, errs)
            self.assertEqual((len(sure), len(unsure)), (want_sure, want_unsure), hyp)


class ScorerEndToEnd(unittest.TestCase):
    """Score a tiny manifest built from the mushaf file and check every metric the report uses is produced."""

    def test_metrics_present(self):
        quran = common.load_quran()
        canon = common.Canon(quran)
        keys = [k for k in sorted(quran) if k[1] > 1 and 10 <= len(quran[k]) <= 20][:3]
        man, hyps = [], []
        for n, (s, a) in enumerate(keys):
            words = canon.words(quran[(s, a)])
            man.append(dict(id=f"clean_{n}", group="clean", sub="studio", surah=s, ayah=a, said=words, intended=words, errs=[], dur=5))
            hyps.append({"id": f"clean_{n}", "hyp": " ".join(words), "sec": 0.1})
        s, a = keys[0]
        words = canon.words(quran[(s, a)])
        said = words[:4] + words[5:]
        man.append(dict(id="err_skip", group="mistake", sub="skip_word", surah=s, ayah=a, said=said, intended=words,
                        errs=[{"type": "skip_word", "pos": 4}], dur=5))
        hyps.append({"id": "err_skip", "hyp": " ".join(said), "sec": 0.1})
        with tempfile.TemporaryDirectory() as t:
            t = Path(t)
            (t / "res").mkdir()
            (t / "manifest.jsonl").write_text("\n".join(json.dumps(m, ensure_ascii=False) for m in man) + "\n", encoding="utf-8")
            (t / "res" / "toy.jsonl").write_text("\n".join(json.dumps(h, ensure_ascii=False) for h in hyps) + "\n", encoding="utf-8")
            (t / "res" / "toy.meta.json").write_text(json.dumps({"rtf": 0.1, "decode_ms": {"2s": 1, "5s": 2, "10s": 3},
                                                                "clips": 4, "failed": 0, "load_s": 1}))
            argv = sys.argv
            sys.argv = ["score.py", str(t / "manifest.jsonl"), str(t / "res"), str(t / "out")]
            try:
                score.main()
            finally:
                sys.argv = argv
            res = json.loads((t / "out" / "summary.json").read_text(encoding="utf-8"))["models"]["toy"]
        self.assertEqual(res["wer"]["clean/studio"]["wer"], 0.0)
        met = res["metrics"]
        for k in ("false_alarm_clip/clean", "sure_alarm_clip/clean", "ask_again_clip/clean", "detect/skip_word",
                  "detect_sure/skip_word", "type_ok/skip_word", "extra_alarm_sure/skip_word",
                  "words_substituted/ALL", "words_deleted/ALL", "words_added/ALL", "loc_ok/studio/K6"):
            self.assertIn(k, met)
        self.assertEqual(met["sure_alarm_clip/clean"]["pct"], 0.0)
        self.assertEqual(met["detect_sure/skip_word"]["pct"], 100.0)
        # an older meta file (no RAM / budget fields) must still print, with "-"
        self.assertIn("| peak RAM (MB) | - |", score.to_md({"clips": 4, "models": {"toy": res}}))


class RunModelLoop(unittest.TestCase):
    """The transcription loop with a fake model: sample cap, round-robin order, time budget, meta fields."""

    def run_fake(self, name, budget=None):
        with tempfile.TemporaryDirectory() as t:
            t = Path(t)
            (t / "clips").mkdir()
            man = []
            for g, sub in (("clean", "studio"), ("noise", "phone"), ("mistake", "skip_word")):
                for i in range(3):
                    cid = f"{g}_{sub}_{i}"
                    sf.write(t / "clips" / f"{cid}.wav", np.zeros(run_model.SR * 11, dtype=np.float32), run_model.SR)
                    man.append(dict(id=cid, group=g, sub=sub, dur=11))
            (t / "manifest.jsonl").write_text("\n".join(json.dumps(m) for m in man) + "\n")
            old = (run_model.load, dict(run_model.CAP), dict(run_model.BUDGET_S), sys.argv)
            run_model.load = lambda n: (lambda x: "a b")
            run_model.CAP[name] = 2
            if budget is not None:
                run_model.BUDGET_S[name] = budget
            sys.argv = ["run_model.py", name, str(t), str(t / "res")]
            try:
                run_model.main()
            finally:
                run_model.load, run_model.CAP, run_model.BUDGET_S, sys.argv = old[0], old[1], old[2], old[3]
            rows = [json.loads(l) for l in (t / "res" / f"{name}.jsonl").read_text().splitlines()]
            meta = json.loads((t / "res" / f"{name}.meta.json").read_text())
        return rows, meta

    def test_cap_and_round_robin(self):
        rows, meta = self.run_fake("fake-model")
        self.assertEqual(len(rows), 6)  # 2 per kind
        self.assertEqual([r["id"].split("_")[0] for r in rows[:3]], ["clean", "mistake", "noise"])  # kinds interleaved
        self.assertEqual((meta["clips"], meta["clips_planned"], meta["stopped_at_budget"]), (6, 6, False))
        for k in ("rtf", "decode_ms", "load_s", "peak_ram_mb", "windows", "windows_hit_cap"):
            self.assertIn(k, meta)

    def test_budget_keeps_partial(self):
        rows, meta = self.run_fake("fake-model", budget=-1)  # budget already used up: stop before the first clip
        self.assertEqual((len(rows), meta["clips"], meta["stopped_at_budget"]), (0, 0, True))

    def test_whisper_settings(self):
        src = (HERE / "run_model.py").read_text(encoding="utf-8")
        self.assertIn("torch_dtype=torch.float32", src)       # whisper-large crashed in half precision on CPU
        self.assertIn("max_new_tokens=MAX_NEW", src)
        self.assertEqual(run_model.CAP.get("whisper-base-ar-quran"), 8)
        self.assertEqual(run_model.CAP.get("whisper-large-v3-turbo"), 8)


if __name__ == "__main__":
    unittest.main()
