import sys,unittest,json,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import local_compare as lc
import crosscheck_transcript as cc
import build_transcript_docx as bt
import prepare_work as pw
from chunk_turns import split

def compare(x,y):
    return lc.compare([dict(text=x)],[dict(text=y)])
class LocalTest(unittest.TestCase):
    def test_tags(self):
        for group,ls in json.loads((ROOT/'tests/polarity_cases.json').read_text()).items():
            for a,b in ls:
                with self.subTest(a=a,b=b):
                    self.assertEqual(lc.tags(a)!=lc.tags(b),group=='change')
    def test_swaps(self):
        for x,y in [('投前8亿，投后10亿','投前10亿，投后8亿'),('甲采购80台，乙采购30台','乙采购80台，甲采购30台'),('毛利率30%，净利率10%','毛利率10%，净利率30%'),('2024年收入3000万元，2025年收入5000万元','2024年收入5000万元，2025年收入3000万元')]:
            self.assertEqual(len(compare(x,y)['conflicts']),2)
        self.assertFalse(compare('甲采购80台，乙采购30台','乙采购30台，甲采购80台')['conflicts'])
    def test_negation(self):
        self.assertTrue(compare('已经取得订单','尚未取得订单')['conflicts'])
        self.assertFalse(compare('尚未拿到订单','还没拿到订单')['conflicts'])
    def test_missing(self):
        self.assertTrue(compare('今天开会，客户暂未付款','今天开会')['unmatched_local'])
    def test_times(self):
        a=[dict(text='客户',start=i,end=i+2) for i in [3,1,2]]
        self.assertEqual(cc._windows(a,a),[cc._overlap_ref(t,a) for t in a])
    def test_parts(self):
        segs=[dict(text='多少？1亿。含税吗？',start=21)]
        parts=[dict(speaker='发言人'+str(i),text=t) for i,t in [(1,'多少？'),(2,'1亿。'),(1,'含税吗？')]]
        data=dict(speakers=['发言人1','发言人2'],assignments=[dict(start_segment=1,end_segment=1,parts=parts)])
        r=bt.make_turns(segs,bt.validate_assignments(segs,data))
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'test.docx'
            bt.write_docx(p,r,'测试')
            turns=pw.group_turns(pw.read_docx_paragraphs(p))
            self.assertEqual(''.join(x['text'] for x in turns),segs[0]['text'])
            self.assertEqual([x['speaker'] for x in turns],[x['speaker'] for x in parts])
        parts[1]['text']='2亿。'
        with self.assertRaises(ValueError):bt.validate_assignments(segs,data)
    def test_chunks(self):
        turns=[dict(turn=i,text='问题？' if i%2 else '回答。') for i in range(1,72)]
        cs=list(split(turns,15))
        self.assertEqual([x for c in cs for x in c['core']],turns)
        self.assertEqual(cs[1]['before'],cs[0]['core'][-2:])
