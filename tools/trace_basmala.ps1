# Traces the outline of web/basmala.png (made by tools/make_basmala.ps1 from Eyad's picture) into a vector path,
# so the splash basmala stays sharp on every phone. It follows the picture's own edges (marching squares on the
# alpha, then light smoothing); nothing is retyped in a font (CLAUDE.md rule 1).
# Usage:  powershell -ExecutionPolicy Bypass -File tools\trace_basmala.ps1
# Output: web/basmala.svg (white, transparent background). index.html carries the same path inline (see -Inline).
param([string]$Root = '', [double]$Eps = 0.45, [double]$Sigma = 1.4)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
if (-not $Root) { $Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path) }
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Collections.Generic; using System.Drawing; using System.Drawing.Imaging; using System.Text; using System.Globalization;
public static class Tracer {
  static double[,] A; static int W, H;
  static double Al(int x, int y) { return (x < 0 || y < 0 || x >= W || y >= H) ? 0 : A[x, y]; }
  public static string Trace(string png, double eps, double sigma, out int w, out int h, out int loops) {
    var b = new Bitmap(png); W = b.Width; H = b.Height; w = W; h = H; A = new double[W, H];
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) A[x, y] = b.GetPixel(x, y).A / 255.0;
    b.Dispose();
    // The screenshot was already enlarged with hard pixel steps; a light blur removes the steps (not the shape) before tracing.
    if (sigma > 0) Blur(sigma);
    // Grid of samples at pixel centres, padded by one empty sample on each side so every outline closes.
    // Cell (i,j) spans samples (i-1..i, j-1..j). Edge ids: horizontal edge between (i-1,j) and (i,j), vertical between (i,j-1) and (i,j).
    var pts = new Dictionary<long, PointF>(); var nb = new Dictionary<long, List<long>>();
    Func<int, int, long> hid = (i, j) => ((long)j * (W + 2) + i) * 2; Func<int, int, long> vid = (i, j) => ((long)j * (W + 2) + i) * 2 + 1;
    const double T = 0.5;
    Action<long, long> seg = (p, q) => { List<long> l; if (!nb.TryGetValue(p, out l)) nb[p] = l = new List<long>(); l.Add(q); if (!nb.TryGetValue(q, out l)) nb[q] = l = new List<long>(); l.Add(p); };
    for (int j = 0; j <= H; j++) for (int i = 0; i <= W; i++) {
      double a = Al(i - 1, j - 1), bb = Al(i, j - 1), c = Al(i, j), d = Al(i - 1, j);  // tl, tr, br, bl
      int k = (a > T ? 8 : 0) | (bb > T ? 4 : 0) | (c > T ? 2 : 0) | (d > T ? 1 : 0);
      if (k == 0 || k == 15) continue;
      float x0 = i - 0.5f, y0 = j - 0.5f;  // sample (i-1,j-1) sits at pixel centre (i-0.5, j-0.5)
      long top = hid(i, j), bot = hid(i, j + 1), lef = vid(i, j), rig = vid(i + 1, j);
      if (!pts.ContainsKey(top)) pts[top] = new PointF(x0 + (float)((T - a) / (bb - a)), y0);
      if (!pts.ContainsKey(bot)) pts[bot] = new PointF(x0 + (float)((T - d) / (c - d)), y0 + 1);
      if (!pts.ContainsKey(lef)) pts[lef] = new PointF(x0, y0 + (float)((T - a) / (d - a)));
      if (!pts.ContainsKey(rig)) pts[rig] = new PointF(x0 + 1, y0 + (float)((T - bb) / (c - bb)));
      bool mid = (a + bb + c + d) / 4 > T;
      switch (k) {
        case 1: case 14: seg(lef, bot); break; case 2: case 13: seg(bot, rig); break; case 3: case 12: seg(lef, rig); break;
        case 4: case 11: seg(top, rig); break; case 6: case 9: seg(top, bot); break; case 7: case 8: seg(lef, top); break;
        case 5: if (mid) { seg(lef, top); seg(bot, rig); } else { seg(lef, bot); seg(top, rig); } break;
        case 10: if (mid) { seg(lef, bot); seg(top, rig); } else { seg(lef, top); seg(bot, rig); } break;
      }
    }
    var used = new HashSet<long>(); var sb = new StringBuilder(); loops = 0; var ci = CultureInfo.InvariantCulture;
    foreach (var start in nb.Keys) {
      if (used.Contains(start)) continue;
      var poly = new List<PointF>(); long prev = -1, cur = start;
      while (true) { used.Add(cur); poly.Add(pts[cur]); long nx = -1; foreach (var q in nb[cur]) if (q != prev && !used.Contains(q)) { nx = q; break; } if (nx < 0) break; prev = cur; cur = nx; }
      if (poly.Count < 4) continue;
      var s = Rdp(poly, eps); if (s.Count < 3) continue; loops++;
      // Smooth: each kept vertex becomes the control point of a quadratic curve between neighbouring midpoints.
      int n = s.Count; Func<int, PointF> M = t => { var p = s[t % n]; var q = s[(t + 1) % n]; return new PointF((p.X + q.X) / 2, (p.Y + q.Y) / 2); };
      var m0 = M(n - 1); sb.Append("M").Append(F(m0.X, ci)).Append(' ').Append(F(m0.Y, ci));
      for (int t = 0; t < n; t++) { var m = M(t); sb.Append("Q").Append(F(s[t].X, ci)).Append(' ').Append(F(s[t].Y, ci)).Append(' ').Append(F(m.X, ci)).Append(' ').Append(F(m.Y, ci)); }
      sb.Append('Z');
    }
    return sb.ToString();
  }
  static void Blur(double s) {
    int r = (int)Math.Ceiling(s * 3); var k = new double[2 * r + 1]; double sum = 0; for (int i = -r; i <= r; i++) { k[i + r] = Math.Exp(-i * i / (2 * s * s)); sum += k[i + r]; } for (int i = 0; i < k.Length; i++) k[i] /= sum;
    var t = new double[W, H];
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { double v = 0; for (int i = -r; i <= r; i++) v += k[i + r] * Al(x + i, y); t[x, y] = v; }
    var o = new double[W, H];
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { double v = 0; for (int i = -r; i <= r; i++) { int yy = y + i; v += k[i + r] * ((yy < 0 || yy >= H) ? 0 : t[x, yy]); } o[x, y] = v; }
    A = o;
  }
  static string F(float v, CultureInfo ci) { return Math.Round(v, 1).ToString(ci); }
  static List<PointF> Rdp(List<PointF> p, double eps) {
    // Closed loop: split at the point farthest from the first, simplify both halves.
    int far = 0; double best = -1; for (int i = 1; i < p.Count; i++) { double dx = p[i].X - p[0].X, dy = p[i].Y - p[0].Y, dd = dx * dx + dy * dy; if (dd > best) { best = dd; far = i; } }
    var a = Simp(p.GetRange(0, far + 1), eps); var b2 = new List<PointF>(p.GetRange(far, p.Count - far)); b2.Add(p[0]); var c = Simp(b2, eps);
    a.RemoveAt(a.Count - 1); c.RemoveAt(c.Count - 1); a.AddRange(c); return a;
  }
  static List<PointF> Simp(List<PointF> p, double eps) {
    if (p.Count < 3) return new List<PointF>(p);
    var keep = new bool[p.Count]; keep[0] = keep[p.Count - 1] = true; var st = new Stack<int[]>(); st.Push(new[] { 0, p.Count - 1 });
    while (st.Count > 0) { var r = st.Pop(); int i0 = r[0], i1 = r[1]; double mx = -1; int ix = -1;
      double ax = p[i0].X, ay = p[i0].Y, bx = p[i1].X, by = p[i1].Y, L = Math.Sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
      for (int i = i0 + 1; i < i1; i++) { double d = L < 1e-6 ? Math.Sqrt((p[i].X - ax) * (p[i].X - ax) + (p[i].Y - ay) * (p[i].Y - ay)) : Math.Abs((bx - ax) * (ay - p[i].Y) - (ax - p[i].X) * (by - ay)) / L; if (d > mx) { mx = d; ix = i; } }
      if (mx > eps) { keep[ix] = true; st.Push(new[] { i0, ix }); st.Push(new[] { ix, i1 }); } }
    var o = new List<PointF>(); for (int i = 0; i < p.Count; i++) if (keep[i]) o.Add(p[i]); return o;
  }
}
'@
$w = 0; $h = 0; $n = 0
$d = [Tracer]::Trace((Join-Path $Root 'web/basmala.png'), $Eps, $Sigma, [ref]$w, [ref]$h, [ref]$n)
$svg = "<svg xmlns=`"http://www.w3.org/2000/svg`" viewBox=`"0 0 $w $h`"><path fill=`"#fff`" fill-rule=`"evenodd`" d=`"$d`"/></svg>"
[IO.File]::WriteAllText((Join-Path $Root 'web/basmala.svg'), $svg, (New-Object System.Text.UTF8Encoding($false)))
"traced $n outlines, ${w}x${h}, $([int]($svg.Length/1024)) KB -> web/basmala.svg"
