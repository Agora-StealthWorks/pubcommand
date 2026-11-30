# Copy-only models. Declared before running: 7 feature sets, ridge on each, plus one blend. Time split at several cut dates.
import os as _os; DATA=_os.environ.get('PROMO_MODEL_DATA',_os.path.dirname(_os.path.abspath(__file__))); HANDOFF=_os.environ.get('PROMO_HANDOFF',DATA+'/NOT_IN_PACK/promo-analyzer-handoff')  # paths: see tools/promo-model/README.md
import json,re,sys,os,glob,math,collections,warnings
import numpy as np, pandas as pd
from scipy import stats
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.decomposition import TruncatedSVD
from sklearn.linear_model import RidgeCV
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
warnings.filterwarnings('ignore')
B=(HANDOFF+'')
PULL=pd.read_pickle((DATA+'/inputs/pull.pkl')); PULL=PULL.sort_values('n_lists',ascending=False); PULL=PULL[~PULL.index.duplicated(keep='first')]; S=pd.read_pickle((DATA+'/inputs/code_summary.pkl')); MAP=pd.read_pickle((DATA+'/inputs/map.pkl'))
M=json.load(open((DATA+'/inputs/matched.json')))
# apply the publisher's code map: it overrides heuristic matches
bypath={}
for r in M:
    if r['words']>=1500: bypath.setdefault(r['path'],r)
key_of={r['path']:r['key'] for r in M if r['words']>=1500}
for _,m in MAP[MAP.cat_path.notna()].iterrows(): key_of[m.cat_path]=m.k
def clean(path):
    t=open(path,encoding='utf-8',errors='ignore').read(); m=re.match(r'---\n(.*?)\n---\n(.*)',t,re.S); fm=m.group(1) if m else ''; t=m.group(2) if m else t
    g=re.search(r'^guru:\s*"?([^"\n]*)',fm,re.M)
    if '### Full text' in t:      # catalog note: one or more files, each with a metadata block then the copy. Keep the longest file's copy only.
        parts=re.split(r'(?m)^## File:.*$',t)[1:]; bodies=[p.split('### Full text',1)[1] for p in parts if '### Full text' in p]
        t=max(bodies,key=lambda b:len(b.split())) if bodies else t.split('### Full text',1)[1]
    else:                         # source-copy note: header bullets, a rule, then the copy
        cut=re.search(r'(?m)^- \*\*Creative Code:\*\*.*$',t); 
        if cut: t=t[cut.end():]
        t=re.sub(r'^\s*---\s*','',t.lstrip())
    t=re.sub(r'<[^>]{0,400}>',' ',t); t=re.sub(r'!\[[^\]]*\]\([^)]*\)|\[\[.*?\]\]|https?://\S+|\b(?:img|src|png|gif|jpg|style|width|height|span|class)\b','',t)
    return t, (g.group(1) if g else '')
best={}
for path,k in key_of.items():
    if not os.path.exists(path): continue
    t,g=clean(path); w=len(t.split())
    if w<1500: continue
    if k not in best or w>best[k][2]: best[k]=(t,g,w,path)
END=pd.Timestamp('2026-11-27')
D=[]
for k,(t,g,w,path) in best.items():
    if k not in PULL.index or k not in S.index: continue
    p=PULL.loc[k]; s=S.loc[k]
    if not (s.launch>pd.Timestamp('2022-01-15')): continue
    D.append(dict(key=k,prod=k[:3],guru=g,bucket=p.bucket,pull=float(p.pull),pull_rank=float(p.pull_rank),date=str(s.launch.date()),text=t[:150000],words=w,aff=s.aff))
print('copy + same-list pull score:',len(D),collections.Counter(d['bucket'] for d in D),'houses',collections.Counter(d['aff'][:10] for d in D).most_common(4),'years',sorted(collections.Counter(d['date'][:4] for d in D).items()))
idx=np.arange(len(D)); dates=np.array([d['date'] for d in D]); y=np.array([d['pull_rank'] for d in D])
full=[d['text'] for d in D]; lead=[' '.join(d['text'].split()[:700]) for d in D]; close=[' '.join(d['text'].split()[-1200:]) for d in D]; mid=[' '.join(d['text'].split()[700:-1200]) for d in D]

from sklearn.ensemble import RandomForestRegressor
MONTH=r'(?:January|February|March|April|May|June|July|August|September|October|November|December)'
def cnt(p,t,fl=re.I): return len(re.findall(p,t,fl))
def firstpos(p,t):
    m=re.search(p,t,re.I); return m.start()/max(len(t),1) if m else np.nan
EV={'q1_different':r"\b(?:unlike|different from|nothing like|never (?:before )?seen|has nothing to do with|forget (?:everything|what))\b",
    'q2_for_me':r"\byou(?:'ll| will| could| can| might)\b[^.]{0,60}(?:\$|\bprofit|\bgain|\bincome|\bretire|\bwealth|\brich)",
    'q3_real':r"\b(?:according to|reported|confirmed|study|data shows?|on record|documented|proof|proven|evidence)\b",
    'q4_holding_back':r"\b(?:the real (?:reason|problem)|not your fault|what(?:'s| is) (?:really )?holding|the truth is|here's the problem|most (?:people|investors) (?:never|don't|miss))\b",
    'q5_blame':r"\b(?:Wall Street|elites?|insiders|bureaucrats|politicians|big banks?|the (?:media|establishment|government|Fed)|they don't want you|rigged|greedy)\b",
    'q6_why_now':r"\b(?:right now|before it's too late|window (?:is|will)|days? (?:from now|away|left)|as soon as|any day now|time is running|deadline|by "+MONTH+r")\b",
    'q7_trust':r"\b(?:Ph\.?D|former|founder|years? of experience|I(?:'ve| have) (?:spent|been)|track record|my (?:readers|subscribers)|as seen (?:on|in)|featured (?:on|in)|bestselling|hedge fund|advis[eo]r to)\b",
    'q8_how_works':r"\b(?:here's how|how it works|works like this|it's simple|step (?:one|two|1|2)|the way it works|let me explain|here's what happens)\b",
    'q9_get_started':r"\b(?:to get started|get started|click (?:the|below|here)|join (?:us|me|now|today)|order form|subscribe|sign up|claim your)\b",
    'q10_lose':r"\b(?:nothing to lose|risk[- ]free|no risk|money[- ]back|full refund|every penny|no questions asked|guarantee)\b"}
def lessons(d):
    t=d['text']; words=t.split(); w=max(len(words),1); k=1000/w; L=' '.join(words[:700]); O=' '.join(words[:150]); C=' '.join(words[-1200:])
    sents=[s for s in re.split(r'(?<=[.!?])\s+',t) if len(s.split())>0]; paras=[p for p in re.split(r'\n\s*\n',t) if len(p.split())>0]
    sl=np.array([len(s.split()) for s in sents]) if sents else np.array([1]); pl=np.array([len(p.split()) for p in paras]) if paras else np.array([1])
    nums=re.findall(r'(?<![\w.])\d[\d,]*(?:\.\d+)?',t); f={}
    # --- Gary Halbert: write like you talk, specifics, short and easy, personal
    f['H_you_rate']=cnt(r"\byou(?:r|rs|'ll|'re|'ve|'d)?\b",t)*k; f['H_i_rate']=cnt(r"\b(?:I|I'm|I've|I'll|my|me)\b",t,0)*k; f['H_you_to_i']=f['H_you_rate']/(f['H_i_rate']+1)
    f['H_contractions']=cnt(r"\b\w+'(?:s|t|re|ve|ll|d|m)\b",t)*k; f['H_sent_len']=sl.mean(); f['H_short_sent_share']=(sl<=8).mean(); f['H_long_sent_share']=(sl>=30).mean()
    f['H_para_len']=np.median(pl); f['H_one_line_paras']=(pl<=12).mean(); f['H_word_len']=np.mean([len(x) for x in words]); f['H_long_words']=np.mean([len(re.sub(r'\W','',x))>=9 for x in words])
    f['H_precise_numbers']=np.mean([not re.search(r'(?:0|5)$',n.replace(',','').split('.')[0]) or '.' in n for n in nums]) if nums else 0; f['H_numbers']=len(nums)*k
    f['H_story_lead']=cnt(r"\b(?:I was|I remember|years ago|one (?:day|morning|night)|it was (?:a|the)|back in \d{4}|when I (?:was|first))\b",L)
    # --- Bond Halbert: editing for a greased slide
    f['B_subheads']=cnt(r'(?m)^#{1,4}\s|^\*\*[^*\n]{8,90}\*\*\s*$|^[A-Z][^.!?\n]{15,80}$',t,0)*k; f['B_ellipses']=cnt(r'\.\.\.|…',t)*k; f['B_parens']=cnt(r'\([^)]{3,120}\)',t)*k
    f['B_commas_per_sent']=t.count(',')/max(len(sents),1); f['B_bullets']=cnt(r'(?m)^\s*(?:[-*•✓●]|\d{1,2}[.)])\s+\S',t)*k
    f['B_transitions']=cnt(r"(?:^|[.!?]\s+)(?:And|But|So|Now|Look|Listen|You see|Here's why|Here's the thing|In fact|What's more|Think about it|That's why|Because|Yet|Still|Plus|Bottom line|The truth is|Let me explain|Fact is)\b",t,0)*k
    f['B_questions']=t.count('?')*k; f['B_exclaims']=t.count('!')*k; f['B_allcaps']=cnt(r'\b[A-Z]{4,}\b',t,0)*k
    # --- Makepeace: dominant emotion, proof, credibility, guarantee, premiums, bullets
    fear=cnt(r"\b(?:crash|collaps\w+|crisis|danger\w*|threat\w*|wipe[d]? out|los[es]\w*|bankrupt\w*|catastroph\w+|devastat\w+|panic|fear\w*|worr\w+|disaster|destroy\w*|risk\w*|warning|nightmare)\b",t)*k
    greed=cnt(r"\b(?:rich\w*|wealth\w*|millionaire|fortune|gains?|profits?|windfall|income|payout|cash|retire\w*|double|triple|\d+x|10-bagger|life-changing)\b",t)*k
    f['M_fear']=fear; f['M_greed']=greed; f['M_emotion_total']=fear+greed; f['M_fear_share']=fear/(fear+greed+1e-6)
    f['M_lead_fear']=cnt(r"\b(?:crash|collaps\w+|crisis|danger\w*|threat\w*|wipe|los[es]\w*|bankrupt\w*|catastroph\w+|warning|disaster)\b",L); f['M_lead_greed']=cnt(r"\b(?:rich\w*|wealth\w*|millionaire|fortune|gains?|profits?|windfall|income|retire\w*)\b",L)
    f['M_named_sources']=cnt(r"\b(?:Wall Street Journal|Forbes|Bloomberg|Reuters|CNBC|Fox|Barron's|Financial Times|New York Times|Washington Post|Goldman|Morgan Stanley|JPMorgan|BlackRock|Harvard|MIT|Stanford|McKinsey|Fortune|The Economist|Associated Press|NPR|CNN)\b",t,0)*k
    f['M_proof_words']=cnt(EV['q3_real'],t)*k; f['M_credentials']=cnt(EV['q7_trust'],t)*k
    f['M_testimonials']=cnt(r'"[^"]{30,300}"\s*[-–—]\s*[A-Z][a-z]+',t,0)*k; f['M_guarantee_words']=cnt(r"\bguarant\w+",t)*k; f['M_guarantee_strong']=cnt(r"\b(?:every penny|no questions asked|100%|full refund|iron-?clad|unconditional|double your money)\b",C)
    f['M_guar_days']=max([int(x) for x in re.findall(r'\b(\d{2,3})[- ]day',C)]+[0]) if True else 0; f['M_guar_days']=min(f['M_guar_days'],365)
    f['M_premiums']=cnt(r"\b(?:bonus|free (?:report|gift|copy|guide)|special report|FREE)\b",t,0)*k; f['M_bullet_fascinations']=cnt(r'(?m)^\s*(?:[-*•✓●]\s*)?(?:How to|Why|What|The (?:one|secret|single|\d+)|When to|Where to|\d+ (?:ways|reasons|stocks|steps))\b',t,0)*k
    f['M_dimensionalize']=cnt(r"\b(?:that means|which means|imagine|picture this|in other words|think about what|put another way|to put that in perspective)\b",t)*k
    f['M_usp']=cnt(r"\b(?:the only|the first|no one else|nobody else|one of a kind|unlike any)\b",t)*k
    # --- Carlton: a hook, power words, tell them exactly what to do
    f['C_power_words']=cnt(r"\b(?:amazing|secret\w*|discover\w*|proven|shocking|instantly|breakthrough|weird|bizarre|strange|stunning|urgent|exposed|revealed|banned|forbidden|little-known|hidden|insider)\b",t)*k
    f['C_lead_power']=cnt(r"\b(?:amazing|secret\w*|discover\w*|proven|shocking|breakthrough|weird|bizarre|strange|stunning|urgent|exposed|revealed|banned|forbidden|little-known|hidden|insider)\b",L)
    f['C_close_commands']=cnt(r"(?:^|[.!?]\s+)(?:Click|Call|Join|Order|Act|Go|Take|Claim|Get|Grab|Start|Simply|Just)\b",C,0); f['C_what_to_do']=cnt(r"\b(?:here's what (?:to do|I want you to do|you (?:need|should) do)|all you (?:have to|need to) do|your next step)\b",C)
    f['C_who_i_am_early']=1.0 if re.search(r"\b(?:my name is|I'm [A-Z][a-z]+ [A-Z][a-z]+|I am [A-Z][a-z]+ [A-Z][a-z]+)\b",L,0) else 0.0
    # --- Cialdini: seven principles, plus the opener (Pre-Suasion) and reason-why
    f['Ci_reciprocity']=cnt(r"\b(?:free|gift|complimentary|on me|my treat|at no (?:cost|charge)|yours to keep|I'(?:d|ll) like to (?:give|send))\b",t)*k
    f['Ci_commitment']=cnt(r"\b(?:if you (?:agree|believe|care|want)|you (?:already|probably) (?:know|agree)|like I said|as you (?:know|saw)|remember when|you owe it to yourself)\b",t)*k
    f['Ci_social_proof']=cnt(r"\b\d[\d,]*\+?\s+(?:readers|subscribers|members|people|investors|Americans|folks|traders)\b|\b(?:thousands|millions|hundreds) of (?:readers|subscribers|members|people|investors|Americans|folks)\b|\bjoin(?:ed|ing)?\b",t)*k
    f['Ci_authority']=cnt(r"\b(?:Dr\.|Ph\.?D|professor|former|CIA|Pentagon|White House|Federal Reserve|Nobel|Goldman|hedge fund|billionaire|expert|economist|analyst|advis[eo]r)\b",t)*k
    f['Ci_liking']=cnt(r"\b(?:like you|folks like|people like (?:us|you)|regular (?:Americans|folks|people)|everyday|hardworking|ordinary (?:Americans|folks|people)|my (?:wife|dad|father|mother|family|kids))\b",t)*k
    f['Ci_scarcity']=cnt(r"\b(?:limited|only \d+|spots?|closes?|closing|deadline|last chance|never again|expires?|midnight|while (?:it|they) last|won't last|running out)\b",t)*k; f['Ci_close_scarcity']=cnt(r"\b(?:limited|only \d+|spots?|closes?|closing|deadline|last chance|never again|expires?|midnight|won't last|running out)\b",C)
    f['Ci_unity']=cnt(r"\b(?:we|us|our|fellow|patriots?|Americans|together|folks)\b",t)*k
    f['Ci_because']=cnt(r"\bbecause\b",t)*k
    f['P_open_you']=cnt(r"\byou(?:r|'ll|'re)?\b",O); f['P_open_question']=O.count('?'); f['P_open_mystery']=cnt(r"\b(?:why|how|what if|secret|hidden|strange|mystery|nobody|no one)\b",O); f['P_open_number']=cnt(r'\d',O); f['P_open_threat']=cnt(r"\b(?:crash|crisis|warning|danger|threat|collapse|lose|urgent)\w*",O)
    # --- Evaldo Albuquerque: new opportunity, ten questions answered, in order
    pos=[]
    for q,p in EV.items(): f['E_'+q]=cnt(p,t)*k; pos.append(firstpos(p,t))
    f['E_questions_answered']=float(np.sum(~np.isnan(pos))); ok=~np.isnan(pos)
    f['E_in_order']=stats.spearmanr(np.arange(10)[ok],np.array(pos)[ok])[0] if ok.sum()>=4 else 0.0
    f['E_new_opportunity']=cnt(r"\b(?:new|first[- ]ever|never before|brand[- ]new|breakthrough|discovery|just (?:announced|released|signed|approved)|for the first time)\b",L)
    f['E_one_thing']=cnt(r"\b(?:one (?:thing|company|stock|move|trade|ticker|investment)|single (?:company|stock|move|trade))\b",t)*k
    f['E_us_vs_them_lead']=cnt(EV['q5_blame'],L)
    f['is_backend']=1.0 if d['bucket']=='be' else 0.0; f['log_words']=math.log10(w)
    return f
F=pd.DataFrame([lessons(d) for d in D]).replace([np.inf,-np.inf],np.nan).fillna(0); F=F.loc[:,F.nunique()>2]; FN=list(F.columns); X=F.values
print('lesson features built:',len(FN),'by book',collections.Counter(c.split('_')[0] for c in FN))
def sp(a,b): return stats.spearmanr(a,b)[0] if len(set(np.round(a,6)))>1 else float('nan')
def boot(a,b,Bn=2000):
    rng=np.random.default_rng(3);v=[]
    for _ in range(Bn):
        i=rng.integers(0,len(a),len(a)); s=sp(a[i],b[i])
        if not np.isnan(s): v.append(s)
    return np.percentile(v,[2.5,97.5])
def svdfeat(texts,tr,nc=20):
    tf=TfidfVectorizer(max_features=30000,ngram_range=(1,2),stop_words='english',sublinear_tf=True,min_df=3).fit([texts[i] for i in tr]); A=tf.transform(texts)
    sv=TruncatedSVD(min(nc,len(tr)-2),random_state=0).fit(A[tr]); return sv.transform(A)
def ridge(Z,tr,te,al=np.logspace(0,4,9)): return make_pipeline(StandardScaler(),RidgeCV(alphas=al)).fit(Z[tr],y[tr]).predict(Z[te])
def rf(Z,tr,te): return RandomForestRegressor(n_estimators=500,min_samples_leaf=4,max_features=0.33,random_state=0,n_jobs=-1).fit(Z[tr],y[tr]).predict(Z[te])
def grp_mean(tr,te,key,k=3):
    gm=y[tr].mean();Sx=collections.defaultdict(float);N=collections.Counter()
    for i in tr: Sx[D[i][key]]+=y[i];N[D[i][key]]+=1
    return np.array([(Sx[D[i][key]]+k*gm)/(N[D[i][key]]+k) for i in te])

import pickle
bm=pickle.load(open((DATA+'/inputs/blind_map.pkl'),'rb')); n2i={n:i for n,i,k in bm}; chk={n:k for n,i,k in bm}
rows={}
for line in open((DATA+'/ratings.txt')):
    if line.startswith('#') or not line.strip(): continue
    p=line.split(); n=int(p[0]); rows[n2i[n]]=[float(x) for x in p[1:10]]+[p[10],p[11],float(p[12])]
assert len(rows)==len(D), (len(rows),len(D))
assert all(D[i]['key']==chk[n] for n,i,k in bm)
cols=['new','one','hook','spec','event','emo','cred','big','topic']
Rd=pd.DataFrame([rows[i] for i in range(len(D))],columns=cols+['type','fmt','gut'])
for t in 'OPRSCT': Rd['type_'+t]=(Rd['type']==t).astype(float)
for t in 'LVEX': Rd['fmt_'+t]=(Rd['fmt']==t).astype(float)
Rd['sum9']=Rd[cols].sum(axis=1); Rd['is_backend']=[1.0 if d['bucket']=='be' else 0.0 for d in D]
RN=[c for c in Rd.columns if c not in('type','fmt')]; XR=Rd[RN].values; G=Rd['gut'].values
print('reading features',len(RN),'| type mix',Rd['type'].value_counts().to_dict(),'| format mix',Rd['fmt'].value_counts().to_dict())

import json,glob
fm=pickle.load(open((DATA+'/inputs/full_map.pkl'),'rb')); f2i={n:i for n,i,k in fm}
recs={}
for fp in sorted(glob.glob((DATA+'/full_blind_reading_raw.jsonl'))):
    for line in open(fp):
        line=line.strip()
        if not line: continue
        try: r=json.loads(line)
        except Exception as e: print('bad line',fp,e); continue
        recs[f2i[int(r['n'])]]=r
print('full readings',len(recs),'of',len(D)); miss=[i for i in range(len(D)) if i not in recs]
if miss: print('missing idx',miss)
F=pd.DataFrame([recs.get(i,{}) for i in range(len(D))])
cat=['kind','format','lead_type','emotion']; txt=['strongest','weakest']
num=[c for c in F.columns if c not in cat+txt+['n']]
for c in num: F[c]=pd.to_numeric(F[c],errors='coerce')
F[num]=F[num].fillna(F[num].median())
print('kind',F.kind.value_counts().to_dict(),'| format',F.format.value_counts().to_dict(),'| lead',F.lead_type.value_counts().to_dict(),'| recognised',int(F.recognised.sum()),'| alt leads>1',int((F.n_alt_leads>1).sum()))
print('overall dist',F.overall.value_counts().sort_index().to_dict())
Q=[c for c in num if c not in('recognised','n_alt_leads','overall','overall_lead')]
Fd=F[Q+['overall','overall_lead','n_alt_leads']].copy()
for c in cat:
    for v in F[c].dropna().unique():
        if (F[c]==v).sum()>=6: Fd[f'{c}_{v}']=(F[c]==v).astype(float)
Fd['is_backend']=[1.0 if d['bucket']=='be' else 0.0 for d in D]
FN=list(Fd.columns); XF=Fd.values; OV=F['overall'].values.astype(float); OL=F['overall_lead'].values.astype(float)
print('agreement: agents overall_lead vs my blind lead rating rho',round(sp(OL,G),2),'| agents overall vs mine',round(sp(OV,G),2))
CUTS=['2025-01-01','2025-07-01','2025-10-01','2026-01-01','2026-04-01']; res=collections.defaultdict(dict); keep={}
rk=lambda v: stats.rankdata(v)
def rfz(Z,tr,te,s=0): return RandomForestRegressor(n_estimators=500,min_samples_leaf=4,max_features=0.33,random_state=s,n_jobs=-1).fit(Z[tr],y[tr]).predict(Z[te])
for CUT in CUTS:
    tr=idx[dates<CUT]; te=idx[dates>=CUT]; o={}
    pf=ridge(svdfeat(full,tr,20),tr,te); pl_=rfz(X,tr,te); pm=rfz(XR,tr,te); pa=rfz(XF,tr,te)
    o['FULL reading: overall score alone (no training)']=OV[te]
    o['FULL reading: lead score alone (no training)']=OL[te]
    o['FULL reading: overall + my lead rating (no training)']=rk(OV[te])+rk(G[te])
    o['FULL reading features (formula)']=ridge(XF,tr,te); o['FULL reading features (trees)']=pa
    o['full reading + counted lessons (one model, trees)']=rfz(np.c_[XF,X],tr,te)
    o['full reading + lead reading + lessons (one model)']=rfz(np.c_[XF,XR,X],tr,te)
    o['AVG: full reading + counted lessons']=rk(pa)+rk(pl_)
    o['AVG: full reading + lead reading + lessons']=rk(pa)+rk(pm)+rk(pl_)
    o['AVG: full + lead reading + lessons + word patterns']=rk(pa)+rk(pm)+rk(pl_)+rk(pf)
    o['previous best: lead reading + lessons (AVG)']=rk(pm)+rk(pl_)
    pb=grp_mean(tr,te,'prod'); o['[baseline] product average']=pb
    o['AVG of copy models + product average']=rk(pa)+rk(pm)+rk(pl_)+rk(pf)+rk(pb)
    for m,p in o.items(): res[m][CUT]=sp(np.array(p,float),y[te])
    keep[CUT]=(tr,te,o)
print(f"\n{'model':54}"+''.join(f'{c[2:7]:>8}' for c in CUTS)+'    mean')
for m in res: print(f'{m:54}'+''.join(f'{res[m][c]:+8.2f}' for c in CUTS)+f'   {np.mean(list(res[m].values())):+.2f}')
full_ok=(F.kind=='full').values
print('\nno training, all promos: overall',round(sp(OV,y),2),'| lead',round(sp(OL,y),2),'| kind=full only (n=%d):'%full_ok.sum(),round(sp(OV[full_ok],y[full_ok]),2))
for b in ('fe','be'):
    mk=np.array([d['bucket']==b for d in D]); lo,hi=boot(OV[mk],y[mk]); print(f'  {b}: overall rho {sp(OV[mk],y[mk]):+.2f} [{lo:+.2f},{hi:+.2f}] n={mk.sum()}')
tr,te,o=keep['2025-10-01']
for m in ['AVG: full + lead reading + lessons + word patterns','FULL reading features (trees)','AVG: full reading + lead reading + lessons']:
    p=np.array(o[m],float); lo,hi=boot(p,y[te]); o3=np.argsort(p); n3=len(te)//3
    print(f'{m} @Oct-2025: rho {sp(p,y[te]):+.2f} [{lo:+.2f},{hi:+.2f}] n={len(te)} thirds',[round(float(y[te][o3[a:b]].mean()),2) for a,b in [(0,n3),(n3,2*n3),(2*n3,len(te))]])
# shuffle test at Oct cut for full reading trees
rng=np.random.RandomState(1); real=sp(np.array(o['FULL reading features (trees)'],float),y[te]); cnt=0
for _ in range(100):
    yp=y.copy(); yp[tr]=rng.permutation(y[tr]); p=RandomForestRegressor(n_estimators=150,min_samples_leaf=4,max_features=0.33,random_state=0,n_jobs=-1).fit(XF[tr],yp[tr]).predict(XF[te]); cnt+=sp(p,y[te])>=real
print('shuffle test: scrambles that match',cnt,'of 100')
from sklearn.model_selection import GroupKFold
g=pd.Series([d['prod'] for d in D]); big=(g.map(g.value_counts())>=3).values; ys=pd.Series(y); yd=(ys-ys.groupby(g).transform('mean')).values[big]; grp=g.values[big]
def dm(v): v=pd.Series(np.asarray(v,float)); return (v-v.groupby(g.values).transform('mean')).values[big]
for nm,v in [('full overall',OV),('full lead score',OL),('my lead rating',G),('full overall + my lead rating',stats.rankdata(OV)+stats.rankdata(G))]:
    d_=dm(v); lo,hi=boot(d_,yd); print(f'WITHIN PRODUCT no training, {nm}: rho {sp(d_,yd):+.2f} [{lo:+.2f},{hi:+.2f}] n={len(yd)}')
Fdd=(Fd-Fd.groupby(g.values).transform('mean')).values[big]
for nm,Z in [('full reading features',Fdd)]:
    oof=np.zeros(len(yd))
    for a,b in GroupKFold(6).split(Z,yd,grp): oof[b]=RandomForestRegressor(n_estimators=500,min_samples_leaf=4,max_features=0.33,random_state=0,n_jobs=-1).fit(Z[a],yd[a]).predict(Z[b])
    lo,hi=boot(oof,yd); print(f'WITHIN PRODUCT trained on other products, {nm}: rho {sp(oof,yd):+.2f} [{lo:+.2f},{hi:+.2f}] n={len(yd)}')
uni=pd.DataFrame({'all':[sp(Fd[c].values,y) for c in FN],'within':[sp(Fdd[:,i],yd) if np.std(Fdd[:,i])>0 else np.nan for i,c in enumerate(FN)],'p_within':[stats.spearmanr(Fdd[:,i],yd)[1] if np.std(Fdd[:,i])>0 else np.nan for i,c in enumerate(FN)]},index=FN)
print(uni.sort_values('within').round(3).to_string()); print('traits',len(FN),'| p<.05 within:',int((uni.p_within<.05).sum()))
pd.concat([pd.DataFrame([{k:v for k,v in d.items() if k!='text'} for d in D]),F],axis=1).to_csv((DATA+'/full_blind_reading_158.csv'),index=False)
