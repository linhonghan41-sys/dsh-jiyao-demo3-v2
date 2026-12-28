import unittest,sys,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from build_minutes import *

P={'S1':{'role':'创始人','side':'项目方'},'S2':{'role':'销售负责人','side':'项目方'}}
F={'F1':{'speaker':'S1','location':'第3段','quote':'我们已送样，尚未下单。'}}
M={'title':'示例科技访谈纪要','interviewee':'创始人','topic':'客户验证','mode':'single','summary':{},'sections':[{'title':'商业化进展','qa':[{'id':'Q1','question':'目前验证进展如何？','refs':[],'answers':[{'paragraphs':[{'text':'我们已送样，尚未下单。','refs':['F1']}]}]}]}]}
class Tests(unittest.TestCase):
    def test_patterns(self):
        for t in ['（经 查阅官网，暂未找到记录）','受 访 者随后坦言','据被访者当时的解释','经公 开 资 料核实','根据所提供的材料','受访\u200b者谈到','【整理者注】','据访谈对象透露']:
            with self.subTest(t=t):
                self.assertTrue(scan(t)[0])
    def test_soft(self):
        for t in ['另一个说法（存疑）','其客户尚未签约','管理层此前谈及','在创始人看来','来自第三方的资料','投资方重点关注','——这一点尚无佐证']:
            self.assertTrue(any(scan(t)))
    def test_roles(self):
        t='创始人表示仍在测试。'
        self.assertGreater(len(scan(t,'A',['创始人'])[1]),len(scan(t,'A',['FA'])[1]))
        self.assertFalse(any(scan(t,'summary')))
    def test_business(self):
        for t in ['公司仅送样，预计明年量产。','光学电路交换机（OCS）','约2万元（含税）','客户反馈正在测试。','经核实后我们才发货。']:
            self.assertFalse(scan(t,source=t)[0])
    def test_two_modes(self):
        for s in [{},{'主要客户':{'text':'公司已送样。','refs':['F1']}}]:
            rows,a=prepare(dict(M,summary=s),P,F)
            self.assertTrue(render(rows,bool(s)))
    def test_split(self):
        import copy
        m=copy.deepcopy(M); m['mode']='split'
        f=dict(F,F2=dict(F['F1'],speaker='S2'))
        ps=m['sections'][0]['qa'][0]['answers'][0]['paragraphs']
        ps.append(dict(ps[0],refs=['F2']))
        rows,_=prepare(m,P,f)
        self.assertIn('接续',str(rows)); render(rows,False)
        ps.append(ps[0]); rows,_=prepare(m,P,f)
        self.assertIn('A（创始人）',str(rows));render(rows,False)
        m['mode']='merge';ps[0]['refs']=['F1','F2']
        with self.assertRaises(ValueError):
            prepare(m,dict(P,S2=dict(P['S2'],side='外部')),f)
    def test_gate(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d);out=p/'sample.docx'
            for name,data in [('minutes',M),('speakers',P),('facts',F)]:
                write(p/(name+'.json'),data)
            main(p)
            with self.assertRaises(FileNotFoundError):main(p,out)
            a=read(p/'audit.json')
            self.assertEqual(set(a['review_groups']), {'Q1'})
            self.assertEqual(set(a['review_groups']['Q1']), {'Q1/Q','Q1/A1.1'})
            write(p/'review.json',dict(version=a['version'],coverage=True,consistency=True,decisions={k:{'pass':True,'reason':'仅用于合成测试用例'} for k in a['review_groups']}))
            main(p,out)
            write(p/'review.json',dict(version=a['version'],coverage=True,consistency=True,decisions={k:{'pass':True,'reason':'兼容旧版全量逐项复核记录'} for k in a['items']}))
            main(p,p/'legacy.docx')
            write(p/'minutes.json',dict(M,topic='客户验证情况'))
            with self.assertRaises(ValueError):main(p,p/'stale.docx')

    def test_review_groups_and_style(self):
        import copy
        rows,a=prepare(M,P,F)
        self.assertEqual(review_groups(M,a), {'Q1':['Q1/Q','Q1/A1.1']})
        self.assertEqual(style_notes(M,a), [])
        m=copy.deepcopy(M)
        m['sections'][0]['title']='客户、验证和进展规划、长期客户'
        ps=m['sections'][0]['qa'][0]['answers'][0]['paragraphs']
        ps[0]['text']='我们已送样；尚未下单。'
        rows,a=prepare(m,P,F)
        self.assertIn('分号', ' '.join(style_notes(m,a)))
        self.assertIn('关键词', ' '.join(style_notes(m,a)))
    def test_coverage(self):
        with self.assertRaises(ValueError):prepare(M,P,dict(F,F2=F['F1']))
        with self.assertRaises(ValueError):prepare(dict(M,notes='多余'),P,F)
    def test_unseen(self):
        q=['我们已送样，尚未下单。']
        for t in ['翻遍能找到的报道也没找到对应消息','那位掌舵人的意思是','这番话外界恐难坐实']:
            self.assertTrue(evidence_alerts('我们已送样，尚未下单。'+t,q))
        self.assertFalse(evidence_alerts(q[0],q))
        self.assertTrue(evidence_alerts('本轮融资2000亿元',['本轮融资2000万元']))
    def test_example(self):
        root=Path(__file__).resolve().parents[1]/'references'/'examples'
        rows,a=prepare(*(read(root/(n+'.json')) for n in ['minutes','speakers','facts']))
        self.assertFalse(any(x['errors'] for x in a.values()))
        render(rows,True)
    def test_hidden_annotation(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)
            for name,data in [('minutes',dict(M,topic='客户进展（经核实）')),('speakers',P),('facts',F)]:
                write(p/(name+'.json'),data)
            with self.assertRaises(ValueError):main(p,p/'blocked.docx')
            self.assertFalse((p/'blocked.docx').exists())

    def test_cjk_latin_space_style(self):
        import copy
        from guard import cjk_latin_space_count
        self.assertEqual(cjk_latin_space_count('中文 ABC 与 2025 年'), 4)
        m=copy.deepcopy(M)
        m['sections'][0]['qa'][0]['answers'][0]['paragraphs'][0]['text']='我们已送样，2025 年尚未下单。'
        rows,a=prepare(m,P,F)
        self.assertIn('中英文', ' '.join(style_notes(m,a)))
