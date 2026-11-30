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
for tname,tk in [('90-day result rank','rank90'),('first-7-day rank','rank7')]:
    y=np.array([d[tk] for d in D]); print(f'\n[{tname}]')
    for CUT in ['2025-01-01','2025-07-01','2025-10-01','2026-01-01','2026-04-01']:
        tr=idx[dates<CUT]; te=idx[dates>=CUT]
        if len(te)<25: continue
        tf,sv,Z=zfeat(tr); p=fitp(Z,tr,te,y); lo,hi=boot(p,y[te]); pm=prodmean(tr,te,y,'prod'); hm=prodmean(tr,te,y,'aff')
        fe=np.array([j for j,i in enumerate(te) if D[i]['bucket']=='fe']); be=np.array([j for j,i in enumerate(te) if D[i]['bucket']=='be'])
        print(f'  cut {CUT} train {len(tr)} test {len(te)}: word patterns {sp(p,y[te]):+.2f} [{lo:+.2f},{hi:+.2f}] (fe {sp(p[fe],y[te][fe]):+.2f} n={len(fe)}, be {sp(p[be],y[te][be]):+.2f} n={len(be)}) | product avg {sp(pm,y[te]):+.2f} | house avg {sp(hm,y[te]):+.2f} | miss {np.mean(abs(p-y[te]))*9:.2f} vs avg-guess {np.mean(abs(y[tr].mean()-y[te]))*9:.2f}',flush=True)
        if CUT=='2025-10-01' and tk=='rank90':
            obs=sp(p,y[te]); rng=np.random.default_rng(11); c=0
            for _ in range(2000):
                yp=y.copy(); yp[tr]=rng.permutation(yp[tr]); c+= sp(fitp(Z,tr,te,yp),y[te])>=obs
            print('     shuffle test share >= observed:',c/2000)
            r=make_pipeline(StandardScaler(),RidgeCV(alphas=np.logspace(0,4,9))).fit(Z[tr],y[tr]); w=(r[-1].coef_/r[0].scale_)@sv.components_; terms=np.array(tf.get_feature_names_out())
            print('     UP:',', '.join(terms[np.argsort(-w)[:22]])); print('     DOWN:',', '.join(terms[np.argsort(w)[:22]]))
            o=np.argsort(p); n3=len(te)//3; print('     actual mean rank of model bottom/middle/top third:',[round(float(y[te][o[a:b]].mean()),2) for a,b in [(0,n3),(n3,2*n3),(2*n3,len(te))]])
            # does copy add to early results? predict after-day-7 rank from o7 rank alone vs o7 + text
            a7=np.array([d['rank7'] for d in D]); 
            X1=a7.reshape(-1,1); X2=np.c_[a7,fitp(Z,tr,idx,y)]
            from sklearn.linear_model import LinearRegression
            m1=LinearRegression().fit(X1[tr],y[tr]); print('     first-7-day rank alone -> 90-day rank, test rho',round(sp(m1.predict(X1[te]),y[te]),2))
json.dump([{k:v for k,v in d.items() if k!='text'} for d in D],open((DATA+'/NOT_IN_PACK/scripts/testbed2.json'),'w'))
