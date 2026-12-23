# beta（shuheiy-lang/cheers-go-beta）側に置くもの（下書き・まだ送っていない）

GitHub への移行の第1段（docs/gh-publish-1202.md）。ここにあるファイルは cheers-go のリポの中に置いてあるだけで、beta には送っていない。

## 枝の分け方（案）

| 枝 | 中身 | 誰が書く |
|---|---|---|
| `app` | アプリ本体（`build_site.py --app-only` の書き出し）。毎回まっさらな1コミット | cheers-go の Actions（`.github/workflows/app-publish.yml`） |
| `data` | データだけ（`publish.py --data-only` の書き出し：`u/`・`data/`・`samples/`・`demo/`）。毎回まっさらな1コミット | Mac mini の daily（第2段で足す） |
| `ops` | この `publish-merge.yml` と `tools/merge_publish.py` の写し。既定の枝にする | 人の手（SHUHEY さんの OK のあと） |
| `main` | 今の公開物（Pages の Source）。移行が終わるまでは今の daily がこれまでどおり force push | 今の daily |

`main` は今の daily が毎回まっさらにするので、workflow を `main` に置くと消える。だから workflow は `ops` 枝に置く。

## 置き方（SHUHEY さんの OK のあと）

1. beta に `ops` 枝を作って、`deploy/beta/.github/workflows/publish-merge.yml` を `.github/workflows/` に、`tools/merge_publish.py` を `tools/` に置く
2. beta の Settings > General で既定の枝を `ops` に（Pages の Source は `main` のまま＝今の公開は変わらない）
3. Actions タブから publish-merge を手で動かす（mode=compare）。`report.json` に「版の名前以外の差」が出る。0 なら合体の形は今の公開物と同じ
4. 差が 0 で何日か続いたら、Pages の Source を「GitHub Actions」にして deploy ジョブを有効にする（ここが本番の切り替え）

## 公開したあとの動作確認（2026-12-24・Cheers GO!-035）

- `publish-merge.yml` の最後の `verify` が、公開のたびに `verify-live.yml` を呼び、`tools/verify_live.mjs` で本番のページと中継を確かめる
- `ops` に置く物：`.github/workflows/publish-merge.yml`・`.github/workflows/verify-live.yml`（ここの写し）、`tools/verify_live.mjs`・`tools/merge_publish.py`（cheers-go の `tools/` の写し）。元は cheers-go。直したら `ops` へも PR で写す
- 使い方・見ている所と見ていない所：`.claude/skills/verify/SKILL.md`
