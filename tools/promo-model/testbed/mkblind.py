# Copy-only models. Declared before running: 7 feature sets, ridge on each, plus one blend. Time split at several cut dates.
import os as _os; DATA=_os.environ.get('PROMO_MODEL_DATA',_os.path.dirname(_os.path.abspath(__file__))); HANDOFF=_os.environ.get('PROMO_HANDOFF',DATA+'/NOT_IN_PACK/promo-analyzer-handoff')  # paths: see tools/promo-model/README.md
import json,re,sys,os,glob,math,collections,warnings
import numpy as np, pandas as pd
from scipy import stats
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.decomposition import TruncatedSVD
from sklearn.linear_model import RidgeCV
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
warnings.filterwarnings('ignore')
B=(HANDOFF+'')
PULL=pd.read_pickle((DATA+'/inputs/pull.pkl')); PULL=PULL.sort_values('n_lists',ascending=False); PULL=PULL[~PULL.index.duplicated(keep='first')]; S=pd.read_pickle((DATA+'/inputs/code_summary.pkl')); MAP=pd.read_pickle((DATA+'/inputs/map.pkl'))
M=json.load(open((DATA+'/inputs/matched.json')))
# apply the publisher's code map: it overrides heuristic matches
bypath={}
for r in M:
    if r['words']>=1500: bypath.setdefault(r['path'],r)
key_of={r['path']:r['key'] for r in M if r['words']>=1500}
for _,m in MAP[MAP.cat_path.notna()].iterrows(): key_of[m.cat_path]=m.k
def clean(path):
    t=open(path,encoding='utf-8',errors='ignore').read(); m=re.match(r'---\n(.*?)\n---\n(.*)',t,re.S); fm=m.group(1) if m else ''; t=m.group(2) if m else t
    g=re.search(r'^guru:\s*"?([^"\n]*)',fm,re.M)
    if '### Full text' in t:      # catalog note: one or more files, each with a metadata block then the copy. Keep the longest file's copy only.
        parts=re.split(r'(?m)^## File:.*$',t)[1:]; bodies=[p.split('### Full text',1)[1] for p in parts if '### Full text' in p]
        t=max(bodies,key=lambda b:len(b.split())) if bodies else t.split('### Full text',1)[1]
    else:                         # source-copy note: header bullets, a rule, then the copy
        cut=re.search(r'(?m)^- \*\*Creative Code:\*\*.*$',t); 
        if cut: t=t[cut.end():]
        t=re.sub(r'^\s*---\s*','',t.lstrip())
    t=re.sub(r'<[^>]{0,400}>',' ',t); t=re.sub(r'!\[[^\]]*\]\([^)]*\)|\[\[.*?\]\]|https?://\S+|\b(?:img|src|png|gif|jpg|style|width|height|span|class)\b','',t)
    return t, (g.group(1) if g else '')
best={}
for path,k in key_of.items():
    if not os.path.exists(path): continue
    t,g=clean(path); w=len(t.split())
    if w<1500: continue
    if k not in best or w>best[k][2]: best[k]=(t,g,w,path)
END=pd.Timestamp('2026-11-27')
D=[]
for k,(t,g,w,path) in best.items():
    if k not in PULL.index or k not in S.index: continue
    p=PULL.loc[k]; s=S.loc[k]
    if not (s.launch>pd.Timestamp('2022-01-15')): continue
    D.append(dict(key=k,prod=k[:3],guru=g,bucket=p.bucket,pull=float(p.pull),pull_rank=float(p.pull_rank),date=str(s.launch.date()),text=t[:150000],words=w,aff=s.aff))
print('copy + same-list pull score:',len(D),collections.Counter(d['bucket'] for d in D),'houses',collections.Counter(d['aff'][:10] for d in D).most_common(4),'years',sorted(collections.Counter(d['date'][:4] for d in D).items()))
idx=np.arange(len(D)); dates=np.array([d['date'] for d in D]); y=np.array([d['pull_rank'] for d in D])
full=[d['text'] for d in D]; lead=[' '.join(d['text'].split()[:700]) for d in D]; close=[' '.join(d['text'].split()[-1200:]) for d in D]; mid=[' '.join(d['text'].split()[700:-1200]) for d in D]

import pickle, random
rng=random.Random(20261130); order=list(range(len(D))); rng.shuffle(order)
def opener(t,n=170):
    t=re.sub(r'[#*_>|`]+',' ',t); t=re.sub(r'\s+',' ',t).strip(); w=t.split(); return ' '.join(w[:n])
blind=[(j+1,i,opener(D[i]['text'])) for j,i in enumerate(order)]
pickle.dump([(n,i,D[i]['key']) for n,i,_ in blind],open((DATA+'/inputs/blind_map.pkl'),'wb'))
open((DATA+'/blind_leads.txt'),'w').write('\n'.join(f'[{n}] {txt}' for n,i,txt in blind))
print(len(blind)); print(open((DATA+'/blind_leads.txt')).read()[:1500])
