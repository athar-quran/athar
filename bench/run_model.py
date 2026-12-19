"""Transcribe every benchmark clip with one model and time it. Usage: run_model.py <model> <data_dir> <out_dir>
Writes <out_dir>/<model>.jsonl (one line per clip) and <out_dir>/<model>.meta.json (load time, latency, versions)."""
import json
import platform
import statistics
import sys
import tempfile
import time
from pathlib import Path

import numpy as np
import soundfile as sf

SR = 16000
# whisper-large is slow on a CPU runner: it gets a fixed subset (first N clips of every group/sub, by id)
CAP = {"whisper-large-v3-turbo": 8, "whisper-base-ar-quran": 8}  # ~24 s per clip on the runner: full set would pass the 3 h limit
# Whisper can be far slower still: stop transcribing after this many seconds and score the clips done (partial result kept)
BUDGET_S = {"whisper-large-v3-turbo": 50 * 60, "whisper-base-ar-quran": 50 * 60}
MAX_NEW = 220
STATS = {"windows": 0, "capped": 0}  # Whisper only: 30 s windows decoded / windows that hit the token cap


def peak_ram_mb():
    try:
        import resource  # Linux runner: ru_maxrss is in KiB
        return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024)
    except Exception:
        return None


def load(name):
    try:
        import torch
        torch.set_num_threads(4)
    except ImportError:
        pass
    if name == "quran-asr-small":
        import sherpa_onnx
        from huggingface_hub import snapshot_download
        d = snapshot_download("Abdou/quran-asr-small", allow_patterns=["model.int8.onnx", "tokens.txt"])
        rec = sherpa_onnx.OfflineRecognizer.from_zipformer_ctc(model=f"{d}/model.int8.onnx", tokens=f"{d}/tokens.txt", num_threads=4)

        def f(x):
            s = rec.create_stream()
            s.accept_waveform(SR, x)
            rec.decode_stream(s)
            return s.result.text.replace("▁", " ")
        return f
    if name == "nvidia-fastconformer-ar":
        import nemo.collections.asr as nemo_asr
        m = nemo_asr.models.EncDecHybridRNNTCTCBPEModel.from_pretrained(model_name="nvidia/stt_ar_fastconformer_hybrid_large_pcd_v1.0")
        m.eval()
        tmp = Path(tempfile.mkdtemp())

        def f(x):
            p = tmp / "x.wav"
            sf.write(p, x, SR)
            o = m.transcribe([str(p)], batch_size=1, verbose=False)
            if isinstance(o, tuple):
                o = o[0]
            o = o[0]
            return getattr(o, "text", o)
        return f
    if name == "quran-fastconformer-ctc":
        from huggingface_hub import snapshot_download
        d = snapshot_download("mrmuminov/quran-fastconformer-ctc-ar",
                              allow_patterns=["config.yaml", "model.safetensors", "vocab.json", "code/quranic/*"])
        sys.path.insert(0, f"{d}/code")
        from quranic.model import CharCtc
        from quranic.vocab import Vocab
        model = CharCtc.from_release(d, "cpu")
        vocab = Vocab.load(Path(d) / "vocab.json")

        def f(x):
            with torch.inference_mode():
                w = torch.from_numpy(x).unsqueeze(0)
                lp, ol = model(w, torch.tensor([w.shape[1]]))
                ids = lp[0, : int(ol[0])].argmax(-1).tolist()
            return vocab.decode_ctc(ids)
        return f
    if name in ("whisper-base-ar-quran", "whisper-large-v3-turbo"):
        # plain generate on 30-second windows (the pipeline's experimental chunking stalled on the old checkpoint)
        from transformers import WhisperForConditionalGeneration, WhisperProcessor
        mid = {"whisper-base-ar-quran": "tarteel-ai/whisper-base-ar-quran", "whisper-large-v3-turbo": "openai/whisper-large-v3-turbo"}[name]
        proc = WhisperProcessor.from_pretrained(mid)
        model = WhisperForConditionalGeneration.from_pretrained(mid, torch_dtype=torch.float32).eval()  # CPU: no half precision
        # one length limit only: the checkpoints also carry max_length (1024 / 448), which clashed with max_new_tokens
        # and printed a warning on every call. 220 new tokens is well above the longest 30 s window of recitation.
        model.generation_config.max_length = None
        state = {"lang": True}

        def gen(feats):
            if state["lang"]:
                try:
                    ids = model.generate(feats, language="ar", task="transcribe", max_new_tokens=MAX_NEW)
                except (ValueError, TypeError, KeyError):
                    state["lang"] = False  # old checkpoint: its own config already fixes Arabic transcription
            if not state["lang"]:
                ids = model.generate(feats, max_new_tokens=MAX_NEW)
            STATS["windows"] += 1
            if ids.shape[-1] >= MAX_NEW:  # hit the cap: the model was looping on repeated text
                STATS["capped"] += 1
            return ids

        def f(x):
            out = []
            for i in range(0, len(x), 30 * SR):
                seg = x[i: i + 30 * SR]
                if len(seg) < SR // 2:
                    continue
                feats = proc(seg, sampling_rate=SR, return_tensors="pt").input_features
                with torch.inference_mode():
                    ids = gen(feats)
                out.append(proc.batch_decode(ids, skip_special_tokens=True)[0])
            return " ".join(out)
        return f
    raise SystemExit(f"unknown model {name}")


def main():
    name, data, outd = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
    outd.mkdir(parents=True, exist_ok=True)
    man = [json.loads(l) for l in open(data / "manifest.jsonl", encoding="utf-8")]
    if name in CAP:
        seen, keep = {}, []
        for m in sorted(man, key=lambda m: m["id"]):
            k = (m["group"], m["sub"])
            seen[k] = seen.get(k, 0) + 1
            if seen[k] <= CAP[name]:
                keep.append((seen[k], m["group"], m["sub"], m["id"], m))
        # round-robin over kinds, so a run stopped by the time budget still covers every kind of clip
        man = [t[-1] for t in sorted(keep, key=lambda t: t[:4])]
    t0 = time.time()
    f = load(name)
    load_s = time.time() - t0
    f(np.zeros(SR, dtype=np.float32))  # warm-up
    audio_s = proc_s = 0.0
    failed = 0
    done = 0
    budget = BUDGET_S.get(name)
    t_start = time.time()
    stopped = False
    with open(outd / f"{name}.jsonl", "w", encoding="utf-8", buffering=1) as o:
        for n, m in enumerate(man):
            if budget and time.time() - t_start > budget:
                stopped = True
                print(f"{name}: time budget reached after {done}/{len(man)} clips; scoring the clips done so far")
                break
            x, sr = sf.read(data / "clips" / f"{m['id']}.wav", dtype="float32")
            t = time.perf_counter()
            try:
                hyp = f(x)
            except Exception as e:
                hyp, failed = None, failed + 1
                print(f"clip {m['id']} failed: {type(e).__name__}")
            dt = time.perf_counter() - t
            audio_s += len(x) / SR
            proc_s += dt
            o.write(json.dumps({"id": m["id"], "hyp": hyp, "sec": round(dt, 4)}, ensure_ascii=False) + "\n")
            done += 1
            if done % 5 == 0 or done == 1:
                print(f"{name}: {done}/{len(man)} clips done, {time.time() - t_start:.0f} s elapsed, "
                      f"last clip {dt:.1f} s for {len(x) / SR:.1f} s of audio"
                      + (f", windows {STATS['windows']} (hit token cap {STATS['capped']})" if STATS["windows"] else ""))
    # latency: time to decode the last 2, 5 and 10 seconds of audio (what a server re-decodes during reading)
    lat = {}
    slow = bool(budget)
    longs = [m for m in man if m["group"] == "clean" and m["dur"] >= 10][: 3 if slow else 8]
    for win in (2, 5, 10):
        ts = []
        for m in longs:
            x, _ = sf.read(data / "clips" / f"{m['id']}.wav", dtype="float32")
            seg = x[: win * SR]
            for _ in range(1 if slow else 3):
                t = time.perf_counter()
                f(seg)
                ts.append(time.perf_counter() - t)
        lat[f"{win}s"] = round(statistics.median(ts) * 1000) if ts else None
    try:
        import torch
        threads = torch.get_num_threads()
    except ImportError:
        threads = 4
    meta = {"model": name, "clips": done, "clips_planned": len(man), "stopped_at_budget": stopped, "failed": failed, "windows": STATS["windows"], "windows_hit_cap": STATS["capped"], "load_s": round(load_s, 1), "audio_s": round(audio_s, 1),
            "proc_s": round(proc_s, 1), "rtf": round(proc_s / max(audio_s, 1e-9), 4), "decode_ms": lat,
            "cpu": platform.processor() or platform.machine(), "threads": threads, "python": platform.python_version(),
            "peak_ram_mb": peak_ram_mb()}
    (outd / f"{name}.meta.json").write_text(json.dumps(meta, indent=1))
    print(json.dumps(meta))


if __name__ == "__main__":
    main()
