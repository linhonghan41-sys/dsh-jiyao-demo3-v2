"""Advisory clause comparisons. Preserve both sources and never adjudicate conflicts."""
import re
import unicodedata
from bisect import bisect_left
from collections import defaultdict, Counter
from difflib import SequenceMatcher

# Longest idioms consume their internal negation before generic polarity matching.
GROUPS = {
    '忽略': '并非没有|不是没有|不仅|不只|不同|不断|不变|不错|未来|未知数|没问题|差不多|未必不',
    '下限': '不低于|不少于|至少|最少|最低|大于等于|以上',
    '上限': '不高于|不超过|至多|最多|最高|小于等于|以下',
    '严格上限':'低于|小于|不足|不到',
    '严格下限':'超过|高于|大于',
    '未税':'不含税|未税|除税',
    '含税':'含税',
    '投前':'投前|融资前估值',
    '投后':'投后|融资后估值',
    '可能':'不排除|有望|可能|或许|也许|未必',
    '预期':'预计|预期|计划|打算|拟于|有意向|准备在',
    '已发生':'已经|已于|现已|完成了|已',
    '确认':'确定|肯定|一定会|必然',
    '条件':'如果|假如|若|取决于|前提是|只有|除非|视情况|方可|才会',
    '否定':'并没有|并未|尚无|尚未|还未|还没|没有|无法|不能|并非|尚不|从未|没|未|不|无意|拒绝|否认',
}
RX = re.compile('|'.join('(?P<'+k+'>'+v+')' for k,v in GROUPS.items()))
NUM = re.compile(r'\d+(?:\.\d+)?(?:%|万美元|亿美元|亿元|万元|万台|万颗|万套|亿|万|元|年|月|日|倍|台|颗|套|家|片|个|成|美元)?')
def tags(s):
    return [m.lastgroup for m in RX.finditer(s) if m.lastgroup!='忽略']

def clauses(segs):
    rows=[]
    for i,seg in enumerate(segs,1):
        raw=re.sub(r'(?<=\d),(?=\d{3}(?:\D|$))','',seg['text'])
        for part in re.split(r'[，,。！？；;!?\n]+',raw):
            s=re.sub(r'\s+','',unicodedata.normalize('NFKC',part).casefold())
            if not s:
                continue
            nums=NUM.findall(s)
            # Preserve period and customer labels while masking changing values.
            key=NUM.sub(lambda m:m[0] if m[0].endswith(('年','月','日')) else '#',s)
            key=RX.sub(lambda m:m[0] if m.lastgroup in ('投前','投后') else '',key)
            rows.append(dict(segment=i,start=seg.get('start'),text=part,key=key,
                             values=nums,states=tags(s)))
    return rows

def compare(local,ref):
    a,b=clauses(local),clauses(ref)
    index=defaultdict(list)
    for j,row in enumerate(b):
        index[row['key']].append(j)
    used=set(); issues=[]; missing=[]
    for i,x in enumerate(a):
        projected=round(i*len(b)/max(1,len(a)))
        hits=index[x['key']]
        k=bisect_left(hits,projected)
        near=set(range(max(0,projected-5),min(len(b),projected+6)))
        exact=set(hits[max(0,k-5):k+6])-used
        def rank(j):
            y=b[j]
            similarity=1 if x['key']==y['key'] else SequenceMatcher(None,x['key'],y['key'],autojunk=False).ratio()
            distance=abs(j-projected)
            if x['start'] is not None and y['start'] is not None:
                distance+=min(10,abs(x['start']-y['start'])/3)
            return similarity-0.012*min(distance,15),-distance,-j
        choices=exact or near-used
        if not choices:
            missing.append(x); continue
        j=max(choices,key=rank)
        if rank(j)[0]<.27:
            missing.append(x); continue
        used.add(j); y=b[j]
        flags=[]
        if x['values']!=y['values']:
            flags.append('局部数字/单位')
        if x['states']!=y['states']:
            flags.append('否定/限定/状态')
        if (x['values'] or y['values']) and x['key']!=y['key']:
            flags.append('数字关联对象/期间')
        if flags:
            issues.append(dict(flags=flags,local=x,reference=y))
    return dict(pairs=len(used),local_total=len(a),reference_total=len(b),
                conflicts=issues,unmatched_local=missing,
                unmatched_reference=[y for j,y in enumerate(b) if j not in used])

def markdown(d):
    lines=['## 分句比对（候选差异，须回听）',
           '配对 {pairs}，本地 {local_total}，参考 {reference_total}。未配对片段不能视为已核验。'.format(**d)]
    def desc(x):
        return '段%d (%s) %s'%(x['segment'],str(x['start'])+'s' if x['start'] is not None else '无时间',x['text'])
    for item in d['conflicts']:
        lines.append('- '+'、'.join(item['flags'])+' ｜ 本地'+desc(item['local'])+' ｜ 参考'+desc(item['reference']))
    for k,label in [('unmatched_local','本地'),('unmatched_reference','参考')]:
        lines.extend('- 未配对 '+label+desc(x) for x in d[k])
    return lines+['']
