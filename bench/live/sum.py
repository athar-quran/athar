"""Adds up the tables printed by several app.js runs: sum.py log1 log2 ..."""
import re,sys,collections
T={}
for f in sys.argv[1:]:
    for l in open(f,encoding='utf-8'):
        m=re.match(r'^(\S[^{]{2,21}?)\s{2,}(\w+ \d+/\d+.*)$',l)
        if m and not l.startswith(('BAD','HIT','MISS','FIND','word')):
            for k,a,b in re.findall(r'(\w+) (\d+)/(\d+)',m[2]):
                x=T.setdefault(m[1].strip(),{}).setdefault(k,[0,0]);x[0]+=int(a);x[1]+=int(b)
for k in sorted(T):print(k.ljust(20),'  '.join(f'{f} {a}/{b}' for f,(a,b) in T[k].items()))
