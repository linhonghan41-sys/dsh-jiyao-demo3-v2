import sys,json,hashlib
from pathlib import Path
from guard import scan, evidence_alerts, cjk_latin_space_count
from render import render,check

LABELS=['核心业务和产品','竞争格局','主要客户','财务情况','融资和估值']
def number(n):
    d='零一二三四五六七八九'
    return d[n] if n<10 else (('' if n<20 else d[n//10])+'十'+(d[n%10] if n%10 else '') if n<100 else str(n))
def fields(obj,names):
    check(type(obj)==dict and set(obj)==set(names.split()),'字段应为 '+names)
def string(s):
    check(type(s)==str and s.strip() and not any(ord(c)<32 for c in s),'需要非空单行文本')
    return s
def many(a):
    check(type(a)==list and a,'需要非空数组')
    return a
def digest(obj):
    return hashlib.sha256(json.dumps(obj,sort_keys=True,ensure_ascii=False).encode()).hexdigest()

def review_groups(m,audit):
    groups={label:[label] for label in m['summary']}
    for s in m['sections']:
        for q in s['qa']:
            groups[q['id']]=[k for k in audit if k.startswith(q['id']+'/')]
    return groups

def style_notes(m,audit):
    notes=[]
    semis=sum(x['text'].count('；') for x in audit.values())
    if semis: notes.append('正文有%d处分号，优先改成句号或逗号'%semis)
    main_texts=[m['title'],m['interviewee'],m['topic']]
    main_texts += [v['text'] for v in m.get('summary',{}).values()]
    for sec in m['sections']:
        main_texts.append(sec['title'])
        for q in sec['qa']:
            main_texts.append(q['question'])
            for ans in q['answers']:
                main_texts += [p['text'] for p in ans['paragraphs']]
    spacing=sum(cjk_latin_space_count(x) for x in main_texts)
    if spacing: notes.append('中英文/数字之间有%d处空格，排版应改成不留空格'%spacing)
    qs=[q for s in m['sections'] for q in s['qa']]
    if len(qs)>=15: notes.append('共%d组问答，考虑合并同类小问'%len(qs))
    for s in m['sections']:
        if len(s['title'])>12 or s['title'].count('、')>=2:
            notes.append('部分名「'+s['title']+'」偏长或并列偏多，考虑只留1–3个关键词')
    return notes

def read(path):
    return json.loads(path.read_text(encoding='utf8'))
def write(path,data):
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf8')

def prepare(m,people,facts):
    fields(m,'title interviewee topic mode summary sections')
    check(m['mode'] in ('single','split','merge'),'mode')
    for key,p in people.items():
        check(string(key).isalnum(),'角色编号仅使用文字或数字'); fields(p,'role side')
        string(p['role']); string(p['side'])
    for key,f in facts.items():
        string(key); fields(f,'speaker location quote')
        check(f['speaker'] in people,'未知发言人')
        string(f['location']); string(f['quote'])
    rows=[]; audit={}; used=set(); speakers=[]; ids=set()
    def review(key,kind,text,refs,roles=()):
        source=' '.join(facts[i]['quote'] for i in refs)
        e,w=scan(string(text),kind,roles,source)
        if kind in ('summary','A','Q'):
            w.extend(evidence_alerts(text,[facts[i]['quote'] for i in refs]))
        audit[key]=dict(text=text,refs=refs,errors=e,warnings=w)
    for i,(key,label) in enumerate([('title',''),('interviewee','访谈对象：'),('topic','访谈主题：')]):
        review(key,'meta',m[key],[])
        rows.append((i,[label+m[key]]))
    summary=m['summary']
    check(type(summary)==dict and set(summary)<=set(LABELS),'摘要字段')
    offset=9 if summary else 3
    if summary:
        rows.append((3,['项目摘要']))
        for i,label in enumerate(LABELS):
            if label in summary:
                item=summary[label]; fields(item,'text refs')
                review(label,'summary',item['text'],many(item['refs']))
                rows.append((4+i,[label+'：',item['text']]))
    for j,section in enumerate(many(m['sections']),1):
        fields(section,'title qa')
        review('section'+str(j),'meta',section['title'],[])
        rows.append((offset,['第'+number(j)+'部分 '+section['title']]))
        for q in many(section['qa']):
            fields(q,'id question refs answers')
            k=string(q['id'])
            check(k.isalnum() and k not in ids,'题号重复或含特殊符号'); ids.add(k)
            check(type(q['refs'])==list,'问题 refs')
            review(k+'/Q','Q',q['question'],q['refs'],[people[facts[i]['speaker']]['role'] for i in q['refs']])
            used.update(q['refs'])
            rows.append((offset+1,['Q：'+q['question']]))
            for ai,a in enumerate(many(q['answers']),1):
                fields(a,'paragraphs')
                sides=set()
                for pi,p in enumerate(many(a['paragraphs']),1):
                    fields(p,'text refs')
                    refs=many(p['refs']); used.update(refs)
                    who=list(dict.fromkeys(facts[i]['speaker'] for i in refs))
                    check(len({people[x]['side'] for x in who})==1,'不可跨方合并')
                    check(len(who)==1 or m['mode']=='merge','多人段落须拆开')
                    sides.update(people[x]['side'] for x in who)
                    check(len(sides)==1 or m['mode']!='merge','同一答案块不能混入不同方')
                    speakers.append(who)
                    roles=[people[x]['role'] for x in who]
                    review(f'{k}/A{ai}.{pi}','A',p['text'],refs,roles)
                    rows.append((offset+2,['A：',p['text']]) if pi==1 else (offset+3,[p['text']]))
    check(set(facts)==used,'正文未引用事实 '+str(set(facts)-used))
    all_ids=set(sum(speakers,[]))
    check(m['mode']!='single' or len(all_ids)==1,'单人模式存在多人')
    if m['mode']=='split':
        seq=[x[0] for x in speakers]
        changes=sum(a!=b for a,b in zip(seq,seq[1:]))
        last=None; pos=0; result=[]
        for idx,parts in rows:
            if idx in (offset+2,offset+3):
                who=seq[pos]; pos+=1
                role=people[who]['role']
                if sum(people[x]['role']==role for x in all_ids)>1:
                    role+=' '+who
                if changes==1 and last and who!=last:
                    result.append((offset+3,['以下回答由'+role+'接续。']))
                    idx,parts=offset+2,['A：',parts[-1]]
                elif changes>1 and (idx==offset+2 or who!=last):
                    idx,parts=offset+2,['A（'+role+'）：',parts[-1]]
                last=who
            result.append((idx,parts))
        rows=result
    for x in sorted(all_ids):
        review('role/'+x,'meta',people[x]['role']+' '+x,[])
    return rows,audit

def main(folder,output=None):
    m,people,facts=[read(folder/(name+'.json')) for name in ['minutes','speakers','facts']]
    rows,audit=prepare(m,people,facts)
    fingerprint=digest([m,people,facts,audit])
    groups=review_groups(m,audit)
    write(folder/'audit.json',dict(version=fingerprint,review_groups=groups,items=audit))
    bad=[k for k,v in audit.items() if v['errors']]
    if bad: print('硬错误项：'+'、'.join(bad[:30]))
    check(not bad,'存在硬错误，查看 audit.json')
    if not output:
        nwarn=sum(bool(x['warnings']) for x in audit.values())
        print('初检完成：%d项检查，0个errors，%d项warnings；review_groups %d个（摘要栏目/题号）'%(len(audit),nwarn,len(groups)))
        notes=style_notes(m,audit)
        if notes: print('文风提示：'+'；'.join(notes))
        print('按 references/review.md 复核后用 review_groups 的键写 review.json')
        return
    r=read(folder/'review.json')
    fields(r,'version decisions coverage consistency')
    check(r['version']==fingerprint,'内容已变，重新复核')
    if set(r['decisions'])==set(groups):
        scope=groups
    elif set(r['decisions'])==set(audit):
        scope={k:[k] for k in audit}
    else:
        check(False,'复核项目不符：应为 review_groups 的摘要栏目和题号')
    for k in scope:
        decision=r['decisions'][k]
        fields(decision,'pass reason')
        check(decision['pass'] is True and len(string(decision['reason']))>=6,'需复核 '+k)
    for k in ('coverage','consistency'):
        check(r[k] is True,'复核未通过 '+k)
    template=folder/'template.docx'
    data=render(rows,bool(m['summary']),template if template.exists() else None)
    check(output.suffix.lower()=='.docx','输出扩展名')
    with output.open('xb') as f:
        f.write(data)
    print('通过结构和格式校验，仍须逐页预览',output)
if __name__=='__main__':
    try:
        check(len(sys.argv) in (2,3),'build_minutes.py 工作目录 [新文件.docx]')
        main(*map(Path,sys.argv[1:]))
    except (ValueError,KeyError,TypeError,OSError) as exc:
        sys.exit('未生成正式稿：'+str(exc))
