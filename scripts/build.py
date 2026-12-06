"""Bundle the portable frontend and baseline for a single Worker ES module."""
import base64,gzip,io,json,mimetypes,shutil,zipfile
from pathlib import Path
root=Path(__file__).resolve().parents[1];web=root/'web';dst=root/'dist';assets={}
for p in sorted(web.rglob('*')):
    if not p.is_file() or p.name.startswith('.'):continue
    key=p.relative_to(web).as_posix()
    t={'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.html':'text/html; charset=utf-8','.txt':'text/plain; charset=utf-8','.csv':'text/csv; charset=utf-8'}.get(p.suffix,mimetypes.guess_type(p.name)[0] or 'application/octet-stream')
    assets[key]=[t,base64.b64encode(gzip.compress(p.read_bytes(),mtime=0)).decode()]
# Offer the exact editable distribution through the app without requiring Git access.
archive=io.BytesIO()
with zipfile.ZipFile(archive,"w",compression=zipfile.ZIP_DEFLATED) as z:
    dirs=["web","worker","scripts","tests",".github"]
    files=[p for d in dirs for p in (root/d).rglob("*") if p.is_file() and "__pycache__" not in p.parts and not p.name.startswith(".update-lock")]
    files += [root/n for n in ["README.md","OPERATIONS.md","package.json","start-windows.cmd","start-mac.command",".gitignore",".gitattributes"]]
    for p in sorted(files):
        info=zipfile.ZipInfo(p.relative_to(root).as_posix(),(2026,1,1,0,0,0))
        info.compress_type=zipfile.ZIP_DEFLATED
        info.external_attr=(0o100755 if p.name.endswith(".command") else 0o100644)<<16
        z.writestr(info,p.read_bytes())
    z.writestr(".openai/hosting.json",'{"r2":"BUCKET"}')
assets["downloads/supply-navi.zip"]=["application/zip",base64.b64encode(gzip.compress(archive.getvalue(),mtime=0)).decode()]
(dst/"downloads").mkdir(parents=True,exist_ok=True)
(dst/"downloads/supply-navi.zip").write_bytes(archive.getvalue())
ingest=(root/'worker/ingest.js').read_text().replace('export const ','const ').replace('export function ','function ').replace('export async function ','async function ')
server=(root/'worker/server.js').read_text()
server='\n'.join(line for line in server.splitlines() if not line.startswith('import '))
(dst/'server').mkdir(parents=True,exist_ok=True);(dst/'.openai').mkdir(exist_ok=True)
(dst/'server/index.js').write_text('const ASSETS='+json.dumps(assets,separators=(',',':'))+';\n'+ingest+'\n'+server+'\n')
shutil.copyfile(root/'.openai/hosting.json',dst/'.openai/hosting.json')
print('Bundled',len(assets),'assets and worker.')
