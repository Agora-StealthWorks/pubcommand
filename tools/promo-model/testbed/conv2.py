import pandas as pd, numpy as np, re, json, collections, warnings
import os as _os; DATA=_os.environ.get('PROMO_MODEL_DATA',_os.path.dirname(_os.path.abspath(__file__))); HANDOFF=_os.environ.get('PROMO_HANDOFF',DATA+'/NOT_IN_PACK/promo-analyzer-handoff')  # paths: see tools/promo-model/README.md
from scipy import stats
warnings.filterwarnings('ignore')
m=pd.read_pickle((DATA+'/NOT_IN_PACK/sheet/link_join.pkl')); d=pd.read_pickle((DATA+'/NOT_IN_PACK/daily/daily.pkl'))
lk=d.groupby('iris_link').agg(vendor=('vendor','first'),page=('page','first'),ctype=('channel_type','first'),first=('day','min'),last=('day','max'),pub=('pub_type','first')).reset_index()
b=m[m._merge=='both'][['iris_link','views','orders','rev','code']].merge(lk,on='iris_link'); b['k']=b.code.str.upper().str.replace(r'\s','',regex=True)
v=b[(b.views>=5000)&b.pub.isin(['FRONTEND','BACKEND','MEGA'])&b.vendor.notna()].copy(); v['cr']=v.orders/v.views; v=v[v.cr<0.2]
v['lc']=np.log(v.cr); v['w']=np.sqrt(v.views)
print('links with 5,000+ views:',len(v),'promos',v.k.nunique(),'lists',v.vendor.nunique(),'| median conversion %',round(100*v.cr.median(),3),'| 10th-90th pct',(100*v.cr.quantile([.1,.9])).round(3).tolist())
# two-way additive model on log conversion, alternating weighted means with shrinkage (k=3 pseudo-links)
mu=np.average(v.lc,weights=v.w); pe=pd.Series(0.0,index=v.k.unique()); le=pd.Series(0.0,index=v.vendor.unique())
for _ in range(40):
    res=v.lc-mu-v.vendor.map(le); pe=(res*v.w).groupby(v.k).sum()/((v.w).groupby(v.k).sum()+3*v.w.mean())
    res=v.lc-mu-v.k.map(pe); le=(res*v.w).groupby(v.vendor).sum()/((v.w).groupby(v.vendor).sum()+3*v.w.mean())
def r2(p): return 1-np.average((v.lc-p)**2,weights=v.w)/np.average((v.lc-mu)**2,weights=v.w)
# one-way fits for comparison
pe1=((v.lc-mu)*v.w).groupby(v.k).sum()/(v.w.groupby(v.k).sum()+3*v.w.mean()); le1=((v.lc-mu)*v.w).groupby(v.vendor).sum()/(v.w.groupby(v.vendor).sum()+3*v.w.mean())
print('variation in conversion across links explained by: the list alone',round(r2(mu+v.vendor.map(le1)),2),'| the promo alone',round(r2(mu+v.k.map(pe1)),2),'| both together',round(r2(mu+v.k.map(pe)+v.vendor.map(le)),2))
print('typical gap: a list one step (1 sd) better converts',round(float(np.exp(le.std())),2),'x | a promo one step better converts',round(float(np.exp(pe.std())),2),'x on the same list')
vt=v.groupby('ctype').apply(lambda x: np.exp(np.average(x.lc,weights=x.w))*100).round(3).to_dict(); print('conversion % by traffic type',vt)
S=pd.read_pickle((DATA+'/inputs/code_summary.pkl'))
E=pd.DataFrame({'conv_adj':pe,'n_links':v.groupby('k').size(),'n_lists':v.groupby('k').vendor.nunique(),'views':v.groupby('k').views.sum(),'raw_cr':v.groupby('k').orders.sum()/v.groupby('k').views.sum()}).join(S[['launch','pub_type','o7','o8_90','s8_90','o0_90','s0_90','life_o']],how='left')
E.to_pickle((DATA+'/inputs/conv_adj.pkl')); g=E[(E.n_lists>=3)&(E.views>=50000)]
print('promos with a stable same-list conversion score (3+ lists, 50K+ views):',len(g),g.pub_type.value_counts().to_dict())
for pt,col in [('FRONTEND','o0_90'),('BACKEND','s0_90')]:
    x=g[g.pub_type==pt]; print(f'   {pt} n={len(x)}: same-list conversion vs 90-day result rho {stats.spearmanr(x.conv_adj,x[col])[0]:+.2f} | vs total views {stats.spearmanr(x.conv_adj,x.views)[0]:+.2f} | raw conversion vs result {stats.spearmanr(x.raw_cr,x[col])[0]:+.2f}')
# ---------- version pairs with views: same promo, same list, overlapping dates
p=v.groupby(['k','vendor','page'],as_index=False).agg(views=('views','sum'),orders=('orders','sum'),first=('first','min'),last=('last','max'))
rows=[]
for (k,vd),x in p.groupby(['k','vendor']):
    if len(x)<2: continue
    x=x.reset_index(drop=True)
    for i in range(len(x)):
        for j in range(i+1,len(x)):
            a,c=x.loc[i],x.loc[j]
            ov=(min(a['last'],c['last'])-max(a['first'],c['first'])).days
            if ov<2: continue
            rows.append((k,vd,a.page,c.page,a.views,c.views,a.orders,c.orders,ov))
P=pd.DataFrame(rows,columns=['k','vendor','A','B','va','vb','oa','ob','overlap_days'])
P['cra']=P.oa/P.va; P['crb']=P.ob/P.vb; P['lift']=np.maximum(P.cra,P.crb)/np.minimum(P.cra,P.crb)-1
P['view_share_hi']=np.maximum(P.va,P.vb)/(P.va+P.vb)
pp=(P.oa+P.ob)/(P.va+P.vb); z=(P.cra-P.crb)/np.sqrt(pp*(1-pp)*(1/P.va+1/P.vb)); P['pval']=2*(1-stats.norm.cdf(abs(z)))
print('\nversion pairs on the same list with overlapping dates and views on both:',len(P),'| promos',P.k.nunique())
even=P[P.view_share_hi<=0.65]; print('pairs where views were split roughly evenly (no worse than 65/35):',len(even),'| clear winner on conversion (p<0.01):',(even.pval<0.01).sum(),'| median lift of winner in clear ones:',round(100*even[even.pval<0.01].lift.median()),'%','| median lift all even pairs',round(100*even.lift.median()),'%')
def kind(a,b):
    s=(str(a)+' || '+str(b)).lower()
    if re.search(r'order form',s): return 'order form involved'
    if re.search(r'\bhl\b|headline',s): return 'headline'
    if re.search(r'lead',s): return 'lead'
    if re.search(r'to\d{2,4}\b|\$\d+|quarterly|monthly|\d+ ?month|\(\d+m\)',s): return 'price or term'
    if re.search(r'video|vsl|html|mobile|playbar|ctp|thumb|camera',s): return 'format or page'
    return 'other'
even=even.assign(kind=[kind(a,c) for a,c in zip(even.A,even.B)])
print(even.groupby('kind').agg(pairs=('lift','size'),clear=('pval',lambda s:(s<0.01).sum()),median_lift_pct=('lift',lambda s:round(100*s.median()))).to_string())
P.round(5).to_csv((DATA+'/version_pairs_with_views.csv'),index=False)
pd.set_option('display.width',260,'display.max_colwidth',60)
ex=even[(even.pval<0.01)&even.kind.isin(['headline','lead'])].sort_values('va',ascending=False).head(8)
print(ex[['k','A','B','va','vb','cra','crb']].assign(cra=lambda t:(100*t.cra).round(3),crb=lambda t:(100*t.crb).round(3)).to_string())
