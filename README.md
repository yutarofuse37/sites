# sites

布施 祐大郎（Yutaro Fuse）の個人ホームページです。

- **公開URL:** https://yutarofuse37.github.io/sites/
- **English:** https://yutarofuse37.github.io/sites/en/
- **編集画面:** https://yutarofuse37.github.io/sites/admin/

## 編集のしかた

### 初回のみ

1. [Fine-grained token 作成](https://github.com/settings/personal-access-tokens/new)
   - Repository: `yutarofuse37/sites`
   - Contents: **Read and write**
2. [編集画面](https://yutarofuse37.github.io/sites/admin/) にトークンを貼ってログイン

### 普段の更新

1. [編集画面](https://yutarofuse37.github.io/sites/admin/) を開く（ログイン済みのブラウザなら再入力不要）
2. プロフィール、学歴、経歴、論文・発表、Private のタブから追加・編集する。Home の日英切替も編集内容を保持したまま行えます。
3. 「全ての変更を保存」を押す。変更されたデータだけが GitHub に保存され、GitHub Pages のビルド後に公開サイトへ反映されます。

### 自動更新候補

GitHub Actions は毎朝6時17分ごろ（日本時間）に公開情報を取得し、**掲載前の候補**を作成します。

- 研究業績: researchmap の公開論文・発表、および登録済み ORCID と照合できる Crossref の論文情報
- Private: 自分の公開 GitHub リポジトリの名称・説明・リンク
- Private: 科学大サッカー部公式 YouTube や公式サイトの動画・投稿で、担当者として掲載されている制作物
- Private: 公開試合結果に布施祐大郎の氏名と審判担当が明記されている公式戦の審判実績

編集画面の「自動更新候補」で内容と取得元を確認し、掲載したい項目を選択してまとめて下書きに追加します。必要に応じて日英の文面を編集してから「全ての変更を保存」を押してください。候補の取得自体は公開ページを変更しません。

候補は `content-candidates` ブランチ上の `automation/candidates.json` に保存されます。即時取得したい場合は GitHub の Actions から **Collect content candidates** を手動実行できます。取得元にエラーがあった場合は候補画面に表示します。

Google Calendar から確認した活動は、公開データと分けてローカルの `automation/activity-candidates.json` に記録します。Codex のローカル定期実行（毎週月曜の朝）で、公開情報と活動候補を更新します。審判実績の候補は氏名を照合した公開試合結果から収集します。このファイルには掲載候補の要約のみを入れ、GitHub へ自動送信しません。ローカル編集画面で確認するか、公開後の編集画面で活動候補ファイルを読み込んで個別に採用できます。

ローカルで候補を取得するコマンド:

```bash
node scripts/collect-content.cjs
```

サッカー部公式YouTubeの過去の公開動画も調べる場合は `node scripts/collect-content.cjs --backfill-soccer` を実行します。GitHub Actions の初回実行でも過去動画を照合し、その後は候補を保持しながら新着を確認します。過去動画の照合で取得できなかった項目は次回再確認します。

Papers/Talks は `data/papers.json` にまとめて登録します（1回の編集で日英両方に反映）。
各業績に英語欄・日本語欄を持てます。会場・会議 HP の URL、スライド URL、DOI などの追加リンク（`表示名|URL`）もここで設定できます。
所属の研究室名は `lab_name` / `lab_url` で自己紹介文中をリンク化します。
指導教員は各学歴エントリの `advisors` に登録し、清水先生のページと同様に「指導教員: 氏名」と表示します。
リンクマップ（researchmap / Google Scholar / ORCID など）は `links` に `表示名|URL` で登録します。
顔写真は `profile.photo`（`assets/uploads/` 配下や外部URL）、URLの「37」注記は `profile.url_note` です。

### Private の更新

Private タブでは研究以外の活動、制作物、アプリなどを紹介できます。カテゴリと年を自動的に分類し、同じカテゴリ内では日付の新しい順に表示します。動画はサムネイル付きギャラリー、審判実績や記事はコンパクトな一覧で表示します。紹介文、タイトル、カテゴリ、説明文を日英で登録でき、公開日または実施日と詳細リンクを設定できます。画像は URL を入力するか、5 MB 以内の画像ファイルを選択して登録します。データは日英共通の `data/private.json` で管理します。

通常のナビゲーションでは Private タブを隠しています。Home の背番号の説明にある「37」から Private を開けます。ページ上で `3`、`7` の順に入力するか、フッターの名前「Yutaro Fuse」を3回続けてクリック・タップすると、そのページでタブが現れます。別のページへ移動すると表示は解除されます。

Private は URL を知っていれば閲覧できる公開ページです。日英とも検索インデックス除外のメタタグ（`noindex,nofollow,noimageindex`）を指定し、サイトマップから除外しています。公開ビルドではポートフォリオの JSON は配信せず、プリレンダーした HTML を表示します。公開してよい情報を登録してください。

## ページ

- `index.html` / `en/index.html` — Home（写真枠・研究室リンク・リンクマップ・学歴下の指導教員）
- `papers.html` / `en/papers.html` — Papers/Talks（スライドリンク付き）
- `private.html` / `en/private.html` — Private（研究以外のポートフォリオ）
- `admin/` — 編集画面
- `data/site.json` / `data/site.en.json` — プロフィール・リンクマップ・学歴（指導教員含む）・経歴
- `data/papers.json` — Papers/Talks（日英共通・スライド含む）
- `data/private.json` — Private の紹介文・活動・制作物（日英共通）
- `assets/uploads/` — 写真などのアップロード先

## 検索エンジンに載せる（クロール）

Home・Papers/Talks はインデックス可能です。`admin/` と Private は `noindex` を指定しています。
**新しい個人サイトは、設定だけではすぐ検索に出ません。** Google に「登録して」と伝える必要があります。

### いまやること（Search Console）

1. [Google Search Console](https://search.google.com/search-console) を開く
2. プロパティ追加（URL プレフィックス）: `https://yutarofuse37.github.io/sites/`
3. 所有権確認（`googlefa359d70c6b997ed.html` は配置済み）
4. 左メニュー「サイトマップ」→ `sitemap.xml` を送信  
   （フルURL: `https://yutarofuse37.github.io/sites/sitemap.xml`）
5. 「URL 検査」で次を1つずつ開き、「インデックス登録をリクエスト」
   - `https://yutarofuse37.github.io/sites/`
   - `https://yutarofuse37.github.io/sites/papers.html`
6. 反映まで数日〜数週間かかることがあります。`site:yutarofuse37.github.io/sites` で確認できます。

### 「クロール済み - インデックス未登録」のとき

これはブロックではなく、Google が一度読んだうえで「今は載せない」と判断した状態です。

1. URL 検査 → **ライブテスト** → 「テスト済みのページを表示」で、本文（氏名・自己紹介・論文一覧）が見えるか確認
2. 見えれば「インデックス登録をリクエスト」を再度実行
3. researchmap / Google Scholar / ORCID など外部プロフィールから、このサイトへリンクがあると強い
4. 数日待っても変わらなければ、もう一度ライブテストしてから再リクエスト

### サイト側で入れてある対策

- `robots.txt` / `sitemap.xml`（`lastmod` 付き）
- canonical・hreflang・Person JSON-LD・og:image
- **ビルド時プリレンダー**（HTML に本文を埋め込み）
- **JS 起動時にプリレンダー本文を消さない**（「読み込み中…」で空にしない）

補足: GitHub Pages のプロジェクトサイトでは、ホスト直下の `robots.txt`（`https://yutarofuse37.github.io/robots.txt`）が優先されます。未設置（404）ならデフォルトでクロール可です。

## ローカルで確認

```bash
python3 scripts/dev-server.py --port 8080
```

ローカル専用サーバーで `/admin/` を開くと、トークンを使わず編集し、JSON と画像の変更を直接ローカルに保存できます。保存した内容はローカルサイトで確認できます。
