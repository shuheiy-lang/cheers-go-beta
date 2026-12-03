#!/usr/bin/env python3
"""アプリ本体（build_site.py --app-only の書き出し＝beta の app 枝）と、データ（publish.py --data-only の書き出し＝beta の data 枝）を
1つの公開フォルダに合わせる。sw.js・index.html の版の名前（cheers-go-YYYYMMDDHHMM・?v=YYYYMMDDHHMM）は、合わせた時刻で付け直す。
--compare を付けると、今の公開物（dist_pub/ や beta の main を shallow clone したもの）と比べて、版の名前以外の差を一覧で出す。
どこにも送らない（送るのは GitHub の Actions 側・docs/gh-publish-1202.md）。

使い方:
  python3 tools/merge_publish.py --app <アプリの書き出し> --data <データの書き出し> --out <合わせた先> [--stamp YYYYMMDDHHMM] [--compare <今の公開物>] [--report <差のJSON>]
  （--data-parts-only：データ側からは u/・data/・samples/・demo/ だけ使う。今の公開物を丸ごと渡すとき）
  python3 tools/merge_publish.py --compare-only <A> --compare <B>     （合わせずに、2つのフォルダを比べるだけ）
終了コード：0＝できた（差があっても 0）・2＝入力がおかしい
"""
import argparse
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import sys

# データ側だけが持つ置き場（tools/build_site.py の DATA_PARTS と同じ）。アプリ側にあったら止める
DATA_PARTS = ("u", "data", "samples", "demo")
SKIP = {".git", ".github", ".nojekyll", "_ci"}          # 合わせるときに持ちこまない（枝の管理用のファイル）
TEXT = (".html", ".js", ".css", ".json", ".webmanifest", ".txt", ".md", ".svg")
STAMP_RE = re.compile(r"(cheers-go-|\?v=)(\d{12})")


def jst_now():
    return (dt.datetime.utcnow() + dt.timedelta(hours=9)).strftime("%Y%m%d%H%M")


def app_stamp(app):
    m = re.search(r"cheers-go-(\d{12})", open(os.path.join(app, "sw.js"), encoding="utf-8").read())
    return m.group(1) if m else None


def files_of(root):
    out = {}
    for dp, dns, fns in os.walk(root):
        dns[:] = [d for d in dns if d not in (".git", ".github")]
        for fn in fns:
            p = os.path.join(dp, fn)
            out[os.path.relpath(p, root)] = p
    return out


def merge(app, data, out, stamp, data_parts_only=False):
    for x in DATA_PARTS:
        if os.path.exists(os.path.join(app, x)):
            sys.exit(f"アプリ側にデータの置き場がある（止める）: {x}/")
    if not os.path.exists(os.path.join(app, "sw.js")) or not os.path.exists(os.path.join(app, "index.html")):
        sys.exit("アプリ側に sw.js / index.html が無い")
    if not os.path.isdir(os.path.join(data, "u")) or not os.path.exists(os.path.join(data, "data", "public.json")):
        sys.exit("データ側に u/ / data/public.json が無い")
    extra = [x for x in os.listdir(data) if x not in DATA_PARTS and x not in SKIP]
    if extra and data_parts_only:
        print(f"データ側のアプリの物は使わない（--data-parts-only）: {len(extra)}件")
    elif extra:
        sys.exit(f"データ側にアプリの物がある（止める）: {extra}")
    out = os.path.abspath(out)
    if os.path.isdir(out) and os.listdir(out) and not os.path.exists(os.path.join(out, "sw.js")):
        sys.exit(f"--out が空でなく、前の合わせた結果にも見えないので消さずに止めます: {out}")
    if os.path.isdir(out):
        shutil.rmtree(out)
    os.makedirs(out)
    old = app_stamp(app)
    if not old:
        sys.exit("アプリの sw.js に版の名前（cheers-go-YYYYMMDDHHMM）が無い")
    for src, parts in ((app, None), (data, DATA_PARTS)):
        for x in os.listdir(src):
            if x in SKIP or (parts and x not in parts):
                continue
            s = os.path.join(src, x)
            (shutil.copytree if os.path.isdir(s) else shutil.copy)(s, os.path.join(out, x))
    n_re = 0
    for fn in ("sw.js", "index.html"):
        p = os.path.join(out, fn)
        t = open(p, encoding="utf-8").read()
        t2 = t.replace("cheers-go-" + old, "cheers-go-" + stamp).replace("?v=" + old, "?v=" + stamp)
        n_re += t.count(old)
        open(p, "w", encoding="utf-8").write(t2)
    open(os.path.join(out, ".nojekyll"), "w").close()
    return old, n_re


def norm_text(raw):
    return STAMP_RE.sub(lambda m: m.group(1) + "STAMP", raw.decode("utf-8", errors="replace"))


def enc_shape(raw):
    """暗号化ファイル（{"n","c"}）なら暗号文の長さを返す。publish.py は毎回 IV を変えて暗号化し直す人がいるので、長さが同じなら「暗号化し直しだけ」とみなす"""
    try:
        e = json.loads(raw)
        return len(e["c"]) if isinstance(e, dict) and set(e) == {"n", "c"} else None
    except (ValueError, KeyError, TypeError):
        return None


def compare(a, b, limit=40):
    fa, fb = files_of(a), files_of(b)
    only_a = sorted(set(fa) - set(fb))
    only_b = sorted(set(fb) - set(fa))
    same = stamp_only = reenc = 0
    diff = []
    for rel in sorted(set(fa) & set(fb)):
        ra, rb = open(fa[rel], "rb").read(), open(fb[rel], "rb").read()
        if ra == rb:
            same += 1
            continue
        if rel.endswith(TEXT) and norm_text(ra) == norm_text(rb):
            stamp_only += 1
            continue
        if rel.startswith("u/") and rel.endswith(".json"):
            la, lb = enc_shape(ra), enc_shape(rb)
            if la is not None and la == lb:
                reenc += 1
                continue
        diff.append({"file": rel, "a_bytes": len(ra), "b_bytes": len(rb),
                     "a_sha": hashlib.sha256(ra).hexdigest()[:12], "b_sha": hashlib.sha256(rb).hexdigest()[:12]})
    rep = {"a": a, "b": b, "files_a": len(fa), "files_b": len(fb), "same": same, "stamp_only": stamp_only,
           "reencrypted_same_size": reenc, "differ": len(diff), "only_in_a": len(only_a), "only_in_b": len(only_b),
           "real_diff_total": len(diff) + len(only_a) + len(only_b),
           "differ_files": diff, "only_in_a_files": only_a, "only_in_b_files": only_b}
    print(f"比べた：A={a}（{len(fa)}）／B={b}（{len(fb)}）")
    print(f"  同じ {same}・版の名前だけ違う {stamp_only}・暗号化し直しだけ（同じ大きさ）{reenc}")
    print(f"  版の名前以外の差：中身が違う {len(diff)}・Aだけ {len(only_a)}・Bだけ {len(only_b)}（合計 {rep['real_diff_total']}）")
    for x in diff[:limit]:
        print(f"    違う  {x['file']}（{x['a_bytes']} / {x['b_bytes']} バイト）")
    for x in only_a[:limit]:
        print(f"    Aだけ {x}")
    for x in only_b[:limit]:
        print(f"    Bだけ {x}")
    return rep


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--app")
    ap.add_argument("--data")
    ap.add_argument("--out")
    ap.add_argument("--stamp", default="", help="版の名前（YYYYMMDDHHMM・既定は日本時間の今）")
    ap.add_argument("--compare", default="", help="今の公開物のフォルダ（版の名前以外の差を出す）")
    ap.add_argument("--compare-only", default="", help="合わせずに、このフォルダと --compare を比べるだけ")
    ap.add_argument("--report", default="", help="比べた結果を JSON で書く場所")
    ap.add_argument("--data-parts-only", action="store_true", help="データ側からは u/・data/・samples/・demo/ だけ使う（今の公開物を丸ごとデータ側に渡すとき）")
    a = ap.parse_args()
    if a.compare_only:
        if not a.compare:
            ap.error("--compare-only には --compare が要る")
        rep = compare(os.path.abspath(a.compare_only), os.path.abspath(a.compare))
    else:
        if not (a.app and a.data and a.out):
            ap.error("--app・--data・--out が要る")
        stamp = a.stamp or jst_now()
        if not re.fullmatch(r"\d{12}", stamp):
            ap.error("--stamp は12けたの数字")
        old, n = merge(os.path.abspath(a.app), os.path.abspath(a.data), a.out, stamp, a.data_parts_only)
        print(f"合わせた：{a.out}（版の名前 {old} → {stamp}・{n}か所）")
        rep = compare(os.path.abspath(a.out), os.path.abspath(a.compare)) if a.compare else None
    if rep is not None and a.report:
        json.dump(rep, open(a.report, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
