"""Build the static release descriptor. Requires only Python 3.9+."""
from pathlib import Path
import re, json, datetime, base64, hashlib, struct, sys
root = Path(__file__).resolve().parent
paths = ['index.html','game.html','app.js','app.css','changelog.json','manifest.webmanifest',
         'icons/icon-192.png','icons/icon-512.png','icons/icon-maskable.png']
def check(ok, message):
    if not ok: raise SystemExit(message)
def digest(content):
    return hashlib.sha256(content).digest()
def build():
    log = json.loads((root/'changelog.json').read_text(encoding='utf8'))
    last = None
    for i,entry in enumerate(log):
        version = entry['version']
        if entry.get('initial'):
            check(i>0 and i==len(log)-1 and version is None and entry['date'] is None,'번호 없는 초기판은 마지막에만 표시하세요.')
        else:
            check(isinstance(version,str) and re.fullmatch(r'(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){1,2}', version),'버전 형식 오류')
            val=tuple(map(int,version.split('.')))
            if len(val)==2:
                check(i>0 and val<(2,1),'배포 버전은 x.y.z 형식입니다.')
                val+= (0,)
            check(last is None or val<last,'내역은 최신 버전부터 순서대로 정렬하세요.')
            last=val
            if entry['date'] is None:
                check(i>0 and val<(2,1,0),'새 배포 날짜가 필요합니다.')
            else:
                datetime.date.fromisoformat(entry['date'])
        check(isinstance(entry.get('changes',[]),list) and all(isinstance(v,str) for v in entry.get('changes',[])),'변경 사항 형식 오류')
        check(entry['name'] and all(isinstance(entry[k],list) and all(isinstance(v,str) for v in entry[k]) for k in
              ['content','balance','visual','fixes','performance']), '업데이트 내역 형식 오류')
    v=log[0]['version']
    source={x:(root/x).read_bytes() for x in paths}
    game=source['game.html'].decode('utf8')
    check(all(s in game for s in ['<title>NULL CIRCUIT ', 'id="game"', 'function menu(', 'launch181','function restoreData203(', 'function settings18(', 'function collectData20(']),'게임 파일이나 연결 지점을 확인하세요.')
    check(game.count('<script>')==1 and not re.search(r'<script\s+src=',game),'독립형 게임 HTML을 사용하세요.')
    title=re.search(r'<title>NULL CIRCUIT\s+(\d+\.\d+(?:\.\d+)?)</title>',game)
    check(title and title.group(1)==v and "gameVersion: '"+title.group(1)+"'" in game,'게임 제목, 내보내기 버전, 첫 업데이트 버전을 일치시키세요.')
    for path,size in zip(paths[-3:],[192,512,512]):
        img=source[path]
        check(img.startswith(b'\x89PNG\r\n\x1a\n') and struct.unpack('>II',img[16:24])==(size,size),path+' PNG 크기 확인')
    manifest=json.loads(source['manifest.webmanifest'])
    check(all(manifest[k]=='./' for k in ['scope','id','start_url']),'설치 주소 변경 금지')
    text=source['index.html'].decode('utf8')
    def change(pattern,replacement):
        nonlocal text
        text,n=re.subn(pattern,lambda m:m[1]+replacement+m[2],text)
        check(n==1, 'index.html 연결 지점 오류 '+pattern)
    change(r'(data-release=")[^"]*(")',v)
    change(r'(<span id="ncVersion">)[^<]*(</span>)',v)
    change(r'(data-game=")[^"]*(")',digest(source['game.html']).hex())
    for name in ['app.js','app.css']:
        h=base64.b64encode(digest(source[name])).decode()
        change(r'(\./'+re.escape(name)+r'" integrity="sha256-)[^"]*(")',h)
    source['index.html']=text.encode()
    release=dict(format=1,version=v,saveSchema=1,runSchema=21,notes=log[0],
                 files=[dict(path=name,bytes=len(buf),sha256=digest(buf).hex()) for name,buf in source.items()])
    descriptor=(json.dumps(release,ensure_ascii=False,indent=2)+'\n').encode()
    for path,buf in [('index.html',source['index.html']),('version.json',descriptor)]:
        file=root/path
        if '--check' in sys.argv:
            check(file.exists() and file.read_bytes()==buf,path+' 재빌드 필요')
        else:
            file.write_bytes(buf)
    print('NULL CIRCUIT',v,'·',len(paths),'files ·',sum(map(len,source.values())),'bytes')
if __name__=='__main__': build()
