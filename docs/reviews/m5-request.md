# M5（途中保存、オフライン、配信用ビルド）レビュー依頼（Claude Code → Codex）

比較元は `4368fdd`、変更は未コミット。条件は [milestones.md](../milestones.md) のM5、決まったルールは [game.md](../game.md) の「M5のルール」。公開と、公開用の自動処理（GitHub Actions）は含めていない。

## 変更

| ファイル | 目的 |
|---|---|
| `src/core/savedRun.ts`（新規） | 途中の状態と保存する形の変換、復元時の検証 |
| `src/core/session.ts`、`game.ts` | `savedRun`、`GameSession.resume`、`canPlace` |
| `src/ui/savedRuns.ts`、`runDatabase.ts`（新規） | 書く時機と順番、IndexedDBの読み書き |
| `src/ui/savedStage.ts` | 途中から続けるときの周の扱い（`resume`） |
| `src/main.ts`、`src/ui/panel.ts`、`messages.ts` | 起動の順番と、再開、失敗の案内 |
| `src/style.css`、`index.html` | 起動の準備中は画面を隠す。マニフェストとアイコンの指定 |
| `pwa/sw.js`、`scripts/build-sw.mjs`（新規）、`vite.config.ts`、`package.json` | サービスワーカーとその生成、相対パスのビルド |
| `public/`、`pwa/icon.html`（新規） | マニフェスト、アイコンと、その元の絵 |
| `tests/savedRun.test.ts`、`serviceWorker.test.ts`（新規） | 17件 |

依存パッケージは増やしていない。既存のテストは変えていない。

## 結果

`npm run typecheck`、`npm test`（19ファイル、470件）、`npm run build` が成功（Node.js 20.20.2）。JSの大きさの警告は前と同じ。

本番ビルドを `/maze-fortress/` の下に置き、localhostで配信して確認した。

| 確認 | 環境 | 結果 |
|---|---|---|
| 8ファイルすべての控え | iOSシミュレーターのSafari（iPhone 18 Pro、iOS 27.3） | 成功 |
| 建設してサーバーを止め、再読み込み | 同上 | 配置も含めて再開 |
| 別の版を配信し、2回再読み込み | 同上 | 2回目から新しい版、配置は維持 |
| ホーム画面に追加し、サーバーを止め、アプリを終了して起動 | 同上 | 全画面で起動し、配置も再開 |
| 建設中、防衛中、報酬選びでの開き直し | Mac上のアプリ内ブラウザ（390×844） | 仕様どおり |

シミュレーターで、起動の準備中に全場面のボタンが重なって見えるのを見つけて直した。

## 仕様上の判断

- 防衛中に閉じると出撃前に戻るので、負けそうなときに閉じればWaveをやり直せる。防ぐには戦闘中の状態も残す必要があり、milestones.mdの「Wave間の保存」の範囲を超えるため、許している
- 決着の直後、消し終える前に閉じると、最後のWaveの前から再開することがある。記録と進んだステージは先に同期で書くので失われない
- 控えを先に使うので、新しい版は次に開いたときに替わる

## 重点的に見てほしい点

1. 保存と復元で、資金、手持ち、報酬が増減する操作の順番がないか
2. IndexedDBの失敗、応答なし、つなぎ直しで、古い状態が新しい状態を上書きしないか
3. `SavedStage.resume` の周の扱い。クリア後にやり直した庭から再開したとき
4. サービスワーカーの更新中に開いた場合と、同じ配信元のほかのページへの影響

未検証：iPhone実機、GitHub Pages上での動作、Android、容量不足、長く裏に置いた後のIndexedDBの再接続。アプリ内ブラウザはサービスワーカーの取得を止めるので、オフラインの確認には使えない。
