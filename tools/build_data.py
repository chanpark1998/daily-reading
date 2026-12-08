"""Build data/ for the Daily Reading PWA from source downloads and Claude-written notes.
Usage: python3 -I build.py <bsb_usfm_dir> <tyndale_dir> <notes_dir> <walk_dir> <explain_dir> <out_data_dir>"""
import re,json,os,sys,glob,xml.etree.ElementTree as ET
bsb_dir,tyn_dir,notes_dir,walk_dir,explain_dir,out=sys.argv[1:7]
def dump(obj,*p):
    path=os.path.join(out,*p);os.makedirs(os.path.dirname(path),exist_ok=True)
    json.dump(obj,open(path,'w'),ensure_ascii=False,separators=(',',':'))

# ---- books ----
names={b.get('code'):b.get('short') for b in ET.parse(os.path.join(bsb_dir,'BookNames.xml')).getroot()}
files=sorted(glob.glob(os.path.join(bsb_dir,'*BSB.usfm')))
codes=[re.match(r'\d\d(\w{3})BSB',os.path.basename(f)).group(1) for f in files]
TYN="Gen Exod Lev Num Deut Josh Judg Ruth ISam IISam IKgs IIKgs IChr IIChr Ezra Neh Esth Job Ps Pr Eccl Song Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jon Mic Nah Hab Zeph Hagg Zech Mal Matt Mark Luke John Acts Rom ICor IICor Gal Eph Phil Col IThes IIThes ITim IITim Titus Phlm Heb Jas IPet IIPet IJn IIJn IIIJn Jude Rev".split()
assert len(codes)==66==len(TYN)
T2U=dict(zip(TYN,codes))

# ---- BSB text ----
def parse_usfm(s):
    s=re.sub(r'\\f .*?\\f\*','',s,flags=re.S); s=re.sub(r'\\\+?xt\*?','',s)
    s=re.sub(r'\\\+?(add|nd|wj|bk|qs|sc|it|bd|em)\*?','',s)
    chs={};ch=None;cur=None
    def blk(k):
        b={'k':k,'s':[]};chs[ch].append(b);return b
    for m in re.finditer(r'\\(\w+)\s?([^\\]*)',s):
        mk=m.group(1);t=re.sub(r'\s+',' ',m.group(2))
        if mk=='c': ch=int(t.strip());chs[ch]=[];cur=None;continue
        if ch is None: continue
        if mk in('s1','s2','ms','ms1','ms2','d'):
            if t.strip(): chs[ch].append({'k':'h','t':t.strip()})
            cur=None;continue
        if mk=='b': cur=None;continue
        if mk in('p','pmo','pc','m','mi','pi','nb','pm','pmc','pmr','pr'):
            cur=blk('p')
            if t.strip(): cur['s'].append([0,t.strip()+' '])
            continue
        if re.fullmatch(r'q\d?|qr|qc|qm\d?|li\d?|pi\d',mk):
            if cur is None or cur['k']!='q': cur=blk('q')
            elif cur['s']: cur['s'][-1][1]=cur['s'][-1][1].rstrip()+'\n'
            ind='\u2003' if mk.endswith('2') or mk.endswith('3') else ''
            cur['pend']=ind
            if t.strip(): cur['s'].append([0,ind+t.strip()+' ']);cur['pend']=''
            continue
        if mk=='v':
            mm=re.match(r'(\d+)\S*\s*(.*)',t)
            if cur is None: cur=blk('p')
            pre=cur.get('pend','') if cur['k']=='q' else ''
            if cur['k']=='q': cur['pend']=''
            cur['s'].append([int(mm.group(1)),pre+mm.group(2).strip()+' '])
    res={}
    for c,bl in chs.items():
        o=[]
        for b in bl:
            if b['k']=='h': o.append(b);continue
            b.pop('pend',None)
            if b['s']: o.append(b)
        # drop a trailing heading
        while o and o[-1]['k']=='h': o.pop()
        res[str(c)]=o
    return res
books=[]
for i,(f,code) in enumerate(zip(files,codes)):
    chs=parse_usfm(open(f,encoding='utf8').read())
    dump(chs,'bible','bsb',code+'.json')
    books.append({'id':code,'name':names[code],'chapters':len(chs),'nt':i>=39})
dump(books,'books.json')

# ---- Tyndale notes + intros ----
def segs(el):
    o=[]
    def walk(e,em):
        cls=e.get('class','')
        e_em=em or cls.startswith('sn-excerpt')
        if cls in('sn-ref','sn-ref-sc'): return
        if e.text: o.append([1 if e_em else 0,e.text])
        for c in e:
            walk(c,e_em)
            if c.tail: o.append([1 if e_em else 0,c.tail])
    walk(el,False);m=[]
    for em,t in o:
        t=re.sub(r'\s+',' ',t)
        if m and m[-1][0]==em: m[-1][1]+=t
        else: m.append([em,t])
    if m: m[0][1]=m[0][1].lstrip()
    if m: m[-1][1]=m[-1][1].rstrip()
    return [x for x in m if x[1]]
notes={}
for it in ET.parse(os.path.join(tyn_dir,'StudyNotes.xml')).getroot():
    name=it.get('name');bk=name.split('.')[0]
    if bk not in T2U: continue
    parts=name.split('-')[0].split('.')
    ch=parts[1];mv=re.match(r'\d+',parts[2]) if len(parts)>2 else None;v=int(mv.group()) if mv else 0
    refel=it.find('.//span[@class="sn-ref"]')
    ref=''.join(refel.itertext()).strip() if refel is not None else ''
    notes.setdefault(T2U[bk],{}).setdefault(ch,[]).append([v,ref,segs(it.find('.//p'))])
for code,v in notes.items():
    for c in v: v[c].sort(key=lambda x:x[0])
    dump(v,'tyndale','notes',code+'.json')
for it in ET.parse(os.path.join(tyn_dir,'BookIntros.xml')).getroot():
    k=it.get('name')[:-5]
    if k not in T2U: continue
    bl=[]
    for p in it.find('body'):
        c=p.get('class','');t=re.sub(r'\s+',' ',''.join(p.itertext())).strip()
        if not t: continue
        bl.append(['h' if c.startswith('intro-h1') else 's' if c.startswith('intro-h2') else 'l' if c.startswith('intro-list') else 'p',t])
    dump(bl,'tyndale','intros',T2U[k]+'.json')

# ---- Claude-written guide (per book) ----
SLUG={"mark":"MRK","acts":"ACT","hebrews":"HEB","galatians":"GAL","james":"JAS","matthew":"MAT","romans":"ROM","ephesians":"EPH","philippians":"PHP","colossians":"COL","philemon":"PHM","luke":"LUK","1corinthians":"1CO","2corinthians":"2CO","1timothy":"1TI","2timothy":"2TI","titus":"TIT","1john":"1JN","2john":"2JN","3john":"3JN","1peter":"1PE","john":"JHN","1thessalonians":"1TH","2thessalonians":"2TH","2peter":"2PE","jude":"JUD","revelation":"REV"}
guide={}
def g(slug): return guide.setdefault(SLUG[slug],{'chapters':{}})
for f in sorted(glob.glob(os.path.join(notes_dir,'*.txt'))):
    cur=None
    for line in open(f,encoding='utf8'):
        line=line.rstrip('\n')
        if not line.strip(): continue
        if line.startswith('@'): cur=g(line[1:].strip());continue
        k,v=line.split(':',1);v=v.strip()
        if k in('idea','who'): cur[k]=v
        elif k=='shape': pass
        elif k=='watch': cur['watch']=[x.strip() for x in v.split(' ; ')]
        else:
            a,b=v.split(' || ');cur['chapters'].setdefault(k,{}).update(context=a.strip(),notice=b.strip())
for f in sorted(glob.glob(os.path.join(walk_dir,'*.txt'))):
    cur=None
    for line in open(f,encoding='utf8'):
        line=line.strip()
        if not line: continue
        if line.startswith('@'): cur=g(line[1:]);cur['walk']=[];continue
        h,t=line.split(' | ',1);cur['walk'].append([h.strip(),t.strip()])
for f in sorted(glob.glob(os.path.join(explain_dir,'*.txt'))):
    cur=None
    for line in open(f,encoding='utf8'):
        line=line.strip()
        if not line: continue
        if line.startswith('@'): cur=g(line[1:]);continue
        n,t,body=[x.strip() for x in line.split(' | ',2)]
        cur['chapters'].setdefault(n,{})['explain']={'title':t,'body':[p.strip() for p in body.split(' || ')]}
bymeta={b['id']:b for b in books}
for code,v in guide.items():
    assert sorted(map(int,v['chapters']))==list(range(1,bymeta[code]['chapters']+1)),code
    dump(v,'guide',code+'.json')
print('books',len(books),'notes',len(notes),'guide',len(guide))

# ---- cross-references (OpenBible.info, CC BY) ----
# Optional 7th argument: path to OpenBible's cross_references.txt
if len(sys.argv) > 7:
    OB="Gen Exod Lev Num Deut Josh Judg Ruth 1Sam 2Sam 1Kgs 2Kgs 1Chr 2Chr Ezra Neh Esth Job Ps Prov Eccl Song Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jonah Mic Nah Hab Zeph Hag Zech Mal Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Thess 2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev".split()
    O2U=dict(zip(OB,codes))
    def conv(r):
        b,c,v=r.split('-')[0].split('.')
        return f'{O2U[b]} {c}:{v}'
    xr={}
    for line in open(sys.argv[7],encoding='utf8'):
        if line.startswith('From'): continue
        a,b,votes=line.rstrip('\n').split('\t')[:3]
        votes=int(votes)
        if votes<5: continue   # keep the stronger links only
        src=conv(a);bk,cv=src.split(' ')
        xr.setdefault(bk,{}).setdefault(cv,[]).append((votes,conv(b)))
    for bk,m in xr.items():
        out_m={cv:[r for _,r in sorted(lst,reverse=True)[:12]] for cv,lst in m.items()}
        dump(out_m,'xref',bk+'.json')
    print('xref books',len(xr))
