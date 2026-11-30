# Pre-declared protocol: fixed features, fixed models, one time split + grouped CV. No tuning on test.
import os as _os; DATA=_os.environ.get('PROMO_MODEL_DATA',_os.path.dirname(_os.path.abspath(__file__))); HANDOFF=_os.environ.get('PROMO_HANDOFF',DATA+'/NOT_IN_PACK/promo-analyzer-handoff')  # paths: see tools/promo-model/README.md
import json,re,sys,math,collections,warnings
import numpy as np
from scipy import stats
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.decomposition import TruncatedSVD
from sklearn.linear_model import RidgeCV
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.model_selection import GroupKFold
warnings.filterwarnings('ignore')
P=json.load(open(sys.argv[1])); M=json.load(open((DATA+'/inputs/matched.json')))
def num(s):
    try: return float(re.sub(r'[$,%]','',s))
    except: return None
# peer pools from whole sheet
pool={'acq':[],'mon':[]}
for k,v in P.items():
    s=v['stats'];vw=num(s.get('Total IRIS Promotion Views',''));o=num(s.get('Total Gross Orders',''));rv=num(s.get('Total Gross Revenue',''));c=num(s.get('Avg. Cart Value','')) or (rv/o if o and rv else None)
    if vw and vw>=10000 and c and o is not None and rv is not None: pool['acq' if c<700 else 'mon'].append(o if c<700 else rv)
for b in pool: pool[b]=np.sort(pool[b])
def body(path):
    t=open(path,encoding='utf-8',errors='ignore').read(); m=re.match(r'---\n.*?\n---\n(.*)',t,re.S); t=m.group(1) if m else t
    t=re.sub(r'\[\[.*?\]\]|https?://\S+','',t); return t
D=[]
for r in M:
    if not(r['views'] and r['views']>=10000 and r['words']>=1500 and r['cart'] and r['orders'] is not None): continue
    b='acq' if r['cart']<700 else 'mon'; val=r['orders'] if b=='acq' else r['rev']
    pct=np.searchsorted(pool[b],val,side='right')/len(pool[b])
    D.append(dict(r,bucket=b,pct=pct,lconv=math.log10(max(r['orders'],0.5)/r['views']),lviews=math.log10(r['views']),lrpv=math.log10(max(r['rev'],1)/r['views']),text=body(r['path']),prod=r['key'][:3],date=r['any_date'] or ''))
print('N',len(D))
MONTH=r'(?:January|February|March|April|May|June|July|August|September|October|November|December)'
def feats(d):
    t=d['text']; w=max(len(t.split()),1); k=1000/w; low=t.lower(); sents=max(len(re.findall(r'[.!?]+',t)),1)
    c=lambda p,fl=0: len(re.findall(p,t,fl))*k
    return [math.log10(w), w/sents, c(r'\$\s?\d'), c(r'\d+(?:\.\d+)?%'), c(MONTH+r'\s+\d{1,2}'), c(r'\b(?:19|20)\d\d\b'), c(r'\?'), c(r'!'),
        c(r'\byou(?:r|\'ll|\'re)?\b',re.I), c(r'\b(?:I|my|me)\b'), c(r'\b(?:deadline|midnight|tonight|expires?|closes?|last chance|hurry|final (?:day|hours))\b',re.I),
        c(r'\b(?:secret|hidden|little-known|loophole|backdoor|classified)\b',re.I), c(r'\b(?:guarantee[ds]?|refund|risk-free|money back)\b',re.I),
        1.0 if re.search(r'\b365\b|one[- ]year|12[- ]month|full year',low) and 'guarant' in low else 0.0,
        c(r'\b(?:backtest|back-test|hypothetical|simulated)\w*',re.I), c(r'\b(?:Trump|Biden|Musk|Elon|Congress|Fed|Supreme Court|White House)\b'), c(r'\b(?:AI|artificial intelligence|Nvidia|ChatGPT)\b'),
        c(r'\b(?:free)\b',re.I), c(r'\b[A-Z]{2,5}\b'), c(r'(?m)^[A-Z][A-Za-z .]{2,25}:\s'), c(r'"[^"]{20,200}"'), c(r'\b(?:option|options|calls?|puts?)\b',re.I),
        math.log10(d['cart']), 1.0 if d['bucket']=='mon' else 0.0]
FN=['log_words','sent_len','dollar','pct','month_day','year','qmark','excl','you','first_person','urgency','secret','guarantee','guar_365','backtest','politics','ai','free','caps_tokens','speaker_lines','quotes','options','log_price','is_mon']
X=np.array([feats(d) for d in D]); txt=[d['text'][:120000] for d in D]
def sp(a,b): 
    return stats.spearmanr(a,b)[0] if len(set(np.round(a,6)))>1 else float('nan')
def boot(a,b,B=3000):
    rng=np.random.default_rng(3);v=[]
    for _ in range(B):
        i=rng.integers(0,len(a),len(a)); s=sp(a[i],b[i])
        if not np.isnan(s): v.append(s)
    return np.percentile(v,[2.5,97.5])
def prodmean(tr,te,y,key='prod',k=3):
    gm=y[tr].mean();S=collections.defaultdict(float);N=collections.Counter()
    for i in tr: S[D[i][key]]+=y[i];N[D[i][key]]+=1
    return np.array([(S[D[i][key]]+k*gm)/(N[D[i][key]]+k) for i in te]), np.array([(S[D[i][key]]-y[i]+k*gm)/(N[D[i][key]]-1+k) for i in tr])
def lane(tr,te):  # similarity of promo to its guru's earlier promos (train only) minus similarity to everyone
    tf=TfidfVectorizer(max_features=20000,stop_words='english',sublinear_tf=True,min_df=2).fit([txt[i] for i in tr]); A=tf.transform(txt)
    g=collections.defaultdict(list)
    for i in tr: g[D[i].get('guru') or '?'].append(i)
    allc=np.asarray(A[tr].mean(axis=0))
    def one(i,loo):
        idx=[j for j in g.get(D[i].get('guru') or '?',[]) if not(loo and j==i)]
        if len(idx)<2: return 0.0
        c=np.asarray(A[idx].mean(axis=0)); a=A[i].toarray()
        cs=lambda u,v: float((np.ravel(u)@np.ravel(v)))/(np.linalg.norm(u)*np.linalg.norm(v)+1e-9)
        return cs(a,c)-cs(a,allc)
    return np.array([one(i,False) for i in te]),np.array([one(i,True) for i in tr])
def run(tr,te,y):
    out={}
    pm_te,pm_tr=prodmean(tr,te,y); out['product avg']=pm_te
    r=make_pipeline(StandardScaler(),RidgeCV(alphas=np.logspace(-1,3,9))).fit(X[tr],y[tr]); out['text features']=r.predict(X[te])
    tf=TfidfVectorizer(max_features=30000,ngram_range=(1,2),stop_words='english',sublinear_tf=True,min_df=3).fit([txt[i] for i in tr]); A=tf.transform(txt)
    nc=min(20,len(tr)-2); sv=TruncatedSVD(nc,random_state=0).fit(A[tr]); Z=sv.transform(A)
    r2=make_pipeline(StandardScaler(),RidgeCV(alphas=np.logspace(0,4,9))).fit(Z[tr],y[tr]); out['word patterns']=r2.predict(Z[te])
    ln_te,ln_tr=lane(tr,te)
    Ftr=np.c_[X[tr],Z[tr],pm_tr,ln_tr];Fte=np.c_[X[te],Z[te],pm_te,ln_te]
    r3=make_pipeline(StandardScaler(),RidgeCV(alphas=np.logspace(0,4,9))).fit(Ftr,y[tr]); out['combined']=r3.predict(Fte)
    out['lane fit only']=ln_te
    return out


idx=np.arange(len(D)); dated=np.array([bool(d['date']) for d in D]); dates=np.array([d['date'] for d in D])
y=np.array([d['pct'] for d in D])
def zfeat(tr):
    tf=TfidfVectorizer(max_features=30000,ngram_range=(1,2),stop_words='english',sublinear_tf=True,min_df=3).fit([txt[i] for i in tr]); A=tf.transform(txt)
    sv=TruncatedSVD(min(20,len(tr)-2),random_state=0).fit(A[tr]); return tf,sv,sv.transform(A)
def fitp(Z,tr,te,yy): return make_pipeline(StandardScaler(),RidgeCV(alphas=np.logspace(0,4,9))).fit(Z[tr],yy[tr]).predict(Z[te])
print('ROBUSTNESS: word-pattern model, result rank, other cut dates',flush=True)
keep=None
for CUT in ['2025-01-01','2025-07-01','2025-10-01','2026-01-01','2026-04-01']:
    tr=idx[(~dated)|(dates<CUT)]; te=idx[dated&(dates>=CUT)]
    tf,sv,Z=zfeat(tr); p=fitp(Z,tr,te,y); lo,hi=boot(p,y[te]); pm,_=prodmean(tr,te,y); ln,_=lane(tr,te)
    mon=np.array([j for j,i in enumerate(te) if D[i]['bucket']=='mon']); acq=np.array([j for j,i in enumerate(te) if D[i]['bucket']=='acq'])
    print(f'  cut {CUT} train {len(tr)} test {len(te)}: word patterns rho={sp(p,y[te]):+.2f} [{lo:+.2f},{hi:+.2f}] (acq {sp(p[acq],y[te][acq]):+.2f}, mon {sp(p[mon],y[te][mon]):+.2f}) | product avg {sp(pm,y[te]):+.2f} | lane fit {sp(ln,y[te]):+.2f} (mon {sp(ln[mon],y[te][mon]):+.2f}) | miss {np.mean(abs(p-y[te]))*9:.2f} vs mean-guess {np.mean(abs(y[tr].mean()-y[te]))*9:.2f} pts',flush=True)
    if CUT=='2025-10-01': keep=(tr,te,tf,sv,Z,p)
tr,te,tf,sv,Z,p=keep
obs=sp(p,y[te]); rng=np.random.default_rng(11); cnt=0; N=2000
for _ in range(N):
    yp=y.copy(); yp[tr]=rng.permutation(yp[tr])
    if sp(fitp(Z,tr,te,yp),y[te])>=obs: cnt+=1
print('shuffle test: share of shuffled-label fits matching or beating',round(obs,2),'=',cnt/N,flush=True)
r=make_pipeline(StandardScaler(),RidgeCV(alphas=np.logspace(0,4,9))).fit(Z[tr],y[tr])
coef=r[-1].coef_/r[0].scale_; w=coef@sv.components_; terms=np.array(tf.get_feature_names_out())
print('pushes prediction UP:',', '.join(terms[np.argsort(-w)[:28]]))
print('pushes prediction DOWN:',', '.join(terms[np.argsort(w)[:28]]))
print('test: prediction vs date',round(sp(p,np.array([float(D[i]['date'][:4])+float(D[i]['date'][5:7])/12 for i in te])),2),'| brand mix in test',collections.Counter((D[i]['brand'] or '?')[:12] for i in te).most_common(4))
for br in ['The Oxford C','Monument Tra']:
    j=np.array([k for k,i in enumerate(te) if (D[i]['brand'] or '').startswith(br)])
    if len(j)>8: print('  within',br,'n',len(j),'rho',round(sp(p[j],y[te][j]),2))
# top-third / bottom-third practical read
o=np.argsort(p); n3=len(te)//3
print('actual mean result rank of promos the model put in bottom third / middle / top third:',[round(float(y[te][o[a:b]].mean()),2) for a,b in [(0,n3),(n3,2*n3),(2*n3,len(te))]])
