# Build web/tafsir/ from the downloaded source files (out/tafsir-src). The wording is never changed.
# <book>.json    name, author, source, licence, "m": text number per ayah (-1 = the source has none), "p": first text number of each part
# <book>-N.json  the texts themselves, in parts of about 1.5 MB, so a phone never loads a whole 35 MB book
# Sources:
#   out/tafsir-src/<edition>/<surah>.json    https://github.com/spa5k/tafsir_api v1.2.3 (built from Tarteel's QUL exports)
#   out/tafsir-src/qenc-<key>/<surah>.json   https://quranenc.com/api/v1/translation/sura/<key>/<surah>
# Usage: powershell -ExecutionPolicy Bypass -File tools\convert_tafsir.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Add-Type -ReferencedAssemblies System.Web.Extensions -TypeDefinition @'
using System; using System.Collections.Generic; using System.IO; using System.Text; using System.Text.RegularExpressions; using System.Web.Script.Serialization;
public static class Tafsir {
  static object Rd(string p){ return new JavaScriptSerializer{ MaxJsonLength=int.MaxValue }.DeserializeObject(File.ReadAllText(p,Encoding.UTF8)); }
  public static string Esc(string s){ StringBuilder b=new StringBuilder("\""); foreach(char c in s){ if(c=='"')b.Append("\\\""); else if(c==(char)92)b.Append((char)92).Append((char)92); else if(c==(char)10)b.Append("\\n"); else if(c==(char)13){} else if(c==(char)9)b.Append("\\t"); else if(c<' ')b.Append(' '); else b.Append(c);} return b.Append('"').ToString(); }
  public static string[][] Quran(string p){ object[] s=(object[])((Dictionary<string,object>)Rd(p))["surahs"]; string[][] r=new string[114][]; for(int i=0;i<114;i++){ object[] a=(object[])((Dictionary<string,object>)s[i])["a"]; r[i]=new string[a.Length]; for(int j=0;j<a.Length;j++)r[i][j]=(string)((object[])a[j])[0]; } return r; }
  public static string[][] Load(string dir,string[][] q,List<string> log){
    string[][] r=new string[114][]; for(int s=1;s<=114;s++){ string[] t=new string[q[s-1].Length]; r[s-1]=t;
      object o=Rd(Path.Combine(dir,s+".json")); object[] rows; bool e=false;
      if(o is Dictionary<string,object>){ Dictionary<string,object> d=(Dictionary<string,object>)o; e=d.ContainsKey("result"); rows=(object[])(e?d["result"]:d["ayahs"]); } else rows=(object[])o;
      foreach(Dictionary<string,object> x in rows){ int a=Convert.ToInt32(x[e?"aya":"ayah"]),ss=Convert.ToInt32(x[e?"sura":"surah"]); string v=Convert.ToString(x[e?"translation":"text"]).Trim();
        if(ss!=s||a<1||a>t.Length)throw new Exception("bad key "+s+" "+ss+":"+a); if(t[a-1]!=null)throw new Exception("duplicate "+s+":"+a);
        if(e&&x.ContainsKey("footnotes")&&Convert.ToString(x["footnotes"]).Trim()!="")log.Add("footnote "+s+":"+a);
        if(v!="")t[a-1]=v; } }
    return r; }
  static int D(string s){ int v=0; foreach(char c in s){ int d=c>='\u0660'&&c<='\u0669'?c-'\u0660':c>='0'&&c<='9'?c-'0':-1; if(d<0)return -1; v=v*10+d; } return v; }
  static string[] W(string s){ StringBuilder b=new StringBuilder(); foreach(char c0 in s){ char c=c0; if("\u0670\u0621\u0622\u0623\u0625\u0627\u0671\u0640".IndexOf(c)>=0)continue; if(c=='\u0649'||c=='\u06CC'||c=='\u0626')c='\u064A'; if(c=='\u0624')c='\u0648'; if(c>='\u0628'&&c<='\u064A')b.Append(c); else if(c<'\u064B'||c>'\u06ED')b.Append(' '); } return b.ToString().Split(new char[]{' '},StringSplitOptions.RemoveEmptyEntries); }
  // Tabari's headings carry the ayah numbers. Where the source tied an ayah to a neighbour's commentary: tie it to the nearby
  // text whose heading names it, or leave it empty. A heading with no commentary under it is left empty too.
  public static void Repair(string[][] t,string[][] q,List<string> log){
    Regex h=new Regex("\u0627\u0644\u0642\u0648\u0644 \u0641\u064A \u062A\u0623\u0648\u064A\u0644 [^\uFD3E\uFD3F]{0,80}[\uFD3E\uFD3F]([^\uFD3E\uFD3F]*)[\uFD3E\uFD3F]"); Regex n=new Regex("[(] *([\u0660-\u0669]+) *[)]");
    for(int s=0;s<114;s++){ string[] o=(string[])t[s].Clone(); Dictionary<string,HashSet<int>> sets=new Dictionary<string,HashSet<int>>();
      foreach(string v in o)if(!sets.ContainsKey(v)){ HashSet<int> z=new HashSet<int>(); foreach(Match m in h.Matches(v))foreach(Match k in n.Matches(m.Groups[1].Value))z.Add(D(k.Groups[1].Value)); sets[v]=h.Replace(v,"").Trim().Length<80?null:z; }
      for(int a=0;a<o.Length;a++){ HashSet<int> set=sets[o[a]]; if(set==null){ t[s][a]=null; log.Add("empty, heading only "+(s+1)+":"+(a+1)); continue; } if(set.Count==0||set.Contains(a+1))continue;
        HashSet<string> words=new HashSet<string>(W(o[a])); int c=0,g=0; foreach(string w in W(q[s][a])){ if(w.Length<2)continue; c++; if(words.Contains(w))g++; } if(c>0&&g*10>=c*7)continue;
        string to=null; for(int j=Math.Max(0,a-14);j<Math.Min(o.Length,a+15);j++){ HashSet<int> z=sets[o[j]]; if(z!=null&&z.Contains(a+1)){ to=o[j]; break; } }
        t[s][a]=to; log.Add((to==null?"empty, other ayah ":"RELINKED ")+(s+1)+":"+(a+1)+" "+g+"/"+c); } } }
  public static string Save(string[][] t,string head,string dir,string id){
    StringBuilder m=new StringBuilder(),x=new StringBuilder(); int k=0,cover=0,part=0; long ch=0,total=0; List<string> miss=new List<string>(); List<int> starts=new List<int>(); starts.Add(0); UTF8Encoding u=new UTF8Encoding(false);
    for(int s=0;s<114;s++){ if(s>0)m.Append(','); m.Append('['); string last=null; int lid=-1;
      for(int a=0;a<t[s].Length;a++){ if(a>0)m.Append(','); string v=t[s][a]; if(v==null){ m.Append(-1); miss.Add((s+1)+":"+(a+1)); last=null; continue; }
        cover++; if(v!=last){ if(ch>800000){ File.WriteAllText(Path.Combine(dir,id+"-"+part+".json"),"["+x+"]",u); part++; starts.Add(k); x.Length=0; ch=0; } if(ch>0)x.Append(",\n"); x.Append(Esc(v)); ch+=v.Length; total+=v.Length; lid=k++; last=v; } m.Append(lid); }
      m.Append(']'); }
    File.WriteAllText(Path.Combine(dir,id+"-"+part+".json"),"["+x+"]",u); File.WriteAllText(Path.Combine(dir,id+".json"),"{"+head+",\"ayahs\":"+cover+",\"p\":["+string.Join(",",starts)+"],\n\"m\":["+m+"]}",u);
    return "ayahs "+cover+"/6236, texts "+k+", chars "+total+", parts "+(part+1)+", missing "+miss.Count+(miss.Count>0?" ["+string.Join(" ",miss)+"]":""); }
}
'@
$q = [Tafsir]::Quran((Join-Path $root 'web\quran.json'))
if (($q | ForEach-Object { $_.Length } | Measure-Object -Sum).Sum -ne 6236) { throw 'quran.json is not 6236 ayahs' }
$src = Join-Path $root 'out\tafsir-src'; $out = Join-Path $root 'web\tafsir'
$qul = 'https://qul.tarteel.ai/resources/tafsir/'
$enc = 'إعادة النشر مسموحة بشروط QuranEnc.com: دون تعديل، مع ذكر المصدر ورقم الإصدار'
$lib = 'مكتبة QUL المفتوحة، عبر tafsir_api 1.2.3'
$books = @(
  @('muyassar', 'qenc-arabic_moyassar', 'التفسير الميسر', 'نخبة من العلماء، مجمع الملك فهد لطباعة المصحف الشريف', 'موسوعة القرآن الكريم QuranEnc.com، الإصدار 1.0.1', 'https://quranenc.com/ar/browse/arabic_moyassar', $enc),
  @('mukhtasar', 'qenc-arabic_mokhtasar', 'المختصر في تفسير القرآن الكريم', 'مركز تفسير للدراسات القرآنية', 'موسوعة القرآن الكريم QuranEnc.com، الإصدار 1.0.0', 'https://quranenc.com/ar/browse/arabic_mokhtasar', $enc),
  @('saadi', 'ar-tafsir-as-saadi', 'تفسير السعدي', 'عبد الرحمن بن ناصر السعدي', $lib, ($qul + 'tafsir-as-saadi-arabic'), 'شروط QuranEnc.com كما تذكر مكتبة QUL: دون تعديل، مع ذكر المصدر'),
  @('ibnkathir', 'ar-tafsir-ibn-kathir', 'تفسير ابن كثير', 'إسماعيل بن عمر بن كثير', $lib, ($qul + 'tafsir-ibn-kathir-arabic'), 'ملك عام كما تذكر مكتبة QUL'),
  @('tabari', 'ar-tafsir-al-tabari', 'تفسير الطبري', 'محمد بن جرير الطبري', $lib, ($qul + 'tafsir-al-tabari'), 'ملك عام كما تذكر مكتبة QUL')
)
New-Item -ItemType Directory -Force $out | Out-Null
foreach ($b in $books) {
  $log = New-Object 'Collections.Generic.List[string]'
  $t = [Tafsir]::Load((Join-Path $src $b[1]), $q, $log)
  if ($b[0] -eq 'tabari') { [Tafsir]::Repair($t, $q, $log) }
  $head = '"name":' + [Tafsir]::Esc($b[2]) + ',"author":' + [Tafsir]::Esc($b[3]) + ',"source":' + [Tafsir]::Esc($b[4]) + ',"url":' + [Tafsir]::Esc($b[5]) + ',"licence":' + [Tafsir]::Esc($b[6])
  "$($b[0]): " + [Tafsir]::Save($t, $head, $out, $b[0])
  if ($log.Count) { "   notes $($log.Count): " + ($log -join '; ') }
}
$f = Get-ChildItem $out -File
"files $($f.Count), $([Math]::Round(($f | Measure-Object Length -Sum).Sum / 1MB, 1)) MB, largest $([Math]::Round(($f | Measure-Object Length -Maximum).Maximum / 1MB, 2)) MB"
