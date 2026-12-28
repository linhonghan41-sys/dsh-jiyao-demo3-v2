from xml.dom.minidom import parseString
from zipfile import ZipFile, ZIP_DEFLATED
from io import BytesIO
from guard import ROOT
import re

def nodes(p,name):
    return list(p.getElementsByTagName('w:'+name))
def check(ok,msg):
    if not ok:
        raise ValueError(msg)
def style(p):
    return [x.toxml() for name in ('pPr','rPr') for x in nodes(p,name)]
def render(rows,summary,template=None):
    file=template or ROOT/'assets'/('qa-with-summary.docx' if summary else 'qa-only.docx')
    with ZipFile(file) as z:
        data={n:z.read(n) for n in z.namelist()}
    doc='word/document.xml'; header='word/header1.xml'
    expected={}
    for name,plan in [(doc,rows),(header,[(0,rows[0][1])])]:
        xml=parseString(data[name])
        root=nodes(xml,'body')[0] if name==doc else xml.documentElement
        prototypes=nodes(root,'p')
        check(len(prototypes)==((13 if summary else 7) if name==doc else 1),'模板段落数不匹配')
        anchor=prototypes[0]
        expected[name]=[]
        for idx,parts in plan:
            base=prototypes[idx]
            p=base.cloneNode(True)
            ts=nodes(p,'t')
            check(len(ts)==len(parts),'模板文字块不匹配')
            for t,value in zip(ts,parts):
                while t.firstChild:
                    t.removeChild(t.firstChild)
                t.appendChild(xml.createTextNode(value))
            for attr in ['w14:paraId','w14:textId']:
                if p.hasAttribute(attr):
                    p.removeAttribute(attr)
            root.insertBefore(p,anchor)
            expected[name].append((parts,style(base)))
        for p in prototypes:
            root.removeChild(p)
        data[name]=xml.toxml(encoding='utf-8')
    buffer=BytesIO()
    with ZipFile(buffer,'w',ZIP_DEFLATED) as out:
        for name,b in data.items():
            check('comments' not in name.lower() and not re.search(rb'<w:(?:ins|del|moveFrom|moveTo|commentRangeStart)\b',b),'批注或修订')
            out.writestr(name,b)
    with ZipFile(buffer) as out:
        check(out.testzip() is None,'压缩包损坏')
        for name,plan in expected.items():
            ps=nodes(parseString(out.read(name)),'p')
            check(len(ps)==len(plan),'段落数量不符')
            for p,(parts,fmt) in zip(ps,plan):
                values=[''.join(x.data for x in t.childNodes) for t in nodes(p,'t')]
                check(values==parts and style(p)==fmt,'文字或格式不符')
                if parts[0].startswith('Q：'):
                    check(nodes(p,'keepNext') and nodes(nodes(p,'r')[0],'b'),'问题格式')
                if parts[0].startswith('A') and len(parts)==2:
                    a,b=nodes(p,'r')
                    check(nodes(a,'b') and not nodes(b,'b'),'回答格式')
    return buffer.getvalue()
