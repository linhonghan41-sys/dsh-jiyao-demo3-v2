import sys,tempfile,unittest,zipfile
from pathlib import Path
from xml.sax.saxutils import escape
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import prepare_work

W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'

def make_docx(path, paragraphs):
    body=''.join('<w:p><w:r><w:t>'+escape(t)+'</w:t></w:r></w:p>' for t in paragraphs)
    with zipfile.ZipFile(path,'w') as z:
        z.writestr('word/document.xml','<w:document xmlns:w="'+W+'"><w:body>'+body+'</w:body></w:document>')

class PrepareWorkTests(unittest.TestCase):
    def test_groups_turns_and_writes_files(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d); src=p/'sample.docx'; work=p/'work'
            make_docx(src,['标题','发言人1 00:00','第一句','','发言人2 01:23:45','第二句','继续'])
            paragraphs,turns=prepare_work.prepare(src,work)
            self.assertEqual(len(paragraphs),7)
            self.assertEqual(len(turns),2)
            self.assertEqual(turns[0]['text'],'第一句')
            self.assertEqual(turns[1]['text'],'第二句 继续')
            self.assertEqual(turns[1]['time'],'01:23:45')
            for n in ('turns.json','transcript_turns.txt','source_paragraphs.json'):
                self.assertTrue((work/n).is_file())
            with self.assertRaises(ValueError):prepare_work.prepare(src,work)

if __name__=='__main__': unittest.main()
