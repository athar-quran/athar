"""Shared text tools for the ATHAR speech benchmark: normalisation, word alignment,
memorisation-error detection and surah/ayah lookup. The same code scores every model."""
import json
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
QURAN_TXT = ROOT / "tools" / "data" / "tajweed" / "quran-uthmani.txt"  # Tanzil Uthmani, 6236 lines "s|a|text"

DIAC = re.compile("[\u0610-\u061A\u064B-\u065F\u06D6-\u06ED\u0640]")
NONLETTER = re.compile("[^\u0621-\u063A\u0641-\u064A]")
BASMALA_TOKENS = 4  # first 4 tokens of ayah 1 in every surah except 1 and 9


def _base(w):
    w = unicodedata.normalize("NFC", w)
    for a, b in (("ٱ", "ا"), ("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ى", "ي"), ("ة", "ه"), ("ؤ", "و"), ("ئ", "ي"), ("ی", "ي"), ("ک", "ك"), ("ہ", "ه")):
        w = w.replace(a, b)
    return w


def _clean(w):
    w = NONLETTER.sub("", DIAC.sub("", w)).replace("ء", "")
    return re.sub("ا+", "ا", w)


def variants(w):
    """Two spellings of one word: dagger alef dropped (v1) or written as alef (v2, closer to standard spelling)."""
    b = _base(w)
    v1 = _clean(b.replace("\u0670", ""))
    v2 = re.sub("[وي]\u0670", "ا", b).replace("\u0670", "ا")
    return v1, _clean(v2)


def load_quran():
    """{(s,a): [tokens]} from the Tanzil file, split on spaces exactly like cpfair/quran-align."""
    q = {}
    for line in QURAN_TXT.read_text(encoding="utf-8").splitlines():
        p = line.split("|")
        if len(p) == 3 and p[0].isdigit() and p[1].isdigit():
            q[(int(p[0]), int(p[1]))] = p[2].split()
    assert len(q) == 6236, len(q)
    return q


class Canon:
    """Maps any spelling (Uthmani or standard) to the Uthmani-v1 form when the Quran has a matching word."""

    def __init__(self, quran):
        self.q1 = set()
        self.q2 = {}
        for toks in quran.values():
            for t in toks:
                v1, v2 = variants(t)
                if v1:
                    self.q1.add(v1)
                    self.q2.setdefault(v2, v1)

    def word(self, w):
        v1, v2 = variants(w)
        if not v1:
            return ""
        for v in (v1, v2):
            if v in self.q1:
                return v
            if v in self.q2:
                return self.q2[v]
        return v1

    def words(self, text_or_tokens):
        toks = text_or_tokens.split() if isinstance(text_or_tokens, str) else text_or_tokens
        out = [self.word(t) for t in toks]
        return [w for w in out if w]


BASMALA = ["بسم", "الله", "الرحمن", "الرحيم"]
ISTIADHA = ["اعوذ", "بالله", "من", "الشيطان", "الرجيم"]


def strip_openers(hyp, ref):
    """Drop a spoken isti'adha/basmala at the start when the passage itself does not start with it."""
    changed = True
    while changed and hyp:
        changed = False
        for op in (ISTIADHA, BASMALA):
            if ref[: len(op)] == op:
                continue
            n = len(op)
            if len(hyp) >= n and sum(1 for a, b in zip(hyp[:n], op) if a == b) >= n - 1:
                hyp = hyp[n:]
                changed = True
    return hyp


def align(ref, hyp):
    """Levenshtein alignment on words. Returns ops: (kind, i_ref, j_hyp), kind in eq/sub/del/ins."""
    n, m = len(ref), len(hyp)
    d = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        d[i][0] = i
    for j in range(1, m + 1):
        d[0][j] = j
    for i in range(1, n + 1):
        ri = ref[i - 1]
        row, prev = d[i], d[i - 1]
        for j in range(1, m + 1):
            c = 0 if ri == hyp[j - 1] else 1
            row[j] = min(prev[j - 1] + c, prev[j] + 1, row[j - 1] + 1)
    ops, i, j = [], n, m
    while i > 0 or j > 0:
        if i > 0 and j > 0 and d[i][j] == d[i - 1][j - 1] + (0 if ref[i - 1] == hyp[j - 1] else 1):
            ops.append(("eq" if ref[i - 1] == hyp[j - 1] else "sub", i - 1, j - 1))
            i, j = i - 1, j - 1
        elif i > 0 and d[i][j] == d[i - 1][j] + 1:
            ops.append(("del", i - 1, j))
            i -= 1
        else:
            ops.append(("ins", i, j - 1))
            j -= 1
    ops.reverse()
    return ops


def wer_counts(ref, hyp):
    ops = align(ref, hyp)
    c = Counter(k for k, _, _ in ops)
    return c["sub"] + c["del"] + c["ins"], len(ref)


def detect(ref, hyp):
    """Memorisation events from an alignment of what was heard against the intended passage.
    Event kinds: wrong_word, skip_word, skip_span, stopped_early, reorder, extra_word, repeat (repeat is not an error)."""
    ops = align(ref, hyp)
    ev = []
    used = set()
    # reorder: two adjacent subs that are a swap, or a deleted word re-inserted within 2 words
    for k in range(len(ops) - 1):
        a, b = ops[k], ops[k + 1]
        if a[0] == b[0] == "sub" and hyp[a[2]] == ref[b[1]] and hyp[b[2]] == ref[a[1]]:
            ev.append(("reorder", a[1]))
            used.update((k, k + 1))
    for k, (kind, i, j) in enumerate(ops):
        if kind == "del" and k not in used:
            for k2 in range(k + 1, min(len(ops), k + 4)):
                if ops[k2][0] == "ins" and k2 not in used and hyp[ops[k2][2]] == ref[i]:
                    ev.append(("reorder", i))
                    used.update((k, k2))
                    break
    last_eq = max([k for k, o in enumerate(ops) if o[0] == "eq"], default=-1)
    k = 0
    while k < len(ops):
        kind, i, j = ops[k]
        if k in used or kind == "eq":
            k += 1
            continue
        if kind == "ins":
            # a block of inserted words that is the same stretch of the passage said twice in a row is a repeat,
            # whichever copy the alignment calls "inserted" (the one before or the one after)
            run = k
            while run + 1 < len(ops) and ops[run + 1][0] == "ins" and run + 1 not in used:
                run += 1
            block = [hyp[ops[r][2]] for r in range(k, run + 1)]
            L = len(block)
            if block == ref[max(0, i - L): i] or block == ref[i: i + L]:
                ev.extend(("repeat", i) for _ in block)
            else:
                for w in block:
                    ev.append(("repeat" if w in ref[max(0, i - 4): i + 1] else "extra_word", i))
            k = run
        elif kind == "sub":
            ev.append(("wrong_word", i))
        elif kind == "del":
            run = k
            while run + 1 < len(ops) and ops[run + 1][0] == "del" and run + 1 not in used:
                run += 1
            n = run - k + 1
            if k > last_eq:
                ev.append(("stopped_early", i))
            elif n >= 4:
                ev.append(("skip_span", i))
            else:
                for r in range(k, run + 1):
                    ev.append(("skip_word", ops[r][1]))
            k = run
        k += 1
    return ev


ERROR_KINDS = {"wrong_word", "skip_word", "skip_span", "stopped_early", "reorder", "extra_word"}


class Locator:
    """Find the surah/ayah from the first K heard words, using only the Quran text."""

    def __init__(self, quran, canon):
        self.stream, self.where = [], []
        for (s, a), toks in sorted(quran.items()):
            if a == 1 and s not in (1, 9):
                toks = toks[BASMALA_TOKENS:]
            for w in canon.words(toks):
                self.stream.append(w)
                self.where.append((s, a))
        self.index = defaultdict(list)
        for p, w in enumerate(self.stream):
            self.index[w].append(p)

    def find(self, hyp):
        """Returns ('ok', (s,a)) / ('ambiguous', None) / ('none', None)."""
        K = len(hyp)
        if K == 0:
            return "none", None
        votes = Counter()
        for j, w in enumerate(hyp):
            ps = self.index.get(w, ())
            if len(ps) > 3000:
                continue
            for p in ps:
                votes[p - j] += 1
        best = []
        for start, _ in votes.most_common(40):
            if start < 0:
                continue
            win = self.stream[start : start + K + 2]
            score = K + 2 - len(win) + sum(1 for k, _, _ in align(win, hyp) if k == "eq")
            best.append((score, start))
        if not best:
            return "none", None
        best.sort(reverse=True)
        top = best[0][0]
        if top < max(2, (K + 1) // 2):
            return "none", None
        places = {self.where[s] for sc, s in best if sc == top}
        if len(places) > 1:
            return "ambiguous", None
        return "ok", self.where[best[0][1]]


def read_jsonl(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]
