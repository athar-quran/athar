"""The app's sound features (web/asr/core.js, Kaldi fbank) in PyTorch, so a model trained here runs in the app unchanged.
Self-test against the same Kaldi reference the app is tested with:  python training/features.py"""
import json
import math
from pathlib import Path

import torch

SR, HOP, WIN, NFFT, NMEL = 16000, 160, 400, 512, 80


def _mel(f):
    return 1127 * math.log(1 + f / 700)


def mel_bank():
    lo, hi = _mel(20), _mel(SR / 2 - 400)
    d = (hi - lo) / (NMEL + 1)
    b = torch.zeros(NMEL, NFFT // 2)
    for k in range(NMEL):
        left, c, r = lo + k * d, lo + (k + 1) * d, lo + (k + 2) * d
        for i in range(NFFT // 2):
            m = _mel(i * SR / NFFT)
            if left < m < r:
                b[k, i] = (m - left) / (c - left) if m <= c else (r - m) / (r - c)
    return b


class AppFbank(torch.nn.Module):
    """[B, samples], [B] -> [B, 80, frames], [B] : one frame per 10 ms, povey window, no normalisation, like the app."""

    def __init__(self):
        super().__init__()
        n = torch.arange(WIN, dtype=torch.float64)
        self.register_buffer("win", ((0.5 - 0.5 * torch.cos(2 * math.pi * n / (WIN - 1))) ** 0.85).float(), persistent=False)
        self.register_buffer("bank", mel_bank().float(), persistent=False)

    @torch.no_grad()
    def one(self, x):
        n = (len(x) + HOP // 2) // HOP
        i = (torch.arange(n, device=x.device)[:, None] * HOP + HOP // 2 - WIN // 2) + torch.arange(WIN, device=x.device)[None]
        i = i % (2 * len(x))  # mirror at both ends, edge sample repeated
        f = x[torch.where(i < len(x), i, 2 * len(x) - 1 - i)]
        f = f - f.mean(1, keepdim=True)
        f = torch.cat([f[:, :1] * (1 - 0.97), f[:, 1:] - 0.97 * f[:, :-1]], 1) * self.win
        p = torch.fft.rfft(f, NFFT).abs().pow(2)[:, : NFFT // 2]
        return (p @ self.bank.T).clamp_min(1.1920928955078125e-7).log().T

    @torch.no_grad()
    def forward(self, input_signal, length):
        with torch.autocast(input_signal.device.type, enabled=False):
            fs = [self.one(x[:n].float()) for x, n in zip(input_signal, length.tolist())]
        out = input_signal.new_zeros(len(fs), NMEL, max(f.shape[1] for f in fs))
        for k, f in enumerate(fs):
            out[k, :, : f.shape[1]] = f
        return out, torch.tensor([f.shape[1] for f in fs], device=length.device)


if __name__ == "__main__":
    ref = json.loads((Path(__file__).resolve().parent.parent / "tests/data/fbank-ref.json").read_text())
    t = torch.arange(16000, dtype=torch.float64) / 16000
    i = torch.arange(16000, dtype=torch.float64)
    x = (0.3 * torch.sin(2 * math.pi * (200 * t + 900 * t * t)) + 0.05 * torch.sin(i * i * 0.37)).float()
    f = AppFbank().one(x)
    worst = max(abs(f[b, int(r)].item() - v) for r, row in ref["rows"].items() for b, v in enumerate(row))
    assert f.shape[1] == ref["frames"] and worst < 0.01, (f.shape, worst)
    print("features match the app, worst difference", round(worst, 5))
