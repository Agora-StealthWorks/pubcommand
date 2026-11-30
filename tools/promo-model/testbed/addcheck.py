# Same pre-declared models as before, on the rebuilt testbed: real launch dates, official front-end/back-end label, 90-day results.
import os as _os; DATA=_os.environ.get('PROMO_MODEL_DATA',_os.path.dirname(_os.path.abspath(__file__))); HANDOFF=_os.environ.get('PROMO_HANDOFF',DATA+'/NOT_IN_PACK/promo-analyzer-handoff')  # paths: see tools/promo-model/README.md
import json,re,sys,math,collections,warnings
import numpy as np, pandas as pd
from scipy import stats
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.decomposition import TruncatedSVD
from sklearn.linear_model import RidgeCV
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
warnings.filterwarnings('ignore')
S=pd.read_pickle((DATA+'/inputs/code_summary.pkl')); M=json.load(open((DATA+'/inputs/matched.json')))
END=pd.Timestamp('2026-11-27')
ok=S[(S.launch>'2022-01-15')&(S.launch<=END-pd.Timedelta(days=90))&S.pub_type.isin(['FRONTEND','BACKEND','MEGA'])].copy()
ok['bucket']=np.where(ok.pub_type=='FRONTEND','fe','be'); ok['val']=np.where(ok.bucket=='fe',ok.o0_90,ok.s0_90)
ok['rank90']=ok.groupby('bucket').val.rank(pct=True)
ok['val7']=np.where(ok.bucket=='fe',ok.o7,ok.s7); ok['rank7']=ok.groupby('bucket').val7.rank(pct=True)
def body(path):
    t=open(path,encoding='utf-8',errors='ignore').read(); m=re.match(r'---\n.*?\n---\n(.*)',t,re.S); t=m.group(1) if m else t
    t=re.sub(r'<[^>]{0,400}>',' ',t); t=re.sub(r'!\[[^\]]*\]\([^)]*\)|\[\[.*?\]\]|https?://\S+|\b(?:img|src|png|gif|jpg|style|width|height|span|class)\b','',t); return t
D=[]
for r in M:
    k=r['key']
    if k not in ok.index or r['words']<1500: continue
    o=ok.loc[k]; D.append(dict(key=k,prod=k[:3],guru=r.get('guru'),brand=r.get('brand'),bucket=o.bucket,rank90=float(o.rank90),rank7=float(o.rank7),date=str(o.launch.date()),text=body(r['path'])[:120000],aff=o.aff,o7=float(o.o7),after=float(o.o8_90 if o.bucket=='fe' else o.s8_90)))
print('rebuilt testbed N',len(D),collections.Counter(d['bucket'] for d in D),'launch years',sorted(collections.Counter(d['date'][:4] for d in D).items()),'houses',collections.Counter(d['aff'][:12] for d in D).most_common(4))
txt=[d['text'] for d in D]; idx=np.arange(len(D)); dates=np.array([d['date'] for d in D])
def sp(a,b): return stats.spearmanr(a,b)[0] if len(set(np.round(a,6)))>1 else float('nan')
def boot(a,b,B=3000):
    rng=np.random.default_rng(3);v=[]
    for _ in range(B):
        i=rng.integers(0,len(a),len(a)); s=sp(a[i],b[i])
        if not np.isnan(s): v.append(s)
    return np.percentile(v,[2.5,97.5])
def zfeat(tr):
    tf=TfidfVectorizer(max_features=30000,ngram_range=(1,2),stop_words='english',sublinear_tf=True,min_df=3).fit([txt[i] for i in tr]); A=tf.transform(txt)
    sv=TruncatedSVD(min(20,len(tr)-2),random_state=0).fit(A[tr]); return tf,sv,sv.transform(A)
def fitp(Z,tr,te,y): return make_pipeline(StandardScaler(),RidgeCV(alphas=np.logspace(0,4,9))).fit(Z[tr],y[tr]).predict(Z[te])
def prodmean(tr,te,y,key,k=3):
    gm=y[tr].mean();Sx=collections.defaultdict(float);N=collections.Counter()
    for i in tr: Sx[D[i][key]]+=y[i];N[D[i][key]]+=1
    return np.array([(Sx[D[i][key]]+k*gm)/(N[D[i][key]]+k) for i in te])

y=np.array([d['rank90'] for d in D]); pt=np.array([d['key'][:3] for d in D])
from sklearn.linear_model import LinearRegression
print('Does the text model add anything beyond house and product? (90-day rank)')
for CUT in ['2025-01-01','2025-07-01','2025-10-01','2026-01-01']:
    tr=idx[dates<CUT]; te=idx[dates>=CUT]; tf,sv,Z=zfeat(tr); p=fitp(Z,tr,te,y); hm=prodmean(tr,te,y,'aff'); pm=prodmean(tr,te,y,'prod')
    # residual test: correlation of text prediction with result after removing house and product averages (fit on train)
    ptr=np.zeros(len(tr)); 
    from sklearn.model_selection import KFold
    for a,b in KFold(5,shuffle=True,random_state=0).split(tr):
        tfa,sva,Za=zfeat(tr[a]); ptr[b]=fitp(Za,tr[a],tr[b],y)
    def loo(key):
        gm=y[tr].mean();Sx=collections.defaultdict(float);N=collections.Counter()
        for i in tr: Sx[D[i][key]]+=y[i];N[D[i][key]]+=1
        return np.array([(Sx[D[i][key]]-y[i]+3*gm)/(N[D[i][key]]-1+3) for i in tr])
    Btr=np.c_[loo('aff'),loo('prod')]; Bte=np.c_[hm,pm]
    base=LinearRegression().fit(Btr,y[tr]); full=LinearRegression().fit(np.c_[Btr,ptr],y[tr])
    pb=base.predict(Bte); pf=full.predict(np.c_[Bte,p])
    ox=np.array([j for j,i in enumerate(te) if D[i]['aff'].startswith('Oxford')])
    print(f'  cut {CUT} test {len(te)}: house+product {sp(pb,y[te]):+.2f} (miss {np.mean(abs(pb-y[te]))*9:.2f}) | + word patterns {sp(pf,y[te]):+.2f} (miss {np.mean(abs(pf-y[te]))*9:.2f}) | word patterns alone {sp(p,y[te]):+.2f} | inside Oxford group only: text {sp(p[ox],y[te][ox]):+.2f}, product avg {sp(pm[ox],y[te][ox]):+.2f} n={len(ox)}',flush=True)
