import pandas as pd, numpy as np, re, sys
import os as _os; DATA=_os.environ.get('PROMO_MODEL_DATA',_os.path.dirname(_os.path.abspath(__file__))); HANDOFF=_os.environ.get('PROMO_HANDOFF',DATA+'/NOT_IN_PACK/promo-analyzer-handoff')  # paths: see tools/promo-model/README.md
a=pd.read_csv(sys.argv[1],low_memory=False,dtype=str)
print(list(a.columns)); print('rows',len(a))
def num(s): return pd.to_numeric(s.str.replace(r'[$,%]','',regex=True),errors='coerce')
a.columns=[c.strip() for c in a.columns]
ren={'Affiliate':'aff','Creative Code':'code','Primary Item':'item','IRIS Promotion Link':'iris_link','Total IRIS Promotion Views':'views','Total IRIS Clicks to Order From':'clicks','Total Gross Orders':'orders','Total Gross Revenue':'rev','Avg. Cart Value':'cart','Conversion Rate':'cr'}
a=a.rename(columns=ren)
for c in ['views','clicks','orders','rev','cart']: a[c]=num(a[c])
print(a[['aff','code','iris_link','views','clicks','orders','rev','cart']].head(5).to_string())
print('distinct codes',a.code.nunique(),'distinct links',a.iris_link.nunique(),'links null',a.iris_link.isna().sum())
print('totals: views',a.views.sum(),'orders',a.orders.sum(),'rev',round(a.rev.sum()))
print('rows with views>0',(a.views>0).sum(),'views==0 & orders>0',((a.views.fillna(0)==0)&(a.orders>0)).sum(),'share of orders on rows with no views',round(a[(a.views.fillna(0)==0)].orders.sum()/a.orders.sum(),3))
print('rows/code: median',a.groupby('code').size().median(),'max',a.groupby('code').size().max())
d=pd.read_pickle((DATA+'/NOT_IN_PACK/daily/daily.pkl'))
dl=d.groupby('iris_link').agg(d_orders=('orders','sum'),first=('day','min'),last=('day','max'),page=('page','first'),npages=('page','nunique'),code_d=('code','first'),pub_type=('pub_type','first')).reset_index()
al=a.groupby('iris_link',as_index=False).agg(views=('views','sum'),clicks=('clicks','sum'),orders=('orders','sum'),rev=('rev','sum'),code=('code','first'),aff=('aff','first'))
m=al.merge(dl,on='iris_link',how='outer',indicator=True)
print('link join:',m._merge.value_counts().to_dict())
b=m[m._merge=='both']; print('matched links: sheet orders',b.orders.sum(),'daily orders',b.d_orders.sum(),'| corr of orders',round(np.corrcoef(b.orders,b.d_orders)[0,1],3),'| median ratio daily/sheet',round((b.d_orders/b.orders.replace(0,np.nan)).median(),2))
print('share of daily orders on links found in the sheet',round(b.d_orders.sum()/dl.d_orders.sum(),3),'| share of sheet orders on links found in daily',round(b.orders.sum()/al.orders.sum(),3))
print('IRIS id vs first sale date (is the id sequential?):')
b=b.assign(iid=pd.to_numeric(b.iris_link.str.extract(r'preview-promo/(\d+)')[0],errors='coerce')); bb=b.dropna(subset=['iid']); from scipy import stats
print('   spearman(id, first day) =',round(stats.spearmanr(bb.iid,bb['first'].astype('int64'))[0],3),'n',len(bb))
m.to_pickle((DATA+'/NOT_IN_PACK/sheet/link_join.pkl')); a.to_pickle((DATA+'/NOT_IN_PACK/sheet/alltime.pkl'))
