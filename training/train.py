"""Trains one architecture and records the run. Same data, letters, features and seed for all, so results compare fairly.

  python training/train.py <data_dir> --arch citrinet|conformer|fastconformer --size small [--epochs 30] [--from model.nemo]

Writes runs/<id>/ (model.nemo, model.onnx, model.int8.onnx, tokens.txt, run.json) and adds a line to
training/experiments.jsonl: data id, code version, library versions, settings and the results on voices never trained on.
The .onnx takes the same inputs as the app's current model (x, x_lens -> log_probs, log_probs_len).
A useful model needs a GPU: see README.md. --smoke only proves that every step works."""
import argparse
import json
import platform
import subprocess
import sys
import time
from pathlib import Path

import torch
from omegaconf import OmegaConf

sys.path.insert(0, str(Path(__file__).resolve().parent))
from features import AppFbank  # noqa: E402
from prepare import LETTERS  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SIZES = {"tiny": (64, 2, 2), "small": (176, 16, 4), "medium": (256, 16, 4), "large": (512, 17, 8)}  # width, layers, heads


def encoder(arch, size):
    d, n, h = SIZES[size]
    if arch == "citrinet":  # 1-D separable convolutions with squeeze-and-excitation, 8x subsampling
        w = {"tiny": 64, "small": 256, "medium": 384, "large": 512}[size]
        b = lambda k, stride=1, rep=5, res=True, f=w, sep=True: dict(filters=f, repeat=rep, kernel=[k], stride=[stride], dilation=[1], dropout=0.0 if size == "tiny" else 0.1,
                                                                    residual=res, separable=sep, se=True, se_context_size=-1, **({"stride_last": True, "residual_mode": "stride_add"} if stride > 1 and res else {}))
        ks = [11, 13, 15] if size == "tiny" else [11, 13, 15, 17, 19, 21, 13, 15, 17, 19, 21, 23, 25, 25, 27, 29, 31, 33, 35, 37, 39]
        down = {0, 1, 2} if size == "tiny" else {0, 6, 13}
        rep = 2 if size == "tiny" else 5
        j = [b(5, rep=1, res=False)] + [b(k, 2 if i in down else 1, rep) for i, k in enumerate(ks)] + [b(41, rep=1, res=False, f=640)]
        return dict(_target_="nemo.collections.asr.modules.ConvASREncoder", feat_in=80, activation="relu", conv_mask=True, jasper=j), 640
    fast = arch == "fastconformer"
    return dict(_target_="nemo.collections.asr.modules.ConformerEncoder", feat_in=80, feat_out=-1, n_layers=n, d_model=d, n_heads=h,
                subsampling="dw_striding" if fast else "striding", subsampling_factor=8 if fast else 4, subsampling_conv_channels=min(256, d),
                ff_expansion_factor=4, conv_kernel_size=9 if fast else 31, self_attention_model="rel_pos", att_context_size=[-1, -1],
                dropout=0.1, dropout_pre_encoder=0.1, dropout_emb=0.0, dropout_att=0.1), d


def ds(path, batch, train):
    return dict(manifest_filepath=str(path), sample_rate=16000, batch_size=batch, shuffle=train, labels=LETTERS + [" "], num_workers=4 if train else 2,
                pin_memory=torch.cuda.is_available(), max_duration=30.0, min_duration=0.5, parser="base", normalize_transcripts=False)


class AppModel(torch.nn.Module):
    """What the app calls: x [B, frames, 80]. Letters are reordered so that blank is 0, as in tokens.txt."""

    def __init__(self, m):
        super().__init__()
        self.e, self.d = m.encoder, m.decoder
        self.order = [len(LETTERS) + 1] + list(range(len(LETTERS) + 1))

    def forward(self, x, x_lens):
        e, n = self.e.forward_internal(x.transpose(1, 2), x_lens) if hasattr(self.e, "forward_internal") else self.e(audio_signal=x.transpose(1, 2), length=x_lens)
        return self.d(encoder_output=e)[..., self.order], n


def wer(refs, hyps):
    e = n = 0
    for r, h in zip(refs, hyps):
        r, h = r.split(), h.split()
        d = list(range(len(h) + 1))
        for i, a in enumerate(r, 1):
            p, d[0] = d[0], i
            for j, b in enumerate(h, 1):
                p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (a != b))
        e, n = e + d[-1], n + len(r)
    return round(100 * e / max(1, n), 2)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("data"); p.add_argument("--arch", required=True, choices=["citrinet", "conformer", "fastconformer"])
    p.add_argument("--size", default="small", choices=list(SIZES)); p.add_argument("--epochs", type=int, default=30)
    p.add_argument("--batch", type=int, default=16); p.add_argument("--lr", type=float, default=1e-3); p.add_argument("--seed", type=int, default=7)
    p.add_argument("--from", dest="init", help="a .nemo encoder to start from (check its licence)"); p.add_argument("--smoke", action="store_true")
    o = p.parse_args()
    if o.smoke:
        o.size, o.epochs, o.batch = "tiny", 1, 4
    import lightning.pytorch as pl
    import nemo
    from nemo.collections.asr.models import EncDecCTCModel
    pl.seed_everything(o.seed)
    data = Path(o.data)
    enc, width = encoder(o.arch, o.size)
    cfg = OmegaConf.create(dict(
        sample_rate=16000, labels=LETTERS + [" "], train_ds=ds(data / "train.jsonl", o.batch, True), validation_ds=ds(data / "valid.jsonl", o.batch, False),
        preprocessor=dict(_target_="nemo.collections.asr.modules.AudioToMelSpectrogramPreprocessor", features=80, sample_rate=16000),
        spec_augment=dict(_target_="nemo.collections.asr.modules.SpectrogramAugmentation", freq_masks=2, time_masks=5, freq_width=27, time_width=0.05),
        encoder=enc, decoder=dict(_target_="nemo.collections.asr.modules.ConvASRDecoder", feat_in=width, num_classes=len(LETTERS) + 1, vocabulary=LETTERS + [" "]),
        optim=dict(name="adamw", lr=o.lr, betas=[0.9, 0.98], weight_decay=1e-3, sched=dict(name="CosineAnnealing", warmup_ratio=0.05, min_lr=1e-6))))
    tr = pl.Trainer(max_epochs=o.epochs, accelerator="auto", devices=1, precision="16-mixed" if torch.cuda.is_available() else 32, logger=False,
                    enable_checkpointing=False, gradient_clip_val=1.0, log_every_n_steps=10, num_sanity_val_steps=0)
    m = EncDecCTCModel(cfg=cfg, trainer=tr)
    m.preprocessor = AppFbank()
    if o.init:
        src = EncDecCTCModel.restore_from(o.init, map_location="cpu") if o.init.endswith(".nemo") else EncDecCTCModel.from_pretrained(o.init, map_location="cpu")
        print("start weights:", m.encoder.load_state_dict(src.encoder.state_dict(), strict=False))
    t0 = time.time(); tr.fit(m); mins = (time.time() - t0) / 60
    rid = time.strftime("%Y%m%d-%H%M%S") + f"-{o.arch}-{o.size}" + ("-smoke" if o.smoke else "")
    out = ROOT / "training/runs" / rid; out.mkdir(parents=True)
    m = m.cpu().eval(); torch.save(m.state_dict(), out / "weights.pt"); (out / "config.yaml").write_text(OmegaConf.to_yaml(cfg), encoding="utf-8")

    # export, then test the exported file itself (not the model in memory)
    import numpy as np, onnxruntime as ort, soundfile as sf
    from onnxruntime.quantization import QuantType, quantize_dynamic
    w = AppModel(m).eval()
    if hasattr(m.encoder, "set_max_audio_length"):
        m.encoder.set_max_audio_length(3000)
    with torch.no_grad():
        torch.onnx.export(w, (torch.randn(1, 400, 80), torch.tensor([400])), str(out / "model.onnx"), input_names=["x", "x_lens"], output_names=["log_probs", "log_probs_len"],
                          dynamic_axes={"x": {0: "N", 1: "T"}, "x_lens": {0: "N"}, "log_probs": {0: "N", 1: "T2"}, "log_probs_len": {0: "N"}}, opset_version=17, dynamo=False)
    quantize_dynamic(str(out / "model.onnx"), str(out / "model.int8.onnx"), weight_type=QuantType.QUInt8, op_types_to_quantize=["MatMul"])
    toks = ["<blk>"] + LETTERS + ["▁"]
    (out / "tokens.txt").write_text("".join(f"{t} {i}\n" for i, t in enumerate(toks)), encoding="utf-8")
    fb, res = AppFbank(), {}
    rows = [json.loads(l) for l in open(data / "test.jsonl", encoding="utf-8")][: 8 if o.smoke else None]
    for name in ("model.onnx", "model.int8.onnx"):
        s, hyps, t, a = ort.InferenceSession(str(out / name), providers=["CPUExecutionProvider"]), [], 0, 0
        for r in rows:
            x = torch.from_numpy(sf.read(r["audio_filepath"], dtype="float32")[0]); f = fb.one(x).T.numpy()[None]
            t1 = time.time(); lp, n = s.run(None, {"x": f, "x_lens": np.array([f.shape[1]], np.int64)}); t += time.time() - t1; a += len(x) / 16000
            ids = lp[0, : int(n[0])].argmax(-1); hyps.append("".join(toks[i] for k, i in enumerate(ids) if i and (k == 0 or i != ids[k - 1])).replace("▁", " "))
        res[name] = {"wer": wer([r["text"] for r in rows], hyps), "clips": len(rows), "rtf_cpu": round(t / max(a, .01), 4), "mb": round((out / name).stat().st_size / 1e6, 1)}
    git = lambda *a: subprocess.run(["git", *a], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    rec = {"id": rid, "smoke": o.smoke, "settings": {k: v for k, v in vars(o).items() if k != "data"}, "params_m": round(sum(x.numel() for x in m.parameters()) / 1e6, 2),
           "data_id": json.loads((data / "data.json").read_text())["data_id"], "code": git("rev-parse", "--short", "HEAD") + ("+changes" if git("status", "--porcelain", "training") else ""),
           "versions": {"nemo": nemo.__version__, "torch": torch.__version__, "python": platform.python_version()}, "device": torch.cuda.get_device_name() if torch.cuda.is_available() else "cpu",
           "train_minutes": round(mins, 1), "test_unseen_reciters": res}
    (out / "run.json").write_text(json.dumps(rec, ensure_ascii=False, indent=1), encoding="utf-8")
    with open(ROOT / "training/experiments.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    print(json.dumps(rec, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
