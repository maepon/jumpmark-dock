# 作業引き継ぎ記録 - 2026-12-05 更新

作業を始める前に読む、いまの状況のまとめ。過去の経緯は `CHANGELOG.md` と git の履歴にある。

## 現在の状況

- **公開中のバージョン**: v2.5.0（Chrome ウェブストアで公開。ストアの更新日は 2026-10-15。タグ `v2.5.0`、GitHub Release「Jumpmark Dock v2.5.0」）
  - #37 段階 1: 詰めた保存形式（バケットの項目に `"f": 1`）を読めるようにした。書き込みは今の形のままで、保存されるデータは変わらない。印の無い項目に詰めたエントリがあるバケットは、書き込みのときに今の形で書き直す。Chrome での確認（v2.4.x のデータが入った状態で更新しても、表示・保存・編集・削除・双方向リンクが今までどおり動くこと）は PR #73 のマージ前に済ませた
  - リリース用のワークフローの重複（`build.yml`）を削除した
  - その前の v2.4.2（2026-10-07 公開）で、使っていなかった `host_permissions`（`<all_urls>`）を削除した（#64）。プライバシーポリシーは `docs/privacy-policy.md`（#64、#65 で更新）
- **次のバージョンに入る変更**（`CHANGELOG.md` の `[Unreleased]`）
  - #76（#37 段階 2）: 詰めた形で書き込むようにした。最初の書き込みで、印の無い項目にエントリがあるバケットをすべて詰めた形に書き直す（変わったバケットと同じ 1 回の `set`）。`"f": 1` の項目の中でも自分の `id` を持つエントリは今の形として読む。削除跡・`jm:meta`・旧形式の `jumpmarks` 項目は今までどおり。自動更新されずに残った v2.5.0 の端末は、詰めた形で上限近くまで入ると保存・編集・削除ができなくなる場合があり、v2.4.x の端末は詰めた形の Jumpmark を正しく扱えない（どちらもデータは消えず、更新すれば直る。README と `CHANGELOG.md` に記載）。PR #79 で入れた
  - Chrome での確認は PR #79 のマージ前に済ませた。前から Jumpmark が入っていた開発用の拡張機能（パッケージ化されていないもの）を新しい版に切り替え、67 件の確認用データ（双方向リンクの対、既定のアイコン・アイコンなし、ワイルドカード、日本語のタイトル、1 つの作成元に 60 件）をインポートした。インポート前からあったバケットも含め、全バケットの項目が最初の書き込みで `f: 1` になり、60 件の作成元のバケットは、v2.5.0 の形なら 3 項目になるところが 2 項目に収まった。編集・削除の後も `f: 1` のままで、`n` と `r` はそろっていた。全件の表示、双方向リンク、バッジ、ワイルドカードも今までどおり動いた。旧形式の `jumpmarks` 項目と `jm:meta`（`v: 2`）は変わらなかった
- **未着手の Issue**
  - #78: 旧形式の `jumpmarks` 項目の削除。v2.3.0 以前の端末との互換を切る別の判断なので、#76 から分けた。着手の条件（#76 のマージ）は満たした

## v2.4.0 で入ったもの（以降の作業の前提）

- 保存先を `chrome.storage.sync` の 64 個のバケットに分け、使える容量を約 8KB から約 100KB に広げた（#30）。仕組みは `CLAUDE.md` の「Storage Schema」と README の「データ構造」を参照
- v2.3.0 以前の形式の `jumpmarks` 項目は、旧バージョンとの互換のため残している（書き換えも削除もしない）。読み込んだ id は `jm:meta` に記録する
- `chrome.storage` へのアクセスは `shared.js` の入口（`readJumpmarksStore` / `writeJumpmarksStore` / `onJumpmarksChanged`）に限る。保存の形を変えるときは、この内側だけで変換する

## リリースの流れ

1. `manifest.json` の `version` と `CHANGELOG.md` を更新する（`package.json` の `version` は拡張機能のバージョンではない）
2. `v<バージョン>` のタグを push すると、`.github/workflows/package.yml` がストア提出用の zip（`jumpmark-dock-v<バージョン>.zip`）を作り、GitHub Release を作る（タグで動くワークフローはこれだけ）
3. zip を Chrome ウェブストアに提出する。説明文を変えるときは、プレーンテキストの `docs/chrome-store-listing.{ja,en}.txt` を貼る（Markdown は解釈されない）
4. 公開されたら、この文書の「現在の状況」を更新する

## 開発の進め方

- **確認**: `npm test`（`shared.js` のロジックの smoke test）と `npm run format:check`。CI（`.github/workflows/ci.yml`）でも同じものが動く
- **AI による自動化（`ai-flow/`）**: Issue から指示書・実装・レビュー・PR までを Claude Code で進める仕組み（`make spec ISSUE=n` → `make impl ISSUE=n`）。いまは maepon/issue-to-pr-flow v0.12.0 を取り込んでいる
  - `ai-flow/` の中は編集しない。直すときは issue-to-pr-flow で PR を出してタグを付け、そのタグを `git subtree merge` で取り込む（手順は `CLAUDE.md` の「AI-Assisted Development Flow」）
  - 案件ごとの設定はルートの `.ai-flow/`。通知などの個人の設定は `ai-flow/.env`（git の管理外）
- `master` は署名付きコミットが必須で、変更は PR を通して入れる
