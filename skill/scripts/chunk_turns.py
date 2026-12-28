"""Optional long-interview index. Overlap is context only."""
import json
import sys
from pathlib import Path

def split(turns,limit=6500):
    if not turns or [t['turn'] for t in turns]!=list(range(1,len(turns)+1)):
        raise ValueError('请先检查原稿，轮次应从1连续编号')
    start=0
    while start<len(turns):
        stop=start
        size=0
        while stop<len(turns):
            n=len(turns[stop]['text'])
            if stop>start and size+n>limit:
                break
            size+=n
            stop+=1
        if stop<len(turns) and stop-start>1 and turns[stop-1]['text'].endswith(('？','?')):
            stop-=1
        yield {'before':turns[max(0,start-2):start],'core':turns[start:stop],'after':turns[stop:stop+2]}
        start=stop

if __name__=='__main__':
    work=Path(sys.argv[1])
    turns=json.loads((work/'turns.json').read_text(encoding='utf8'))
    chunks=list(split(turns))
    out=work/'chunks'
    out.mkdir(exist_ok=False)
    for i,c in enumerate(chunks,1):
        (out/('%03d.json'%i)).write_text(json.dumps(c,ensure_ascii=False),encoding='utf8')
        print('%03d T%03d–T%03d'%(i,c['core'][0]['turn'],c['core'][-1]['turn']))
