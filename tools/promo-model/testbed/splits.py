import pandas as pd, numpy as np, re, collections
import os as _os; DATA=_os.environ.get('PROMO_MODEL_DATA',_os.path.dirname(_os.path.abspath(__file__))); HANDOFF=_os.environ.get('PROMO_HANDOFF',DATA+'/NOT_IN_PACK/promo-analyzer-handoff')  # paths: see tools/promo-model/README.md
from scipy import stats
df=pd.read_pickle((DATA+'/NOT_IN_PACK/daily/daily.pkl'))
df=df[df.pub_type.isin(['FRONTEND','BACKEND','MEGA'])&df.page.notna()]
# a split test = same creative code, same vendor (list), same day, 2+ page versions with orders
g=df.groupby(['code','vendor','day','page'],as_index=False).agg(orders=('orders','sum'),sales=('sales','sum'))
cnt=g.groupby(['code','vendor','day']).page.transform('nunique'); g2=g[cnt>=2]
print('code-list-days with 2+ page versions selling:',g2.groupby(['code','vendor','day']).ngroups,'| codes involved',g2.code.nunique())
# pair up versions within code+vendor over the days both sold
rows=[]
for (code,vendor),x in g2.groupby(['code','vendor']):
    piv=x.pivot_table(index='day',columns='page',values='orders',aggfunc='sum')
    pages=list(piv.columns)
    for i in range(len(pages)):
        for j in range(i+1,len(pages)):
            both=piv[[pages[i],pages[j]]].dropna()
            if len(both)<3: continue
            a,b=both[pages[i]].sum(),both[pages[j]].sum()
            rows.append((code,vendor,pages[i],pages[j],len(both),a,b))
T=pd.DataFrame(rows,columns=['code','vendor','A','B','days','oa','ob']); T['n']=T.oa+T.ob
print('version pairs sharing a list for 3+ days:',len(T),'| with 50+ combined orders:',(T.n>=50).sum(),'| 200+:',(T.n>=200).sum())
# pool the same A-vs-B pair across lists within a code
P=T.groupby(['code','A','B'],as_index=False).agg(lists=('vendor','nunique'),days=('days','sum'),oa=('oa','sum'),ob=('ob','sum')); P['n']=P.oa+P.ob
P=P[P.n>=100].copy()
P['share_hi']=P[['oa','ob']].max(axis=1)/P.n
P['p']=[stats.binomtest(int(max(a,b)),int(a+b),0.5).pvalue for a,b in zip(P.oa,P.ob)]
print('pooled version pairs with 100+ orders:',len(P),'| codes',P.code.nunique(),'| clear winner (p<0.01 if traffic was split evenly):',(P.p<0.01).sum())
print('winner share of orders: median',round(P.share_hi.median(),3),'p75',round(P.share_hi.quantile(.75),3),'p90',round(P.share_hi.quantile(.9),3))
print('implied lift of winner over loser: median',round((P.share_hi/(1-P.share_hi)-1).median()*100),'%  p75',round((P.share_hi/(1-P.share_hi)-1).quantile(.75)*100),'%')
print('by year (first day of code):'); 
# naming of versions: what kinds of change
def kind(a,b):
    s=(str(a)+' || '+str(b)).lower(); k=[]
    if re.search(r'\bhl\b|headline|\bhead\b',s): k.append('headline')
    if re.search(r'lead|relead|re-lead',s): k.append('lead')
    if re.search(r'to\d{2,4}\b|\$\d+|price|pricing|quarterly|monthly|lifetime|\b\d+ ?month|year\b',s): k.append('price/term')
    if re.search(r'video|vsl|html|text|true mobile|fullscreen|thumb',s): k.append('format')
    if re.search(r'control',s): k.append('has control')
    if re.search(r'order form|\bof\b|cart',s): k.append('order form')
    return k or ['other']
kc=collections.Counter(); 
for a,b in zip(P.A,P.B):
    for k in kind(a,b): kc[k]+=1
print('kinds of change named in the versions (a pair can count twice):',dict(kc))
ctl=P[P.A.str.contains('control',case=False,na=False)^P.B.str.contains('control',case=False,na=False)].copy()
ctl['ctl_orders']=np.where(ctl.A.str.contains('control',case=False,na=False),ctl.oa,ctl.ob); ctl['ctl_won']=ctl.ctl_orders>ctl.n/2
print('pairs with one version named Control:',len(ctl),'| control out-sold the challenger in',round(ctl.ctl_won.mean(),2),'| among clear results (p<0.01):',round(ctl[ctl.p<0.01].ctl_won.mean(),2),'n',(ctl.p<0.01).sum())
pd.set_option('display.width',250,'display.max_colwidth',70)
print(P.sort_values('n',ascending=False).head(14)[['code','A','B','lists','oa','ob','share_hi']].to_string())
P.to_csv((DATA+'/NOT_IN_PACK/daily/split_tests.csv'),index=False); T.to_csv((DATA+'/NOT_IN_PACK/daily/split_tests_by_list.csv'),index=False)
