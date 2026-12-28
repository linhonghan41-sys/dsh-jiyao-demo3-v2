import re, json, unicodedata as u
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RULES = json.loads((ROOT/'config/rules.json').read_text(encoding='utf8'))
SAY = r'表示|介绍|提到|认为|称|指出|说|回应|谈及|透露|提及|看来|坦言|解释|强调|预计|问到|询问|关注|关心|给出|提问|判断|披露|口径|观点|看法|反馈|答复|描述|表达|转述|直言|承认|提及|补充|讲到|谈到|问及'
ROLE = r'创始人|负责人|公司|企业|管理层|团队|项目方|投资方|投资人|客户|供应商|专家|对方|他们|该司|该厂商|其本人|受访|发言人|提问方|技术总监|董事长|总经理|销售方'
def norm(s):
    return u.normalize('NFKC',s).casefold()
def compact(s):
    return ''.join(c for c in norm(s) if c.isalnum())
CJK_LATIN_SPACE = re.compile(r'(?<=[\u4e00-\u9fff])[ \t]+(?=[A-Za-z0-9%％])|(?<=[A-Za-z0-9%％])[ \t]+(?=[\u4e00-\u9fff])')

def cjk_latin_space_count(text):
    return len(CJK_LATIN_SPACE.findall(text or ''))

def nums(s):
    return set(re.findall(r'\d+(?:\.\d+)?%?',norm(s).replace(',','')))
def scan(text, kind='A', roles=(), source=''):
    s=compact(text)
    errors=[]; alerts=[]
    if re.search(r'〔|〕|【待|^\s*[qa]\s*:|^\s*#{1,6}\s|\*\*|[\u200b-\u200f\ufeff]',norm(text)):
        errors.append('模板/标记/隐藏字符')
    for name,rule in RULES.items():
        m=re.search(rule,s)
        if m:
            (alerts if m[0] in compact(source) else errors).append(name+' '+m[0])
    # 不要求触发词，检查所有插入结构和来源可疑的旁白
    if re.search(r'[()\[\]【】{}<>〈〉「」〖〗—]|(?:^|[。；;])\s*(?:注|说明|备注|补充|按):',norm(text)):
        alerts.append('插入语：比对原话，确认术语或业务条件')
    if re.search(r'有待|待核|待确认|尚无|暂无|存疑|不详|未披露|未查|未检|未找到|未见|无从|资料|可查|佐证|印证|来源|查阅|核实|核验|考证|查证|查到|检索|似为|尚缺|暂缺|进一步确认|据悉|综上|可见|值得注意|由此|不难看出|应当关注|综合来看|时间戳|https?',s):
        alerts.append('信息来源或编辑判断')
    if kind in ('A','Q'):
        own=[compact(x) for x in roles if compact(x)]
        actors='|'.join(map(re.escape,own)) or '(?!)'
        if re.search('(?:'+actors+').{0,8}(?:'+SAY+')',s):
            alerts.append('可能以第三人称描述本人')
        if re.search('(?:'+ROLE+').{0,10}(?:'+SAY+')|(?:据|按照|依照|在|来自).{0,6}(?:'+ROLE+')|(?:其|他们|该公司|该项目|该企业|双方|他本人|她本人)',s):
            alerts.append('核对叙述者、转述对象及角色')
        if kind=='Q' and not re.search('[?？]',text):
            alerts.append('确认是直接提问')
    extra=nums(text)-nums(source)
    if extra:
        alerts.append('证据中未直接匹配数字 '+','.join(sorted(extra)))
    return errors,alerts

def evidence_alerts(text,quotes):
    """逐分句查找缺乏原话支持的新增片段，避免长回答掩盖短旁白。"""
    alerts=[]
    evidence=[compact(q) for q in quotes]
    def pairs(s):
        return set(zip(s,s[1:]))
    bank=set().union(*(pairs(q) for q in evidence))
    for part in re.split(r'[。？！；，,;!?\n()（）【】\[\]—]',text):
        s=compact(part)
        if len(s)<4 or any(s in q for q in evidence):
            continue
        grams=pairs(s)
        if len(grams & bank)/len(grams)<0.45:
            alerts.append('原话重合度低，核对是否添加旁白：'+part[:60])
        else:
            for i in range(len(s)-4):
                if pairs(s[i:i+5]).isdisjoint(bank):
                    alerts.append('新出现的措辞：'+s[i:i+10])
                    break
    units=r'\d+(?:\.\d+)?(?:万亿元|亿元|万元|亿美元|万美元|万台|万套|万颗|亿|万|元|台|套|颗|年|月|日|%|倍)'
    for x in re.findall(units,norm(text).replace(',','')):
        if not any(x in norm(q).replace(',','') for q in quotes):
            alerts.append('核对数值和单位：'+x)
    return alerts
