# Checks the tafsir sources against the Quran text: coverage, and that each ayah's own words appear in the text linked to it.
# Usage: powershell -ExecutionPolicy Bypass -File tools\check_tafsir.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Add-Type -ReferencedAssemblies System.Web.Extensions -TypeDefinition @'
using System; using System.Collections.Generic; using System.IO; using System.Text; using System.Web.Script.Serialization;
public static class Chk {
  static object Rd(string p){ return new JavaScriptSerializer{ MaxJsonLength=int.MaxValue }.DeserializeObject(File.ReadAllText(p,Encoding.UTF8)); }
  // letters only: no marks, one alef, one yeh
  public static string N(string s){ var b=new StringBuilder(); foreach(char c0 in s){ char c=c0; if(c=='\u0670')continue; if("\u0622\u0623\u0625\u0671".IndexOf(c)>=0)c='\u0627'; if(c=='\u0649'||c=='\u06CC'||c=='\u0626')c='\u064A'; if(c=='\u0624')c='\u0648'; if(c=='\u0629')c='\u0647'; if(c>='\u0621'&&c<='\u064A'&&c!='\u0640')b.Append(c); else if(c==' '||c=='\n'||c=='{'||c=='}'||c=='\u060C'||c=='.'||c==':')b.Append(' '); } return b.ToString(); }
  static string Sk(string w){ return w.Replace("\u0627","").Replace("\u0621",""); }
  public static string[][] Quran(string p){ var s=(object[])((Dictionary<string,object>)Rd(p))["surahs"]; var r=new string[114][]; for(int i=0;i<114;i++){ var a=(object[])((Dictionary<string,object>)s[i])["a"]; r[i]=new string[a.Length]; for(int j=0;j<a.Length;j++)r[i][j]=(string)((object[])a[j])[0]; } return r; }
  public static string[][] Mine(string p){ var t=(object[])((Dictionary<string,object>)Rd(p))["t"]; var r=new string[114][]; for(int i=0;i<114;i++){ var a=(object[])t[i]; r[i]=new string[a.Length]; for(int j=0;j<a.Length;j++)r[i][j]=(string)a[j]; } return r; }
  public static string[][] Src(string dir,string[][] q){ var r=new string[114][]; for(int s=1;s<=114;s++){ r[s-1]=new string[q[s-1].Length]; object o=Rd(Path.Combine(dir,s+".json")); bool e=false; object[] rows; if(o is Dictionary<string,object>){ var d=(Dictionary<string,object>)o; e=d.ContainsKey("result"); rows=(object[])(e?d["result"]:d["ayahs"]); } else rows=(object[])o; foreach(Dictionary<string,object> x in rows){ string v=Convert.ToString(x[e?"translation":"text"]).Trim(); if(v!="")r[s-1][Convert.ToInt32(x[e?"aya":"ayah"])-1]=v; } } return r; }
  public static string Match(string[][] q,string[][] t){ int full=0,part=0,low=0,none=0,miss=0; var bad=new List<string>(); var ms=new List<string>();
    for(int s=0;s<114;s++){ string prev=null; HashSet<string> set=null; for(int a=0;a<q[s].Length;a++){ string v=t[s][a]; if(v==null){ miss++; ms.Add((s+1)+":"+(a+1)); continue; }
      if(v!=prev){ set=new HashSet<string>(); foreach(var w in N(v).Split(new[]{' '},StringSplitOptions.RemoveEmptyEntries))set.Add(Sk(w)); prev=v; }
      int h=0,c=0; var ws=N(q[s][a]).Split(new[]{' '},StringSplitOptions.RemoveEmptyEntries); foreach(var w in ws){ var k=Sk(w); if(k.Length<2)continue; c++; if(set.Contains(k))h++; }
      double p=c==0?1:(double)h/c; if(p>=.8)full++; else if(p>=.4)part++; else if(p>0){ low++; bad.Add((s+1)+":"+(a+1)); } else { none++; bad.Add((s+1)+":"+(a+1)+"!"); } } }
    return "missing "+miss+(miss>0?" ["+string.Join(" ",ms.GetRange(0,Math.Min(30,ms.Count)))+"]":"")+" | own words >=80%: "+full+", 40-80%: "+part+", <40%: "+low+", none: "+none+(bad.Count>0?" | look at: "+string.Join(" ",bad.GetRange(0,Math.Min(45,bad.Count))):""); }
  public static string Same(string[][] a,string[][] b){ int eq=0,near=0,dif=0; var l=new List<string>(); for(int s=0;s<114;s++)for(int i=0;i<a[s].Length;i++){ if(a[s][i]==b[s][i]){eq++;continue;} if(N(a[s][i]??"").Replace(" ","")==N(b[s][i]??"").Replace(" ",""))near++; else { dif++; l.Add((s+1)+":"+(i+1)); } } return "identical "+eq+", same letters "+near+", different "+dif+" ["+string.Join(" ",l.GetRange(0,Math.Min(40,l.Count)))+"]"; }
}
'@
$q = [Chk]::Quran((Join-Path $root 'web\quran.json')); $src = Join-Path $root 'out\tafsir-src'
foreach ($e in 'ar-tafsir-ibn-kathir', 'ar-tafsir-al-tabari', 'ar-tafsir-as-saadi', 'ar-tafseer-al-saddi') { "$e | " + [Chk]::Match($q, [Chk]::Src((Join-Path $src $e), $q)) }
$my = [Chk]::Mine((Join-Path $root 'web\tafsir.json'))
'muyassar in the app vs QuranEnc 1.0.1 | ' + [Chk]::Same($my, [Chk]::Src((Join-Path $src 'qenc-arabic_moyassar'), $q))
'muyassar in the app vs QUL | ' + [Chk]::Same($my, [Chk]::Src((Join-Path $src 'ar-tafsir-muyassar'), $q))
# Saadi writes {n} and Tabari writes (n) in his headings: read those numbers and compare them with the ayah the text is linked to.
Add-Type -TypeDefinition @"
using System; using System.Collections.Generic; using System.Text; using System.Text.RegularExpressions;
public static class Mk {
  static int D(string s){ int v=0; foreach(char c in s){ int d=c>='\u0660'&&c<='\u0669'?c-'\u0660':c>='0'&&c<='9'?c-'0':-1; if(d<0)return -1; v=v*10+d; } return v; }
  public static List<string> Bad=new List<string>();
  public static string Run(string[][] t,bool tab){ Regex h=new Regex("\u0627\u0644\u0642\u0648\u0644 \u0641\u064A \u062A\u0623\u0648\u064A\u0644 [^\uFD3E\uFD3F]{0,80}[\uFD3E\uFD3F]([^\uFD3E\uFD3F]*)[\uFD3E\uFD3F]"); Regex n=new Regex("\\(\\s*(\\p{Nd}+)\\s*\\)"); Regex sm=new Regex("\\{\\s*(\\p{Nd}+)(?:\\s*[\\-\u0640\u2013]\\s*(\\p{Nd}+))?\\s*\\}"); List<string> show=new List<string>(), shrt=new List<string>(); Bad.Clear(); int nomark=0,ok=0;
    for(int s=0;s<114;s++){ string p=null; HashSet<int> set=null; int st=0; for(int a=0;a<t[s].Length;a++){ string v=t[s][a]; if(v==null)continue; if(v!=p){ st=a; p=v; set=new HashSet<int>(); if(tab){ foreach(Match m in h.Matches(v))foreach(Match k in n.Matches(m.Groups[1].Value))set.Add(D(k.Groups[1].Value)); string rest=h.Replace(v,"").Trim(); if(rest.Length<80)shrt.Add((s+1)+":"+(a+1)+"("+rest.Length+")"); } else foreach(Match m in sm.Matches(v)){ int x=D(m.Groups[1].Value),y=m.Groups[2].Success?D(m.Groups[2].Value):x; for(int z=x;z<=y&&z<300;z++)set.Add(z); } }
        if(set.Count==0){ nomark++; continue; } if(set.Contains(a+1)){ ok++; continue; } int e=a; while(e<t[s].Length&&t[s][e]==v)e++; List<int> l=new List<int>(set); l.Sort(); Bad.Add((s+1)+":"+(a+1)); show.Add((s+1)+":"+(a+1)+"[g"+(st+1)+"-"+e+" has "+l[0]+"-"+l[l.Count-1]+"]"); } }
    return "number found "+ok+", no number in the text "+nomark+", other numbers only "+Bad.Count+": "+string.Join(" ",show.GetRange(0,Math.Min(140,show.Count)))+"\n  heading without commentary: "+string.Join(" ",shrt); }
}
"@
'SAADI numbers | ' + [Mk]::Run([Chk]::Src((Join-Path $src 'ar-tafsir-as-saadi'), $q), $false)
'TABARI numbers | ' + [Mk]::Run([Chk]::Src((Join-Path $src 'ar-tafsir-al-tabari'), $q), $true)
