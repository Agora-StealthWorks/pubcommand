# "Same-list pull": how a promo sells compared with other promos sent to the same lists. No views needed.
import os as _os; DATA=_os.environ.get('PROMO_MODEL_DATA',_os.path.dirname(_os.path.abspath(__file__))); HANDOFF=_os.environ.get('PROMO_HANDOFF',DATA+'/NOT_IN_PACK/promo-analyzer-handoff')  # paths: see tools/promo-model/README.md
import pandas as pd, numpy as np, warnings
from scipy import stats
warnings.filterwarnings('ignore')
d=pd.read_pickle((DATA+'/NOT_IN_PACK/daily/daily.pkl')); d=d[d.pub_type.isin(['FRONTEND','BACKEND','MEGA'])&d.vendor.notna()].copy()
d['k']=d.code.str.upper().str.replace(r'\s','',regex=True); d['bucket']=np.where(d.pub_type=='FRONTEND','fe','be')
f=d.groupby(['k','vendor']).day.transform('min'); d['age']=(d.day-f).dt.days
w=d[d.age<30].groupby(['bucket','k','vendor'],as_index=False).agg(orders=('orders','sum'),sales=('sales','sum'),start=('day','min'))
END=d.day.max(); w=w[w.start<=END-pd.Timedelta(days=30)]
w=w[w.start>pd.Timestamp('2022-01-31')]
def fit(x,val,iters=40,k=2.0):
    x=x.copy(); x['y']=np.log(x[val].clip(lower=1)); mu=x.y.mean(); pe=pd.Series(0.0,index=x.k.unique()); le=pd.Series(0.0,index=x.vendor.unique())
    for _ in range(iters):
        r=x.y-mu-x.vendor.map(le); g=r.groupby(x.k); pe=g.sum()/(g.size()+k)
        r=x.y-mu-x.k.map(pe); g=r.groupby(x.vendor); le=g.sum()/(g.size()+k)
    return pe,le,mu
out=[]
for b,val in [('fe','orders'),('be','sales')]:
    x=w[w.bucket==b]
    for _ in range(3):
        x=x[x.groupby('vendor').k.transform('nunique')>=8]; x=x[x.groupby('k').vendor.transform('nunique')>=3]
    pe,le,mu=fit(x,val); n=x.groupby('k').vendor.nunique()
    r2=1-((np.log(x[val].clip(lower=1))-mu-x.k.map(pe)-x.vendor.map(le))**2).mean()/np.log(x[val].clip(lower=1)).var()
    r2l=1-((np.log(x[val].clip(lower=1))-mu-x.vendor.map(fit(x.assign(k='a'),val)[1]))**2).mean()/np.log(x[val].clip(lower=1)).var()
    # reliability: split each promo's lists in two halves at random, estimate separately, correlate
    rng=np.random.default_rng(0); rel=[]
    for s in range(20):
        h=rng.random(len(x))<0.5; a=fit(x[h],val)[0]; c=fit(x[~h],val)[0]; j=pd.concat([a,c],axis=1).dropna(); j=j[(x[h].groupby('k').size().reindex(j.index).fillna(0)>=2)&(x[~h].groupby('k').size().reindex(j.index).fillna(0)>=2)]
        r=stats.spearmanr(j.iloc[:,0],j.iloc[:,1])[0]; rel.append(2*r/(1+r))
    print(f'{b}: promo-list sends {len(x)}, promos {x.k.nunique()}, lists {x.vendor.nunique()} | variation explained: list alone {r2l:.2f}, list + promo {r2:.2f} | spread of promo effect: one step = {np.exp(pe.std()):.2f}x | reliability of the promo score {np.mean(rel):.2f}')
    out.append(pd.DataFrame({'pull':pe,'n_lists':n,'bucket':b}))
P=pd.concat(out); P['pull_rank']=P.groupby('bucket').pull.rank(pct=True)
S=pd.read_pickle((DATA+'/inputs/code_summary.pkl')); P=P.join(S[['launch','pub_type','aff','o0_90','s0_90']])
try:
    E=pd.read_pickle((DATA+'/inputs/conv_adj.pkl')); j=P.join(E[['conv_adj','n_lists']].rename(columns={'n_lists':'nl_v'}),how='inner'); j=j[j.nl_v>=3]
    print('same-list pull vs same-list conversion (views-based), promos with both:',len(j),'rho',round(stats.spearmanr(j.pull,j.conv_adj)[0],2))
except Exception as e: print(e)
for b,c in [('fe','o0_90'),('be','s0_90')]:
    x=P[P.bucket==b]; print(b,'pull vs 90-day total rho',round(stats.spearmanr(x.pull,x[c])[0],2),'| pull vs number of lists',round(stats.spearmanr(x.pull,x.n_lists)[0],2))
P.to_pickle((DATA+'/inputs/pull.pkl')); print('promos with a pull score',len(P),P.bucket.value_counts().to_dict(),'by house',P.aff.value_counts().to_dict())
