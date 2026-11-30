import os,re,json,sys,collections,math
import os as _os; DATA=_os.environ.get('PROMO_MODEL_DATA',_os.path.dirname(_os.path.abspath(__file__))); HANDOFF=_os.environ.get('PROMO_HANDOFF',DATA+'/NOT_IN_PACK/promo-analyzer-handoff')  # paths: see tools/promo-model/README.md
import numpy as np
root=sys.argv[1]; P=json.load(open(sys.argv[2])); R=json.load(open(sys.argv[3])); SC=sys.argv[4]
def num(s):
    try: return float(re.sub(r'[$,%]','',s))
    except: return None
print('key suffixes',collections.Counter(re.search(r'-(\w+)$',k).group(1) if re.search(r'-(\w+)$',k) else 'none' for k in P).most_common(8), 'key body lens',collections.Counter(len(k.split('-')[0]) for k in P).most_common(6))
def read(path):
    t=open(path,encoding='utf-8',errors='ignore').read(); m=re.match(r'---\n(.*?)\n---\n(.*)',t,re.S)
    d={}
    if m:
        for line in m.group(1).split('\n'):
            k=re.match(r'(\w+):\s*(.*)',line)
            if k: d[k.group(1)]=k.group(2).strip().strip('"')
        d['body']=m.group(2)
    else: d['body']=t
    return d
bykey=collections.defaultdict(list)
keys=set(P)
def cands(prod,name):
    name=re.sub(r'\(.*?\)|,.*$','',name)            # drop copywriter in parens / after comma
    name=re.sub(r'^\s*'+re.escape(prod)+r'\s+','',name.strip(),flags=re.I)
    toks=re.findall(r'[A-Za-z0-9]+',name.upper())
    out=[]
    for n in range(1,min(3,len(toks))+1):
        base=(prod+''.join(toks[:n]))
        out+= [base[:L] for L in (11,10,12,len(base))]
    return out
n=0
for dp,_,fs in os.walk(root):
    for f in fs:
        if not f.endswith('.md') or f=='Promo Catalog.md': continue
        d=read(os.path.join(dp,f)); n+=1
        prod=re.match(r'(?:zFOLDED/)?([A-Z0-9]{3})',d.get('product','') or '')
        if not prod: continue
        prod=prod.group(1); hit=None
        for c in cands(prod,d.get('promo','')):
            for suf in ('-1',):
                if c+suf in keys: hit=c+suf; break
            if hit: break
        if hit: bykey[hit].append(dict(src='catalog',title=d.get('title'),guru=d.get('guru'),brand=d.get('brand'),type=d.get('type'),run_date=d.get('run_date'),words=len(d['body'].split()),path=os.path.join(dp,f)))
print('catalog notes',n,'matched notes',sum(len(v) for v in bykey.values()),'distinct codes',len(bykey))
# analysed promos (source copy)
def normc(c): return re.sub(r'\s','',(c or '').upper())
sc_files={re.sub(r'^Promo Copy - ','',f[:-3]):os.path.join(SC,f) for f in os.listdir(SC) if f.endswith('.md')}
def nm(s): return re.sub(r'[^a-z0-9]','',(s or '').lower())
scn={nm(k):v for k,v in sc_files.items()}
m2=0
for x in R:
    k=normc(x.get('promoCode'))
    if k in keys:
        p=scn.get(nm(x.get('displayName'))) or scn.get(nm(re.sub(r'\.(docx|pdf)$','',x.get('filename') or '')))
        if p:
            d=read(p); bykey[k].append(dict(src='analysed',title=x.get('displayName') or x.get('filename'),guru=', '.join(x.get('gurus') or []),brand=x.get('publisher'),type=x.get('promoType'),run_date=x.get('promoRunStartDate'),words=len(d['body'].split()),path=p,review_date=x['date'][:10])); m2+=1
print('analysed matched with source copy',m2,'total distinct codes',len(bykey))
rows=[]
for k,v in bykey.items():
    s=P[k]['stats']; views=num(s.get('Total IRIS Promotion Views',''));o=num(s.get('Total Gross Orders',''));rev=num(s.get('Total Gross Revenue',''));cart=num(s.get('Avg. Cart Value','')) or (rev/o if o else None)
    best=max(v,key=lambda e:(e['words']>=1500, e['src']=='catalog' and 'Alt' not in (e['type'] or ''), e['words']))
    rows.append(dict(key=k,views=views,orders=o,rev=rev,cart=cart,aff=s.get('Affiliate'),item=s.get('Primary Item'),n_files=len(v),**best,any_date=next((e['run_date'] for e in v if e.get('run_date')),None)))
ok=[r for r in rows if r['views'] and r['views']>=10000 and r['words']>=1500 and r['cart']]
print('codes with >=10K views and >=1500 words of copy:',len(ok),'| with a run date:',sum(bool(r['any_date']) for r in ok))
print('by brand',collections.Counter((r['brand'] or '?')[:18] for r in ok).most_common(8))
print('bucket',collections.Counter('acq' if r['cart']<700 else 'mon' for r in ok))
print('years',sorted(collections.Counter((r['any_date'] or '')[:4] for r in ok).items()))
print('src',collections.Counter(r['src'] for r in ok))
json.dump(rows,open((DATA+'/inputs/matched.json'),'w'))
for r in ok[:6]: print(r['key'],r['title'][:40],r['any_date'],r['words'],r['views'],r['orders'])
