import json
import sys
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import update
import should_commit

class UpdateTests(unittest.TestCase):
    def test_bad_workbook_retains_last_success(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t);d=root/'data';shutil.copytree(update.ROOT/'web/data',d)
            orig=update.read(d/'index.json');old=(d/orig['file']).read_bytes()
            bad=root/'bad.xlsx';bad.write_bytes(b'invalid')
            with self.assertRaises(Exception):update.process(d,(orig['date'],orig['source'],bad))
            meta=update.read(d/'index.json')
            self.assertEqual(meta['file'],orig['file']);self.assertEqual(meta['success'],orig['success'])
            self.assertEqual((d/meta['file']).read_bytes(),old);self.assertTrue(meta['error'])
    def test_delisting_and_resume_are_distinct(self):
        def row(code,status):
            out=['']*len(update.FIELDS);out[0]=code;out[1]=code;out[6]=status;return out
        old=[row('a','⑤供給停止'),row('b','②限定出荷（自社の事情）')]
        new=[row('a','②限定出荷（自社の事情）')]
        self.assertEqual([e['kind'] for e in update.differences(old,new,'2026-11-27')],['限定出荷で再開','掲載終了'])
    def test_commit_only_for_new_data_errors_or_daily_check(self):
        old={'file':'a','date':'2026-12-24','error':'','checked':'2026-12-24T20:43:00+09:00'}
        soon={**old,'checked':'2026-12-24T22:43:00+09:00'}
        self.assertFalse(should_commit.worth(old,soon))
        self.assertTrue(should_commit.worth(old,{**soon,'file':'b'}))
        self.assertTrue(should_commit.worth(old,{**soon,'error':'取得失敗'}))
        self.assertTrue(should_commit.worth(old,{**old,'checked':'2026-12-25T18:43:00+09:00'}))
    def test_lock_reentry(self):
        with tempfile.TemporaryDirectory() as t:
            with update.lock(Path(t)), self.assertRaises(RuntimeError):
                with update.lock(Path(t)):pass
    def test_header_url_selection(self):
        html='<a href="/content/new.xlsx">医療用医薬品供給状況（令和８年11月26日現在）</a>'
        with patch.object(update,'fetch',return_value=html.encode()):
            self.assertEqual(update.discover(),('2026-11-26','https://www.mhlw.go.jp/content/new.xlsx'))
