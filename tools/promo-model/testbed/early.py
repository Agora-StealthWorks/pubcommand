import pandas as pd, numpy as np, re
import os as _os; DATA=_os.environ.get('PROMO_MODEL_DATA',_os.path.dirname(_os.path.abspath(__file__))); HANDOFF=_os.environ.get('PROMO_HANDOFF',DATA+'/NOT_IN_PACK/promo-analyzer-handoff')  # paths: see tools/promo-model/README.md
from scipy import stats
df=pd.read_pickle((DATA+'/NOT_IN_PACK/daily/daily.pkl'))
df['k']=df.code.str.upper().str.replace(r'\s','',regex=True)
END=df.day.max(); START=df.day.min()
first=df.groupby('k').day.min().rename('launch')
df=df.join(first,on='k'); df['age']=(df.day-df.launch).dt.days
df['ext']=(df.channel_type=='Acquisition')
def win(a,b,col='orders',mask=None):
    d=df[(df.age>=a)&(df.age<b)] if mask is None else df[(df.age>=a)&(df.age<b)&mask]
    return d.groupby('k')[col].sum()
S=pd.DataFrame({'launch':first})
S['pub_type']=df.groupby('k').pub_type.agg(lambda s:s.value_counts().index[0]); S['aff']=df.groupby('k').affiliate.agg(lambda s:s.value_counts().index[0])
for n in [1,3,7,14,30]: S[f'o{n}']=win(0,n)
S['o7_ext']=win(0,7,mask=df.ext); S['s7']=win(0,7,'sales')
S['o8_90']=win(7,90); S['o0_90']=win(0,90); S['s0_90']=win(0,90,'sales'); S['s8_90']=win(7,90,'sales'); S['o31_180']=win(30,180); S['o0_180']=win(0,180)
S['life_o']=df.groupby('k').orders.sum(); S['life_s']=df.groupby('k').sales.sum(); S['days_active']=df.groupby('k').day.nunique(); S['last']=df.groupby('k').day.max()
S['v7']=df[df.age<7].groupby('k').vendor.nunique(); S['ext_share']=win(0,10**6,mask=df.ext)/S.life_o
S=S.fillna(0)
S['span']=(S['last']-S.launch).dt.days
print('codes',len(S),'| launched after 15 Jan 2022:',(S.launch>'2022-01-15').sum(),'| with 90+ days of follow-up:',((S.launch>'2022-01-15')&(S.launch<=END-pd.Timedelta(days=90))).sum())
E=S[(S.launch>'2022-01-15')&(S.launch<=END-pd.Timedelta(days=90))].copy()
print('pub types',E.pub_type.value_counts().to_dict())
print('how concentrated: share of 90-day orders arriving in first 7 days (median)',round((E.o7/E.o0_90.replace(0,np.nan)).median(),2),'first 30 days',round((E.o30/E.o0_90.replace(0,np.nan)).median(),2))
print('median active span days',E.span.median(),'p75',E.span.quantile(.75),'| share of lifetime orders in first 90 days (median)',round((E.o0_90/E.life_o).median(),2))
def rep(lbl,x,y,m):
    a=x[m];b=y[m]; r=stats.spearmanr(a,b)[0]; rng=np.random.default_rng(5); n=len(a); av=a.values;bv=b.values
    bs=[stats.spearmanr(av[i],bv[i])[0] for i in (rng.integers(0,n,n) for _ in range(1000))]
    print(f'   {lbl:46} n={n:4} rho={r:+.2f} [{np.percentile(bs,2.5):+.2f},{np.percentile(bs,97.5):+.2f}]')
for pt,met,early in [('FRONTEND','o','o'),('BACKEND','s','s')]:
    m=(E.pub_type==pt); print(f'\n{pt}: n={m.sum()}  (target = what happens AFTER the early window, days 8 to 90)')
    tgt=E.o8_90 if pt=='FRONTEND' else E.s8_90
    for n in [1,3,7]: rep(f'orders in first {n} day(s) -> orders/sales days 8-90',E[f'o{n}'],tgt,m)
    rep('first-7-day outside-list orders -> days 8-90',E.o7_ext,tgt,m)
    rep('number of lists used in first 7 days -> days 8-90',E.v7,tgt,m)
    rep('first 30 days -> days 31-180 (needs 180d follow-up)',E.o30,E.o31_180,m&(E.launch<=END-pd.Timedelta(days=180)))
    # time split: predict tercile of days 8-90 from first 7 days; thresholds learned on older promos
    old=m&(E.launch<'2025-10-01'); new=m&(E.launch>='2025-10-01')
    rep('TIME SPLIT, promos launched from 1 Oct 2025: first 7d -> days 8-90',E.o7,tgt,new)
    q=E.o7[old].quantile([1/3,2/3]).values; tq=tgt[old].quantile([1/3,2/3]).values
    pb=np.digitize(E.o7[new],q); ab=np.digitize(tgt[new],tq)
    print('      band from first 7 days vs actual band (low/mid/high), new promos: exact',round((pb==ab).mean(),2),'| base rate (most common band)',round(max(np.bincount(ab,minlength=3))/len(ab),2),'| called high and was high',round(((pb==2)&(ab==2)).sum()/max((pb==2).sum(),1),2),'| called low and ended high',round(((pb==0)&(ab==2)).sum()/max((pb==0).sum(),1),2),'| n',len(ab))
    print('      zero follow-on (nothing after day 7):',round((tgt[m]==0).mean(),2))
S.to_pickle((DATA+'/inputs/code_summary.pkl'))
# boundary-day check for export cap
d=df.groupby('day').orders.sum()
for b in ['2022-04-21','2022-08-11','2023-05-11','2024-04-11','2025-04-27','2026-04-08','2026-07-07']:
    b=pd.Timestamp(b); print('boundary',b.date(),'orders',int(d.get(b,0)),'prev day',int(d.get(b-pd.Timedelta(days=1),0)),'next day',int(d.get(b+pd.Timedelta(days=1),0)))
