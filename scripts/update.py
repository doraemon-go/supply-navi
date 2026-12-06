"""Fetch and validate the MHLW report. Python 3.9+, standard library only."""
import argparse
import contextlib
import datetime as dt
import gzip
import hashlib
import io
import json
import os
import re
import sys
import tempfile
import time
import unicodedata
import urllib.parse as url
import urllib.request as request
import xml.etree.ElementTree as ET
import zipfile
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = "https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/kenkou_iryou/iryou/kouhatu-iyaku/04_00003.html"
JST = dt.timezone(dt.timedelta(hours=9))
FIELDS = "yj name ingredient spec maker route response volume reason outlook timing responseDate otherDate form".split()
SCHEMA = 1
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
HEADER = {"yj":"YJコード","name":"品名","ingredient":"成分名","spec":"規格単位","maker":"製造販売業者名","route":"薬剤区分","response":"「出荷対応」の状況","volume":"「出荷量」の現在の状況","reason":"供給停止の理由","outlook":"供給停止の解消見込み","timing":"在庫消尽時期","responseDate":"報告内容として追加","otherDate":"以外の情報を更新した日"}

def norm(s):
    return unicodedata.normalize("NFKC", str(s or "")).strip()

def now():
    return dt.datetime.now(JST).isoformat(timespec="seconds")

def rawjson(obj):
    return json.dumps(obj,ensure_ascii=False,separators=(",",":")).encode()

def atomic(path,data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as f:
        f.write(data)
    os.replace(f.name,path)

def fetch(u):
    if url.urlsplit(u).hostname != "www.mhlw.go.jp" or url.urlsplit(u).scheme != "https":
        raise ValueError("厚労省公式URLの確認が必要です")
    for attempt in range(3):
        try:
            with request.urlopen(request.Request(u,headers={"User-Agent":"SupplyNavi/1.0 (public report reader)"}),timeout=40) as r:
                if url.urlsplit(r.url).hostname != "www.mhlw.go.jp": raise ValueError("配布元変更")
                return r.read()
        except OSError:
            if attempt==2: raise
            time.sleep(1+attempt)

class Links(HTMLParser):
    def __init__(self):
        super().__init__(); self.items=[]; self.link=None; self.label=""
    def handle_starttag(self,tag,attrs):
        if tag=="a": self.link=dict(attrs).get("href");self.label=""
    def handle_data(self,data):
        if self.link: self.label+=data
    def handle_endtag(self,tag):
        if tag=="a" and self.link:
            self.items.append((url.urljoin(SOURCE,self.link),norm(self.label)));self.link=None

def discover():
    parser=Links();parser.feed(fetch(SOURCE).decode("utf-8-sig"))
    choices=[]
    for u,label in parser.items:
        if not url.urlsplit(u).path.lower().endswith(".xlsx") or "医療用医薬品供給状況" not in label: continue
        m=re.search(r"令和\s*(\d+)\s*年\s*(\d+)\s*月\s*(\d+)\s*日",label)
        if m:
            y,mo,d=map(int,m.groups()); choices.append((dt.date(2018+y,mo,d).isoformat(),u))
    if not choices: raise ValueError("公表日の付いた供給状況Excelリンクを確認できません")
    return max(choices)

def column(ref):
    value=0
    for c in re.match(r"[A-Z]+",ref)[0]: value=value*26+ord(c)-64
    return value-1

def excel_rows(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        book=ET.fromstring(z.read("xl/workbook.xml"))
        sheet=next((s for s in book.iter(NS+"sheet") if "供給状況" in s.get("name","")),None)
        if sheet is None: raise ValueError("供給状況シートがありません")
        rel=sheet.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")
        target=next(r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels")) if r.get("Id")==rel)
        path=target.lstrip("/") if target.startswith("/") else "xl/"+target
        shared=[]
        if "xl/sharedStrings.xml" in z.namelist():
            for _,node in ET.iterparse(z.open("xl/sharedStrings.xml"),events=("end",)):
                if node.tag==NS+"si":
                    shared.append("".join(s.text or "" for s in node.iter(NS+"t")));node.clear()
        for _,row in ET.iterparse(z.open(path),events=("end",)):
            if row.tag!=NS+"row": continue
            cells={}
            for c in row.iter(NS+"c"):
                v=c.findtext(NS+"v",""); kind=c.get("t")
                if kind=="s": v=shared[int(v)]
                if kind=="inlineStr": v="".join(n.text or "" for n in c.iter(NS+"t"))
                cells[column(c.get("r"))]=v.strip()
            yield cells
            row.clear()

def dateval(value):
    if not value: return ""
    v=norm(value)
    if re.fullmatch(r"\d{4,5}(?:\.\d+)?",v):
        return (dt.date(1899,12,30)+dt.timedelta(days=int(float(v)))).isoformat()
    match=re.fullmatch(r"(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?(?:[T ]\d{2}:.*)?",v)
    if match:
        try: return dt.date(*map(int,match.groups())).isoformat()
        except ValueError: pass
    return value


def parse(data,forms=None):
    mapping={}; rows=[]; seen=set()
    for cells in excel_rows(data):
        if not mapping:
            if not any("YJコード" in norm(c) for c in cells.values()): continue
            for k,needle in HEADER.items():
                found=[i for i,c in cells.items() if needle in norm(c).replace("\n","") and not(k=="outlook" and "在庫消尽" in c)]
                if len(found)!=1: raise ValueError("列定義を確認してください "+k)
                mapping[k]=found[0]
            continue
        if not any(cells.values()): continue
        row={k:cells.get(i,"") for k,i in mapping.items()}
        for k in ("responseDate","otherDate"): row[k]=dateval(row[k])
        key=row["yj"]=norm(row["yj"]).upper()
        if not key or not row["name"] or key in seen: raise ValueError("YJ識別子の欠損・重複または品名欠損 "+key)
        seen.add(key)
        row["form"]=(forms or {}).get(key,"")
        rows.append([row.get(k,"") for k in FIELDS])
    if len(rows)<1000: raise ValueError("取得品目数が少なすぎるため前回版を保持します")
    return rows

def category(v):
    if "通常出荷" in v:return "normal"
    if "限定出荷" in v:return "limited"
    if "供給停止" in v:return "stopped"
    return "unknown"

def differences(old,new,day):
    def items(rows):return {r[0]:dict(zip(FIELDS,r)) for r in rows}
    a,b=items(old),items(new);events=[]
    for key in sorted(a.keys()|b.keys()):
        x=a.get(key);y=b.get(key);r=y or x
        def event(kind,before="",after=""):
            events.append({"date":day,"id":key,"name":r["name"],"ingredient":r["ingredient"],"maker":r["maker"],"kind":kind,"before":before,"after":after})
        if not x: event("新規掲載","",y["response"]);continue
        if not y: event("掲載終了",x["response"],"");continue
        if x["response"]!=y["response"]:
            before,after=category(x["response"]),category(y["response"])
            kind="出荷対応変更"
            if after=="normal" and before in ("stopped","limited"):kind="供給回復"
            elif before=="stopped" and after=="limited":kind="限定出荷で再開"
            elif after=="stopped":kind="供給停止へ変更"
            elif after=="limited" and before!="limited":kind="限定出荷へ変更"
            event(kind,x["response"],y["response"])
        for keys,kind in [(["outlook","timing"],"解除・解消見込み等の変更"),(["volume"],"出荷量変更")]:
            previous=" / ".join(filter(None,(x[k] for k in keys)));current=" / ".join(filter(None,(y[k] for k in keys)))
            if previous!=current:event(kind,previous,current)
    return events

def read(path):
    return json.loads(path.read_bytes())

def process(dest,provided=None):
    pointer=dest/"index.json";prev=read(pointer) if pointer.exists() else {};stamp=now()
    try:
        if provided:
            day,u,path=provided; data=Path(path).read_bytes();dt.date.fromisoformat(day)
        else:
            day,u=discover();data=fetch(u)
        if day<prev.get("date",""):raise ValueError("公表日が前回より古いため保持します")
        digest=hashlib.sha256(data).hexdigest()
        forms_path=ROOT/"sources/forms.json"
        formdata=read(forms_path) if forms_path.exists() else {}
        formhash=hashlib.sha256(rawjson(formdata)).hexdigest()
        if digest==prev.get("sha256") and formhash==prev.get("formHash") and day==prev.get("date"):
            meta={**prev,"checked":stamp,"success":stamp,"error":""}
        else:
            rows=parse(data,formdata)
            previous=read(dest/prev["file"]) if prev.get("file") else {}
            if previous and len(rows)<len(previous["rows"])*0.85:raise ValueError("品目数が前回から15%を超えて減少しました")
            changes=differences(previous["rows"],rows,day) if previous else []
            days=(previous.get("events",[])+changes)
            snapshot={"schema":SCHEMA,"fields":FIELDS,"rows":rows,"events":days,"date":day}
            payload=rawjson(snapshot)
            file="snapshots/"+day+"-"+hashlib.sha256(payload).hexdigest()[:16]+".json"
            atomic(dest/file,payload)
            meta={"schema":SCHEMA,"file":file,"source":u,"date":day,"sha256":digest,"formHash":formhash,"count":len(rows),"since":prev.get("since",day),"checked":stamp,"success":stamp,"error":""}
        atomic(pointer,rawjson(meta));return meta
    except Exception as exc:
        atomic(pointer,rawjson({**prev,"checked":stamp,"error":"取得・検証に失敗しました（"+str(exc)[:220]+"）"}))
        raise

@contextlib.contextmanager
def lock(dest):
    dest.mkdir(parents=True,exist_ok=True)
    lockfile=dest/".update-lock"
    try: fd=os.open(lockfile,os.O_WRONLY|os.O_CREAT|os.O_EXCL)
    except FileExistsError:raise RuntimeError("更新中です。異常終了時はプロセス終了確認後に .update-lock を削除してください")
    try: yield
    finally:os.close(fd);lockfile.unlink(missing_ok=True)

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--dest",type=Path,default=ROOT/"web/data")
    p.add_argument("--verified-file",nargs=3,metavar=("DATE","MHLW_URL","XLSX"),help="取得済み公式Excelからの初回設定・復元")
    a=p.parse_args()
    with lock(a.dest):
        result=process(a.dest,a.verified_file)
        print(result["date"],result["count"],result["file"])
