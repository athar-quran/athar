# Build web/tajweed.json: tajweed rule ranges on the King Fahd Complex display text (web/hafs.json).
#
# Source (nothing is typed by hand, no rule is guessed here):
#   cpfair/quran-tajweed, output/tajweed.hafs.uthmani-pause-sajdah.json  (CC BY 4.0)
#   https://github.com/cpfair/quran-tajweed  - annotations are Unicode code point offsets in the Tanzil
#   Uthmani text copy published with it: https://github.com/cpfair/quran-tajweed/files/7281388/quran-uthmani.txt
#
# The Tanzil text and the Complex text use different encodings (hamza seats, sukun, small letters), so every
# annotation is carried over letter by letter: both texts are split into letters (a base letter plus its marks),
# the letter sequences of each ayah are aligned, and an annotation is kept only if every letter it covers maps
# to one letter of the Complex text, in order and next to each other. Anything else is dropped and counted.
#
# Optional -Ref: the AlQuran Cloud "quran-tajweed" edition (api.alquran.cloud/v1/quran/quran-tajweed), used
# only to measure agreement with a second, independent tajweed source. Nothing from it goes into the output.
#
# Usage: powershell -ExecutionPolicy Bypass -File tools\convert_tajweed.ps1 -Src <tajweed json> -Text <quran-uthmani.txt> [-Ref <quran-tajweed json>] [-Check]
#   -Check: build in memory and compare with the existing web/tajweed.json (exit 1 if different).
param([Parameter(Mandatory=$true)][string]$Src, [Parameter(Mandatory=$true)][string]$Text, [string]$Ref = '', [string]$Root = '', [switch]$Check)
$ErrorActionPreference = 'Stop'
if (-not $Root) { $Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path) }

$cs = @'
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

// Minimal JSON reader (objects, arrays, strings, numbers, true/false/null): the same on Windows PowerShell 5.1 and PowerShell 7.
public class MiniJson {
  string s; int i;
  public static object Parse(string text) { var m = new MiniJson(); m.s = text; m.i = 0; var v = m.Val(); return v; }
  void Ws() { while (i < s.Length && (s[i] == ' ' || s[i] == '\n' || s[i] == '\r' || s[i] == '\t' || s[i] == '\uFEFF')) i++; }
  object Val() {
    Ws(); char c = s[i];
    if (c == '{') { i++; var d = new Dictionary<string, object>(); Ws(); if (s[i] == '}') { i++; return d; }
      while (true) { Ws(); string k = Str(); Ws(); i++; d[k] = Val(); Ws(); if (s[i] == ',') { i++; continue; } i++; return d; } }
    if (c == '[') { i++; var l = new List<object>(); Ws(); if (s[i] == ']') { i++; return l.ToArray(); }
      while (true) { l.Add(Val()); Ws(); if (s[i] == ',') { i++; continue; } i++; return l.ToArray(); } }
    if (c == '"') return Str();
    if (c == 't') { i += 4; return true; }
    if (c == 'f') { i += 5; return false; }
    if (c == 'n') { i += 4; return null; }
    int st = i; while (i < s.Length && "+-0123456789.eE".IndexOf(s[i]) >= 0) i++;
    return double.Parse(s.Substring(st, i - st), System.Globalization.CultureInfo.InvariantCulture);
  }
  string Str() {
    i++; var b = new StringBuilder();
    while (s[i] != '"') {
      if (s[i] == '\\') { i++; char e = s[i];
        if (e == 'u') { b.Append((char)Convert.ToInt32(s.Substring(i + 1, 4), 16)); i += 5; continue; }
        b.Append(e == 'n' ? '\n' : e == 't' ? '\t' : e == 'r' ? '\r' : e == 'b' ? '\b' : e == 'f' ? '\f' : e); i++; continue; }
      b.Append(s[i]); i++;
    }
    i++; return b.ToString();
  }
}

public static class Tj {
  public static readonly string[] Rules = {
    "hamzat_wasl","lam_shamsiyyah","silent","madd_2","madd_246","madd_muttasil","madd_munfasil","madd_6",
    "qalqalah","ghunnah","ikhfa","ikhfa_shafawi","iqlab","idghaam_ghunnah","idghaam_no_ghunnah",
    "idghaam_shafawi","idghaam_mutajanisayn","idghaam_mutaqaribayn" };

  // Letters used for alignment: Arabic base letters, alef wasla, tatweel (hamza seat in Tanzil), and the small
  // letters that stand for pronounced vowels (dagger alif, small waw/yaa, small high yaa/noon).
  public static bool IsLetter(char c) {
    int x = c;
    return (x >= 0x0621 && x <= 0x063A) || (x >= 0x0641 && x <= 0x064A) || x == 0x0671 || x == 0x0640 ||
           x == 0x0670 || x == 0x0672 || x == 0x06E5 || x == 0x06E6 || x == 0x06E7 || x == 0x06E8;
  }
  // Signs that belong to the line, not to the letter: pause marks, end of ayah, rub el hizb, sajda, digits.
  public static bool IsSign(char c) {
    int x = c;
    return (x >= 0x06D6 && x <= 0x06DE) || x == 0x06E9 || (x >= 0x0660 && x <= 0x0669) || (x >= 0x06F0 && x <= 0x06F9);
  }
  static char Cls(char c) {
    switch ((int)c) {
      case 0x0627: case 0x0671: case 0x0622: case 0x0623: case 0x0625: return 'A';
      case 0x0649: case 0x064A: return 'Y';
      case 0x0621: case 0x0624: case 0x0626: case 0x0640: return 'H';
      case 0x0670: case 0x0672: return 'a';
      case 0x06E5: return 'w';
      case 0x06E6: case 0x06E7: return 'y';
      case 0x06E8: return 'n';
      default: return c;
    }
  }
  static int Sub(char p, char q) {
    if (p == q) return 0;
    char a = Cls(p), b = Cls(q);
    if (a == b) return 1;
    string pair = a < b ? "" + a + b : "" + b + a;
    switch (pair) {
      case "AH": case "HY": case "Aa": case "ay": case "aY": case "Yy": case "\u0648w": case "\u0646n": case "Ay": return 1;
    }
    return 4;
  }
  static int Ind(char c) { return c == '\u0640' ? 1 : 2; }
  // Kind of a mark, the same in both encodings (Tanzil: U+0652 sukun, U+06DF rounded zero;
  // Complex: U+06E1 sukun, U+0652 rounded zero, open tanween U+08F0-08F2).
  public static char MarkCls(char c, bool complex) {
    switch ((int)c) {
      case 0x064B: case 0x064C: case 0x064D: case 0x08F0: case 0x08F1: case 0x08F2: return 'T';
      case 0x06E2: case 0x06ED: return 'M';
      case 0x0653: return 'D';
      case 0x064E: return 'a'; case 0x064F: return 'u'; case 0x0650: return 'i'; case 0x0651: return 'S';
      case 0x06E1: return 'O';
      case 0x0652: return complex ? 'Z' : 'O';
      case 0x06DF: return complex ? '?' : 'Z';
    }
    return '\0';
  }

  static string Skel(string s) { var b = new StringBuilder(); foreach (var ch in s) if ((ch >= '\u0621' && ch <= '\u063A') || (ch >= '\u0641' && ch <= '\u064A')) b.Append(ch); return b.ToString(); }
  public static List<int> Letters(string s) { var r = new List<int>(); for (int i = 0; i < s.Length; i++) if (IsLetter(s[i])) r.Add(i); return r; }
  // End of the letter starting at p: before the next letter, space, or line sign.
  public static int LetterEnd(string s, int p) { int q = p + 1; while (q < s.Length && !IsLetter(s[q]) && !char.IsWhiteSpace(s[q]) && !IsSign(s[q])) q++; return q; }
  // Owner letter of every char (letter index), -1 for spaces/signs before any letter.
  public static int[] Owner(string s, List<int> L) {
    var o = new int[s.Length]; int k = -1, li = 0;
    for (int i = 0; i < s.Length; i++) {
      if (li < L.Count && L[li] == i) { k = li; li++; }
      else if (char.IsWhiteSpace(s[i])) { o[i] = -1; k = -1; continue; }
      o[i] = k;
    }
    return o;
  }

  // Global alignment of two letter sequences. Returns map[i] = j (letter of B for letter i of A) or -1.
  public static int[] Align(string a, List<int> LA, string b, List<int> LB, out int subs) {
    int n = LA.Count, m = LB.Count; var D = new int[n + 1, m + 1]; var P = new byte[n + 1, m + 1];
    for (int i = 1; i <= n; i++) { D[i, 0] = D[i - 1, 0] + Ind(a[LA[i - 1]]); P[i, 0] = 1; }
    for (int j = 1; j <= m; j++) { D[0, j] = D[0, j - 1] + Ind(b[LB[j - 1]]); P[0, j] = 2; }
    for (int i = 1; i <= n; i++) for (int j = 1; j <= m; j++) {
      char p = a[LA[i - 1]], q = b[LB[j - 1]];
      int best = D[i - 1, j - 1] + Sub(p, q); byte w = 0;
      int u = D[i - 1, j] + Ind(p); if (u < best) { best = u; w = 1; }
      int l = D[i, j - 1] + Ind(q); if (l < best) { best = l; w = 2; }
      D[i, j] = best; P[i, j] = w;
    }
    var map = new int[n]; for (int i = 0; i < n; i++) map[i] = -1; subs = 0;
    int x = n, y = m;
    while (x > 0 || y > 0) {
      byte w = P[x, y];
      if (x > 0 && y > 0 && w == 0) { char p = a[LA[x - 1]], q = b[LB[y - 1]]; if (Sub(p, q) <= 1) { map[x - 1] = y - 1; if (p != q) subs++; } x--; y--; }
      else if (x > 0 && (y == 0 || w == 1)) x--;
      else y--;
    }
    return map;
  }

  public class Result { public string Json; public string Report; public int[][][] Ranges; }

  static Dictionary<string, object>[] Arr(object o) { return ((object[])o).Cast<Dictionary<string, object>>().ToArray(); }

  public static Result Build(string srcJson, string textFile, string hafsJson) {
    
    // Tanzil text used by the annotations
    var T = new Dictionary<string, string>();
    foreach (var line in textFile.Split('\n')) {
      var l = line.TrimEnd('\r'); var parts = l.Split('|'); if (parts.Length != 3) continue;
      int s, a; if (!int.TryParse(parts[0], out s) || !int.TryParse(parts[1], out a)) continue;
      T[s + ":" + a] = parts[2];
    }
    if (T.Count != 6236) throw new Exception("Tanzil text: " + T.Count + " ayahs");
    var hafs = (Dictionary<string, object>)MiniJson.Parse(hafsJson);
    var H = ((object[])hafs["t"]).Select(x => ((object[])x).Cast<string>().ToArray()).ToArray();
    if (H.Length != 114) throw new Exception("hafs.json surahs");
    var src = Arr(MiniJson.Parse(srcJson));
    var byKey = new Dictionary<string, Dictionary<string, object>>();
    foreach (var e in src) byKey[Convert.ToInt32(e["surah"]) + ":" + Convert.ToInt32(e["ayah"])] = e;
    string bsm = T["1:1"] + " ";

    var ranges = new int[114][][];
    var kept = new int[Rules.Length]; var pieces = new int[Rules.Length]; var dropped = new int[Rules.Length]; var total = new int[Rules.Length];
    int totalSubs = 0, basmalaSkipped = 0, overlaps = 0, markMiss = 0; var dropList = new List<string>();
    int ayahs = 0;
    for (int si = 0; si < 114; si++) {
      ranges[si] = new int[H[si].Length][];
      for (int ai = 0; ai < H[si].Length; ai++) {
        ayahs++;
        string key = (si + 1) + ":" + (ai + 1);
        if (!T.ContainsKey(key)) throw new Exception("missing Tanzil " + key);
        string t = T[key], h = H[si][ai]; int shift = 0;
        if (ai == 0 && si != 0 && si != 8) {
          // the basmala is the first four words (95:1 and 97:1 carry an extra shadda on its first letter in this copy)
          int sp = 0, w = 0; while (sp < t.Length && w < 4) { if (t[sp] == ' ') w++; sp++; }
          string b4 = t.Substring(0, sp);
          if (b4.Replace("\u0651\u0650", "\u0650") != bsm) throw new Exception("no basmala in " + key);
          shift = sp;
        }
        string tt = t.Substring(shift);
        var LT = Letters(tt); var LH = Letters(h); int subs;
        var map = Align(tt, LT, h, LH, out subs); totalSubs += subs;
        var own = Owner(tt, LT);
        var outR = new List<int[]>();
        Dictionary<string, object> e; byKey.TryGetValue(key, out e);
        var anns = e == null ? new Dictionary<string, object>[0] : Arr(e["annotations"]);
        foreach (var an in anns.OrderBy(z => Convert.ToInt32(z["start"]))) {
          string rule = (string)an["rule"]; int ri = Array.IndexOf(Rules, rule);
          if (ri < 0) throw new Exception("unknown rule " + rule);
          int st = Convert.ToInt32(an["start"]) - shift, en = Convert.ToInt32(an["end"]) - shift;
          if (en <= 0) { basmalaSkipped++; continue; }
          total[ri]++;
          if (st < 0 || en > tt.Length || st >= en) { dropped[ri]++; dropList.Add(key + " " + rule + " range"); continue; }
          // letters covered: the letter owning the first char (when the range starts on one of its marks, such as
          // a tanween, the small iqlab meem or a vowel before a madd letter), then every letter whose base is inside
          var cov = new List<int>(); char startMark = '\0';
          if (!IsLetter(tt[st]) && own[st] >= 0) { cov.Add(own[st]); startMark = tt[st]; }
          for (int k = 0; k < LT.Count; k++) if (LT[k] >= st && LT[k] < en && !cov.Contains(k)) cov.Add(k);
          if (cov.Count == 0) { dropped[ri]++; dropList.Add(key + " " + rule + " no letter"); continue; }
          bool ok = true; var hj = new List<int>();
          foreach (var k in cov) { if (map[k] < 0) { ok = false; break; } hj.Add(map[k]); }
          if (ok) for (int z = 1; z < hj.Count; z++) if (hj[z] != hj[z - 1] + 1) { ok = false; break; }
          if (!ok) { dropped[ri]++; dropList.Add(key + " " + rule + " unaligned"); continue; }
          int hs = LH[hj[0]], he = LetterEnd(h, LH[hj[hj.Count - 1]]);
          if (startMark != '\0') {
            // start on the same mark in the Complex text; if that letter has no such mark, start at the next letter
            int p = LH[hj[0]], q = LetterEnd(h, p), at = -1; char mc = MarkCls(startMark, false);
            for (int z = p + 1; z < q; z++) if (MarkCls(h[z], true) == mc) { at = z; break; }
            if (at >= 0) hs = at;
            else if (hj.Count > 1) hs = LH[hj[1]];
            else { markMiss++; }
          }
          // pause marks between two words (e.g. tanween, pause sign, next word) keep their own colour: split around them
          int ps = -1;
          for (int z = hs; z <= he; z++) {
            bool sign = z < he && IsSign(h[z]);
            if (z < he && !sign) { if (ps < 0 && !char.IsWhiteSpace(h[z])) ps = z; continue; }
            if (ps >= 0) { int pe = z; while (pe > ps && char.IsWhiteSpace(h[pe - 1])) pe--; if (pe > ps) { outR.Add(new[] { ri, ps, pe }); pieces[ri]++; } ps = -1; }
          }
          kept[ri]++;
        }
        for (int z = 1; z < outR.Count; z++) if (outR[z][1] < outR[z - 1][2]) overlaps++;
        ranges[si][ai] = outR.SelectMany(z => z).ToArray();
      }
    }
    var sb = new StringBuilder();
    sb.Append("{\"source\":\"Tajweed annotations: cpfair/quran-tajweed (github.com/cpfair/quran-tajweed), CC BY 4.0, mapped letter by letter from the Tanzil Uthmani text onto the King Fahd Complex Hafs text of hafs.json by tools/convert_tajweed.ps1. Each ayah is a flat list of [rule, start, end] (code unit offsets in the hafs.json ayah text).\",\"license\":\"CC BY 4.0 (annotations)\",\"rules\":[");
    sb.Append(string.Join(",", Rules.Select(r => "\"" + r + "\"")));
    sb.Append("],\"count\":[").Append(string.Join(",", pieces)).Append("],\"t\":[");
    for (int si = 0; si < 114; si++) {
      if (si > 0) sb.Append(',');
      sb.Append('[');
      for (int ai = 0; ai < ranges[si].Length; ai++) { if (ai > 0) sb.Append(','); sb.Append('[').Append(string.Join(",", ranges[si][ai])).Append(']'); }
      sb.Append(']');
    }
    sb.Append("]}");
    var rep = new StringBuilder();
    rep.AppendLine("ayahs: " + ayahs + "; letter substitutions accepted (hamza seats, small letters): " + totalSubs + "; basmala annotations not used: " + basmalaSkipped + "; overlapping ranges: " + overlaps + "; mark starts without the same mark (whole letter used): " + markMiss);
    for (int i = 0; i < Rules.Length; i++) rep.AppendLine(string.Format("  {0,-22} source {1,6}  kept {2,6}  dropped {3,4}  ranges {4,6}", Rules[i], total[i], kept[i], dropped[i], pieces[i]));
    rep.AppendLine("dropped total: " + dropped.Sum() + (dropList.Count > 0 ? "; first: " + string.Join(" | ", dropList.Take(12)) : ""));
    var res = new Result(); res.Json = sb.ToString(); res.Report = rep.ToString(); res.Ranges = ranges;
    return res;
  }

  // AlQuran Cloud quran-tajweed: "[h:12[ٱ]" / "[l[ل]" markup. Returns, per ayah, plain text + a rule letter per char.
  static void ParseAqc(string s, out string plain, out char[] lab) {
    var p = new StringBuilder(); var l = new List<char>(); int i = 0;
    while (i < s.Length) {
      if (s[i] == '[' && i + 1 < s.Length && char.IsLetter(s[i + 1]) && s[i + 1] < 128) {
        char r = s[i + 1]; int j = s.IndexOf('[', i + 1); int k = s.IndexOf(']', j);
        string inner = s.Substring(j + 1, k - j - 1);
        foreach (var c in inner) { p.Append(c); l.Add(r); }
        i = k + 1; continue;
      }
      p.Append(s[i]); l.Add('.'); i++;
    }
    plain = p.ToString(); lab = l.ToArray();
  }

  public static string Compare(string aqcJson, string hafsJson, int[][][] ranges) {
    
    var hafs = (Dictionary<string, object>)MiniJson.Parse(hafsJson);
    var H = ((object[])hafs["t"]).Select(x => ((object[])x).Cast<string>().ToArray()).ToArray();
    var root = (Dictionary<string, object>)MiniJson.Parse(aqcJson);
    var sur = Arr(((Dictionary<string, object>)root["data"])["surahs"]);
    string bsmPlain = null;
    // per our rule: letters we colour, how many of those AQC also marks (and with which AQC letters)
    var conf = new Dictionary<string, int>(); var ours = new int[Rules.Length]; var agreeAny = new int[Rules.Length];
    var aqcTot = new Dictionary<char, int>(); var aqcHit = new Dictionary<char, int>();
    int unaligned = 0; var samp = new Dictionary<int, int>(); var sampTxt = new StringBuilder();
    for (int si = 0; si < 114; si++) {
      var ay = Arr(sur[si]["ayahs"]);
      for (int ai = 0; ai < ay.Length; ai++) {
        string plain; char[] lab; ParseAqc((string)ay[ai]["text"], out plain, out lab);
        if (si == 0 && ai == 0) bsmPlain = plain;
        int shift = 0;
        if (ai == 0 && si != 0 && si != 8) {
          // AQC keeps the basmala on ayah 1: drop its first four words
          int sp = 0, w = 0; while (sp < plain.Length && w < 4) { if (plain[sp] == ' ') w++; sp++; }
          if (Skel(plain.Substring(0, sp)) == Skel(bsmPlain)) shift = sp;
        }
        string a = plain.Substring(shift); var la = lab.Skip(shift).ToArray();
        string h = H[si][ai]; var LA = Letters(a); var LH = Letters(h); int subs;
        var map = Align(h, LH, a, LA, out subs);
        // AQC rule letters per Hafs letter
        var aq = new char[LH.Count];
        for (int k = 0; k < LH.Count; k++) {
          aq[k] = '.';
          if (map[k] < 0) { unaligned++; continue; }
          int p = LA[map[k]], q = LetterEnd(a, p);
          for (int z = p; z < q; z++) if (la[z] != '.') { aq[k] = la[z]; break; }
          if (aq[k] == '.' && p > 0 && la[p - 1] != '.' && !IsLetter(a[p - 1]) && !char.IsWhiteSpace(a[p - 1])) { }
        }
        // our rule per Hafs letter
        var our = new int[LH.Count]; for (int k = 0; k < our.Length; k++) our[k] = -1;
        var r = ranges[si][ai];
        for (int z = 0; z + 2 < r.Length; z += 3) for (int k = 0; k < LH.Count; k++) if (LH[k] >= r[z + 1] && LH[k] < r[z + 2]) our[k] = r[z];
        // per annotation agreement (any letter of the range marked by AQC with the expected letter)
        for (int z = 0; z + 2 < r.Length; z += 3) {
          int ri = r[z]; ours[ri]++; var seen = new HashSet<char>();
          for (int k = 0; k < LH.Count; k++) if (LH[k] >= r[z + 1] && LH[k] < r[z + 2]) seen.Add(aq[k]);
          string key = Rules[ri] + " -> " + string.Join("", seen.OrderBy(c => c));
          int v; conf.TryGetValue(key, out v); conf[key] = v + 1;
          if (seen.Any(c => Expect(ri).IndexOf(c) >= 0)) agreeAny[ri]++;
          else {
            int sc; samp.TryGetValue(ri, out sc);
            if (sc < 8) {
              samp[ri] = sc + 1;
              int ws = h.LastIndexOf(' ', Math.Max(0, r[z + 1] - 1)) + 1, we = h.IndexOf(' ', r[z + 2]); if (we < 0) we = h.Length;
              int k0 = -1; for (int k = 0; k < LH.Count; k++) if (LH[k] >= ws) { k0 = k; break; }
              string aw = "?";
              if (k0 >= 0 && map[k0] >= 0) { int p = LA[map[k0]]; int e2 = a.IndexOf(' ', p); if (e2 < 0) e2 = a.Length; string raw = (string)ay[ai]["text"]; aw = a.Substring(p, e2 - p); }
              sampTxt.AppendLine("    " + Rules[ri] + " " + (si + 1) + ":" + (ai + 1) + "  ours: " + h.Substring(ws, r[z + 1] - ws) + "<<" + h.Substring(r[z + 1], r[z + 2] - r[z + 1]) + ">>" + h.Substring(r[z + 2], we - r[z + 2]) + "   AQC plain: " + aw);
            }
          }
        }
        // AQC letters that we also colour (any rule of the expected family)
        for (int k = 0; k < LH.Count; k++) if (aq[k] != '.') {
          char c = aq[k]; int v; aqcTot.TryGetValue(c, out v); aqcTot[c] = v + 1;
          bool hit = false;
          for (int dk = -1; dk <= 1 && !hit; dk++) { int kk = k + dk; if (kk >= 0 && kk < LH.Count && our[kk] >= 0 && Expect(our[kk]).IndexOf(c) >= 0) hit = true; }
          if (hit) { aqcHit.TryGetValue(c, out v); aqcHit[c] = v + 1; }
        }
      }
    }
    var sb = new StringBuilder();
    sb.AppendLine("Agreement with AlQuran Cloud quran-tajweed (second published source, probably of the same origin; letters aligned to hafs.json; unaligned letters: " + unaligned + ")");
    sb.AppendLine("  our rule               our ranges   AQC marks the same family on at least one letter");
    for (int i = 0; i < Rules.Length; i++) sb.AppendLine(string.Format("  {0,-22} {1,8}   {2,8}  {3,6:0.0}%", Rules[i], ours[i], agreeAny[i], ours[i] == 0 ? 0 : 100.0 * agreeAny[i] / ours[i]));
    sb.AppendLine("  AQC letter: AQC-marked letters / also coloured by us with the same family (+-1 letter)");
    foreach (var kv in aqcTot.OrderBy(x => x.Key)) { int v; aqcHit.TryGetValue(kv.Key, out v); sb.AppendLine(string.Format("  {0}  {1,8} {2,8}  {3,6:0.0}%", kv.Key, kv.Value, v, 100.0 * v / kv.Value)); }
    sb.AppendLine("  top confusion (our rule -> AQC letters seen on its letters):");
    foreach (var kv in conf.OrderByDescending(x => x.Value).Take(60)) sb.AppendLine(string.Format("    {0,-40} {1}", kv.Key, kv.Value));
    sb.AppendLine("  examples where AQC does not mark the same family:"); sb.Append(sampTxt);
    return sb.ToString();
  }
  // AQC letters that correspond to our rule family (AQC legend: h wasl, s silent, l lam shamsiyyah, n madd 2,
  // p madd 2/4/6 permissible, o madd 4/5 obligatory, m madd 6 necessary, q qalqalah, g ghunnah, f ikhfa,
  // c ikhfa shafawi, i iqlab, a idgham with ghunnah, u idgham without ghunnah, w idgham shafawi,
  // d idgham mutajanisayn, b idgham mutaqaribayn)
  public static string Expect(int ri) {
    switch (Rules[ri]) {
      case "hamzat_wasl": return "h"; case "lam_shamsiyyah": return "l"; case "silent": return "s";
      case "madd_2": return "n"; case "madd_246": return "p"; case "madd_muttasil": return "o"; case "madd_munfasil": return "op";
      case "madd_6": return "m"; case "qalqalah": return "q"; case "ghunnah": return "g"; case "ikhfa": return "f";
      case "ikhfa_shafawi": return "c"; case "iqlab": return "i"; case "idghaam_ghunnah": return "a"; case "idghaam_no_ghunnah": return "u";
      case "idghaam_shafawi": return "w"; case "idghaam_mutajanisayn": return "d"; case "idghaam_mutaqaribayn": return "b";
    }
    return "";
  }
}
'@
if ($PSVersionTable.PSEdition -eq 'Core') { Add-Type -TypeDefinition $cs } else { Add-Type -TypeDefinition $cs -ReferencedAssemblies System.Core }
$u8 = New-Object Text.UTF8Encoding($false)
$hafsJson = [IO.File]::ReadAllText((Join-Path $Root 'web/hafs.json'), $u8)
$r = [Tj]::Build([IO.File]::ReadAllText($Src, $u8), [IO.File]::ReadAllText($Text, $u8), $hafsJson)
$r.Report
if ($Ref) { [Tj]::Compare([IO.File]::ReadAllText($Ref, $u8), $hafsJson, $r.Ranges) }
$dst = Join-Path $Root 'web/tajweed.json'
if ($Check) {
  $old = [IO.File]::ReadAllText($dst, $u8)
  if ($old -ne $r.Json) { 'web/tajweed.json differs from a fresh build'; exit 1 }
  'web/tajweed.json matches a fresh build'
} else {
  [IO.File]::WriteAllText($dst, $r.Json, $u8)
  "wrote web\tajweed.json ($([IO.File]::ReadAllBytes($dst).Length) bytes)"
}
