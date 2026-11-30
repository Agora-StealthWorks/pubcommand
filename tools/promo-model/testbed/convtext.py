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

E=pd.read_pickle((DATA+'/inputs/conv_adj.pkl'))
keep=[i for i,d in enumerate(D) if d['key'] in E.index and E.loc[d['key'],'n_lists']>=3]
print('testbed promos with a same-list conversion score:',len(keep),collections.Counter(D[i]['bucket'] for i in keep))
yc=np.array([E.loc[d['key'],'conv_adj'] if d['key'] in E.index else np.nan for d in D]); keep=np.array(keep)
for CUT in ['2025-01-01','2025-07-01','2025-10-01','2026-01-01']:
    tr=keep[dates[keep]<CUT]; te=keep[dates[keep]>=CUT]
    if len(te)<15 or len(tr)<25: print('  cut',CUT,'too few',len(tr),len(te)); continue
    tf,sv,Z=zfeat(tr); p=fitp(Z,tr,te,yc); lo,hi=boot(p,yc[te]); pm=prodmean(tr,te,yc,'prod')
    print(f'  cut {CUT} train {len(tr)} test {len(te)}: word patterns -> same-list conversion {sp(p,yc[te]):+.2f} [{lo:+.2f},{hi:+.2f}] | product avg {sp(pm,yc[te]):+.2f}',flush=True)
