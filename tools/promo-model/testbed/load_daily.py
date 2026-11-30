import sys,os,glob,csv,time
from openpyxl import load_workbook
root=sys.argv[1]; out=sys.argv[2]
files=sorted(glob.glob(os.path.join(root,'*','*.xlsx')))
w=None; hdr0=None; tot=0
with open(out,'w',newline='',encoding='utf-8') as fo:
    for f in files:
        t=time.time(); wb=load_workbook(f,read_only=True,data_only=True)
        for ws in wb.worksheets:
            it=ws.iter_rows(values_only=True); hdr=next(it,None)
            if hdr is None: continue
            hdr=[str(h).strip() if h is not None else '' for h in hdr]
            while hdr and hdr[-1]=='': hdr.pop()
            if hdr0 is None:
                hdr0=hdr; w=csv.writer(fo); w.writerow(hdr0+['src_file']); print('HEADER',hdr0,flush=True)
            elif hdr!=hdr0: print('  header differs in',os.path.basename(f),ws.title,hdr,flush=True)
            n=0
            for r in it:
                r=list(r[:len(hdr)])
                if all(v is None for v in r): continue
                d=dict(zip(hdr,r)); w.writerow([d.get(h) for h in hdr0]+[os.path.basename(f).strip()]); n+=1
            tot+=n; print(f'{os.path.basename(f).strip():46} {ws.title:12} rows {n:7}  {time.time()-t:.0f}s',flush=True)
        wb.close()
print('TOTAL',tot)
