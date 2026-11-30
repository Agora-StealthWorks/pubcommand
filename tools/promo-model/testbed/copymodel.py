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
MONTH=r'(?:January|February|March|April|May|June|July|August|September|October|November|December)'
def cnt(p,t,fl=0): return len(re.findall(p,t,fl))
def build(d):
    t=d['text']; w=len(t.split()); L=' '.join(t.split()[:700]); C=' '.join(t.split()[-1200:]); k=1000/max(w,1)
    f={}
    f['log_words']=math.log10(w); f['is_backend']=1.0 if d['bucket']=='be' else 0.0
    # lead (first 700 words)
    f['lead_named_date']=1.0 if re.search(MONTH+r'\s+\d{1,2}',L) else 0.0
    f['lead_dollar']=cnt(r'\$\s?\d',L); f['lead_pct']=cnt(r'\d+(?:\.\d+)?%',L); f['lead_question']=cnt(r'\?',L)
    f['lead_secret']=cnt(r'\b(?:secret|hidden|little-known|loophole|backdoor|classified|buried|quietly)\b',L,re.I)
    f['lead_gov']=cnt(r'\b(?:Congress|Supreme Court|White House|executive order|federal|government|Treasury|Fed|SEC|Pentagon|law|bill|mandate)\b',L)
    f['lead_person']=cnt(r'\b(?:Trump|Biden|Musk|Elon|Buffett|Bezos|Altman|Nvidia|Apple|Amazon|Tesla|OpenAI|SpaceX)\b',L)
    f['lead_one_company']=cnt(r'\b(?:one|single|tiny|small|little-known|unknown)\s+(?:company|stock|firm|ticker)\b',L,re.I)
    f['lead_story']=cnt(r'\b(?:I was|I remember|years ago|my father|my wife|when I|back in \d{4})\b',L)
    f['lead_you']=cnt(r'\byou(?:r|\'ll|\'re)?\b',L,re.I); f['lead_fear']=cnt(r'\b(?:crash|collapse|crisis|warning|danger|threat|wipe|lose|loss|bankrupt|catastroph)\w*',L,re.I); f['lead_gain']=cnt(r'\b(?:rich|wealth|millionaire|fortune|gains?|profits?|windfall|income)\b',L,re.I)
    f['lead_speaker']=cnt(r'(?m)^[A-Z][A-Za-z .]{2,25}:\s',L)
    # whole
    f['dollar']=cnt(r'\$\s?\d',t)*k; f['pct']=cnt(r'\d+(?:\.\d+)?%',t)*k; f['dates']=cnt(MONTH+r'\s+\d{1,2}',t)*k; f['years']=cnt(r'\b(?:19|20)\d\d\b',t)*k
    f['backtest']=cnt(r'\b(?:backtest|back-test|hypothetical|simulated)\w*',t,re.I)*k; f['live_proof']=cnt(r'\b(?:closed|booked|locked in|cashed)\b[^.]{0,40}\d+%',t,re.I)*k
    f['testimonial']=cnt(r'"[^"]{30,300}"\s*[-–—]\s*[A-Z][a-z]+',t)*k; f['named_experts']=len(set(re.findall(r'\b(?:Dr\.|Professor|Senator|CEO)\s+[A-Z][a-z]+',t)))
    f['options']=cnt(r'\b(?:options?|calls?|puts?|overnight)\b',t,re.I)*k; f['ai']=cnt(r'\b(?:AI|artificial intelligence|ChatGPT)\b',t)*k; f['crypto']=cnt(r'\b(?:crypto|bitcoin|coin|blockchain)\b',t,re.I)*k; f['gold_oil']=cnt(r'\b(?:gold|oil|silver|uranium|mineral|energy)\b',t,re.I)*k; f['income']=cnt(r'\b(?:income|dividend|yield|royalt)\w*',t,re.I)*k
    f['subheads']=cnt(r'(?m)^#{1,4}\s|\*\*[^*\n]{8,80}\*\*$',t)*k; f['sent_len']=w/max(cnt(r'[.!?]+',t),1); f['excl']=cnt(r'!',t)*k; f['caps']=cnt(r'\b[A-Z]{4,}\b',t)*k
    # close (last 1,200 words)
    f['close_deadline']=cnt(r'\b(?:deadline|midnight|tonight|expires?|closes?|last chance|doors? clos|final (?:day|hours))\b',C,re.I); f['close_date']=1.0 if re.search(MONTH+r'\s+\d{1,2}',C) else 0.0
    f['close_guar_365']=1.0 if re.search(r'365|one[- ]year|12[- ]month|full year',C,re.I) and re.search(r'guarant|refund',C,re.I) else 0.0
    f['close_guar_short']=1.0 if re.search(r'\b(?:30|60|90)[- ]day',C,re.I) and re.search(r'guarant|refund',C,re.I) else 0.0
    f['close_credit']=cnt(r'\bcredit\b',C,re.I); f['close_bonus']=cnt(r'\b(?:bonus|free report|special report|#\d)\b',C,re.I); f['close_price']=cnt(r'\$\s?\d',C)
    pr=[float(x.replace(',','')) for x in re.findall(r'\$\s?(\d{1,3}(?:,\d{3})+|\d{2,5})(?!\s*(?:million|billion|trillion|,\d))',C)]; pr=[p for p in pr if 19<=p<=50000]
    f['log_ask']=math.log10(np.median(pr)) if pr else 2.3
    f['cart_replay']=cnt(r'\b(?:replay|cart|open house|chatroom|members? only|join (?:the )?war room|trading room|live session)\b',t,re.I)*k
    return f
F=pd.DataFrame([build(d) for d in D]); FN=list(F.columns); X=F.values
def sp(a,b): return stats.spearmanr(a,b)[0] if len(set(np.round(a,6)))>1 else float('nan')
def boot(a,b,Bn=2000):
    rng=np.random.default_rng(3);v=[]
    for _ in range(Bn):
        i=rng.integers(0,len(a),len(a)); s=sp(a[i],b[i])
        if not np.isnan(s): v.append(s)
    return np.percentile(v,[2.5,97.5])
def svdfeat(texts,tr,nc=20,ng=(1,2)):
    tf=TfidfVectorizer(max_features=30000,ngram_range=ng,stop_words='english',sublinear_tf=True,min_df=3).fit([texts[i] for i in tr]); A=tf.transform(texts)
    sv=TruncatedSVD(min(nc,len(tr)-2),random_state=0).fit(A[tr]); return sv.transform(A),(tf,sv)
def ridge(Z,tr,te,yy,al=np.logspace(0,4,9)): return make_pipeline(StandardScaler(),RidgeCV(alphas=al)).fit(Z[tr],yy[tr]).predict(Z[te])
def grp_mean(tr,te,key,k=3):
    gm=y[tr].mean();Sx=collections.defaultdict(float);N=collections.Counter()
    for i in tr: Sx[D[i][key]]+=y[i];N[D[i][key]]+=1
    return np.array([(Sx[D[i][key]]+k*gm)/(N[D[i][key]]+k) for i in te])
def models(tr,te):
    o={}
    Zf,kf=svdfeat(full,tr); Zl,_=svdfeat(lead,tr,nc=15); Zc,_=svdfeat(close,tr,nc=15)
    o['whole promo, word patterns']=ridge(Zf,tr,te,y); o['lead only (first 700 words)']=ridge(Zl,tr,te,y); o['close only (last 1,200 words)']=ridge(Zc,tr,te,y)
    o['construction features (40)']=ridge(X,tr,te,y)
    o['lead + close + whole patterns']=ridge(np.c_[Zf,Zl,Zc],tr,te,y)
    o['patterns + construction']=ridge(np.c_[Zf,Zl,Zc,X],tr,te,y)
    o['blend (average of the four above)']=np.mean([stats.rankdata(o[m]) for m in ['whole promo, word patterns','lead only (first 700 words)','close only (last 1,200 words)','construction features (40)']],axis=0)
    o['[baseline] product average']=grp_mean(tr,te,'prod'); o['[baseline] house average']=grp_mean(tr,te,'aff')
    return o,kf
CUTS=['2025-01-01','2025-07-01','2025-10-01','2026-01-01','2026-04-01']
res=collections.defaultdict(dict); keep=None
for CUT in CUTS:
    tr=idx[dates<CUT]; te=idx[dates>=CUT]
    if len(te)<25: continue
    o,kf=models(tr,te)
    for m,p in o.items(): res[m][CUT]=(sp(p,y[te]),len(te),np.mean(abs((stats.rankdata(p)/len(p))-y[te]))*9)
    if CUT=='2025-10-01': keep=(tr,te,o,kf)
print('\nTARGET: same-list pull rank. Rank correlation on promos launched after each cut date')
print(f"{'model':36}"+''.join(f'{c[2:7]:>9}' for c in CUTS)+'     mean'); 
for m in res: print(f'{m:36}'+''.join(f'{res[m][c][0]:+9.2f}' if c in res[m] else '        -' for c in CUTS)+f'   {np.mean([res[m][c][0] for c in res[m]]):+.2f}')
print('test sizes',{c:res['blend (average of the four above)'][c][1] for c in CUTS if c in res['blend (average of the four above)']})
tr,te,o,kf=keep
for m in ['blend (average of the four above)','patterns + construction','construction features (40)','whole promo, word patterns']:
    p=np.array(o[m]); lo,hi=boot(p,y[te]); fe=np.array([j for j,i in enumerate(te) if D[i]['bucket']=='fe']); be=np.array([j for j,i in enumerate(te) if D[i]['bucket']=='be'])
    # within-product: remove each product's test-set average from both
    pr=np.array([D[i]['prod'] for i in te]); dfp=pd.DataFrame({'p':p,'y':y[te],'g':pr}); dfp=dfp[dfp.groupby('g').g.transform('size')>=3]
    wp=sp((dfp.p-dfp.groupby('g').p.transform('mean')).values,(dfp.y-dfp.groupby('g').y.transform('mean')).values)
    o3=np.argsort(p); n3=len(te)//3
    print(f'\n{m} @ cut 2025-10-01: rho {sp(p,y[te]):+.2f} [{lo:+.2f},{hi:+.2f}] n={len(te)} | front-end {sp(p[fe],y[te][fe]):+.2f} (n={len(fe)}) back-end {sp(p[be],y[te][be]):+.2f} (n={len(be)}) | within the same product {wp:+.2f} (n={len(dfp)})')
    print('    actual average pull rank of the model\'s bottom / middle / top third:',[round(float(y[te][o3[a:b]].mean()),2) for a,b in [(0,n3),(n3,2*n3),(2*n3,len(te))]])
# shuffle test for the blend
def blend_only(tr,te,yy):
    Zf,_=svdfeat(full,tr); return None
import pickle; pickle.dump(dict(D=[{k:v for k,v in d.items() if k!='text'} for d in D],F=F,y=y,dates=dates),open((DATA+'/NOT_IN_PACK/scripts/copyset.pkl'),'wb'))
# what the construction features say (fit on all data, standardized coefficients) - descriptive only
r=make_pipeline(StandardScaler(),RidgeCV(alphas=np.logspace(0,4,9))).fit(X,y); co=pd.Series(r[-1].coef_,index=FN).sort_values()
uni=pd.Series({f:sp(F[f].values,y) for f in FN}).sort_values()
print('\nconstruction features most tied to HIGHER same-list pull (single-feature rank correlation, all promos):'); print(uni.tail(10).round(2).to_string())
print('most tied to LOWER:'); print(uni.head(10).round(2).to_string())
