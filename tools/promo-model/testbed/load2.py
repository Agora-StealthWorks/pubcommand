import openpyxl,glob,pandas as pd,time,sys
import os as _os; DATA=_os.environ.get('PROMO_MODEL_DATA',_os.path.dirname(_os.path.abspath(__file__))); HANDOFF=_os.environ.get('PROMO_HANDOFF',DATA+'/NOT_IN_PACK/promo-analyzer-handoff')  # paths: see tools/promo-model/README.md
rows=[]
for f in sorted(glob.glob((DATA+'/NOT_IN_PACK/daily2/*/*.xlsx'))):
    t=time.time(); wb=openpyxl.load_workbook(f,read_only=True,data_only=True); ws=wb.worksheets[0]; it=ws.iter_rows(values_only=True); h=[str(x).strip() if x else '' for x in next(it)]
    ix={k:h.index(k) for k in ['Day(Transaction Date)','Creative Code','Promo Code','Month(Promo Mail Date)','Pub Type','Orders','Sales']}; n=0
    for r in it:
        if len(r)<=max(ix.values()) or r[ix['Creative Code']] is None: continue
        rows.append(tuple(r[ix[k]] for k in ix)); n+=1
    print(f.split('/')[-1].strip(),n,round(time.time()-t),flush=True)
d=pd.DataFrame(rows,columns=['day','code','promo_code','mail_month','pub_type','orders','sales']); d.to_pickle((DATA+'/NOT_IN_PACK/daily2/mail.pkl')); print(len(d), d.mail_month.isna().mean(), d.day.max())
