import pandas as pd, numpy as np, re, json, collections, warnings
import os as _os; DATA=_os.environ.get('PROMO_MODEL_DATA',_os.path.dirname(_os.path.abspath(__file__))); HANDOFF=_os.environ.get('PROMO_HANDOFF',DATA+'/NOT_IN_PACK/promo-analyzer-handoff')  # paths: see tools/promo-model/README.md
from scipy import stats
warnings.filterwarnings('ignore')
E=pd.read_pickle((DATA+'/inputs/conv_adj.pkl')); S=pd.read_pickle((DATA+'/inputs/code_summary.pkl'))
END=pd.Timestamp('2026-11-27')
ok=S[(S.launch>'2022-01-15')&(S.launch<=END-pd.Timedelta(days=90))&S.pub_type.isin(['FRONTEND','BACKEND','MEGA'])].copy()
ok['bucket']=np.where(ok.pub_type=='FRONTEND','fe','be'); ok['val']=np.where(ok.bucket=='fe',ok.o0_90,ok.s0_90); ok['rank90']=ok.groupby('bucket').val.rank(pct=True)
R=json.load(open((HANDOFF+'/05-raw-data/railway-live-volume-2026-11-30/reviews.json')))
def norm(c): return re.sub(r'\s','',(c or '').upper())
rows=[]
for x in R:
    k=norm(x.get('promoCode'))
    if not k: continue
    t=x.get('training') or {}; sec=x.get('sections') or {}
    first=x.get('predictedScore') if x.get('predictedScore') is not None else (x.get('effectivenessScore') if not t.get('calibratedEffectiveness') else None)
    ev=sec.get('evaldo') or ''; cub=sec.get('cub') or ''
    d=dict(k=k,name=(x.get('displayName') or x['filename'])[:24],date=x['date'][:10],first=first,my=t.get('myScore'),
           ev_strong=len(re.findall(r'\bStrong\b',ev)),ev_missing=len(re.findall(r'\bMissing\b',ev)),ev_weak=len(re.findall(r'weak',ev,re.I)),
           cub_unb=len(re.findall(r'unbelievable',cub,re.I)),cub_bor=len(re.findall(r'"boring"|\bboring\b',cub,re.I)),cub_conf=len(re.findall(r'confusing',cub,re.I)))
    if not t.get('calibratedEffectiveness'):
        for s in (x.get('subScores') or []): d['d_'+s['dimension'].split()[0].lower()]=s['score']
    rows.append(d)
A=pd.DataFrame(rows).drop_duplicates('k').set_index('k')
A=A.join(ok[['rank90','bucket','launch']],how='left').join(E[['conv_adj','n_lists','views']],how='left')
A['scored_before_launch']=pd.to_datetime(A.date)<=A.launch+pd.Timedelta(days=7)
print('analysed promos with a creative code:',len(A),'| with 90-day result:',A.rank90.notna().sum(),'| with same-list conversion (3+ lists):',((A.n_lists>=3)).sum(),'| scored within a week of launch or earlier:',int(A.scored_before_launch.sum()))
def rep(lbl,x,y):
    mm=x.notna()&y.notna(); n=int(mm.sum())
    if n<8: print(f'   {lbl:34} n={n}'); return
    a=x[mm].values.astype(float);b=y[mm].values.astype(float); r=stats.spearmanr(a,b)[0]; rng=np.random.default_rng(2)
    bs=[stats.spearmanr(a[i],b[i])[0] for i in (rng.integers(0,n,n) for _ in range(2000))]
    print(f'   {lbl:34} n={n:3} rho={r:+.2f} [{np.nanpercentile(bs,2.5):+.2f},{np.nanpercentile(bs,97.5):+.2f}]')
cols=['first','d_hook','d_believability','d_specificity','d_emotional','d_momentum','d_offer','d_call','d_audience','ev_strong','ev_missing','cub_unb','cub_bor','cub_conf','my']
for tname,tgt,mask in [('90-DAY RESULT RANK',A.rank90,A.rank90.notna()),('SAME-LIST CONVERSION (what copy controls)',A.conv_adj.where(A.n_lists>=3),A.n_lists>=3),('90-DAY RANK, promos scored at or before launch only',A.rank90.where(A.scored_before_launch),A.scored_before_launch)]:
    print('\n'+tname)
    for c in cols:
        if c in A: rep(c,A[c],tgt)
A.to_pickle((DATA+'/inputs/analysed_join.pkl'))
print('\nscored at or before launch:'); print(A[A.scored_before_launch&A.rank90.notna()][['name','date','launch','first','rank90']].sort_values('first',ascending=False).assign(rank90=lambda t:t.rank90.round(2)).to_string())
