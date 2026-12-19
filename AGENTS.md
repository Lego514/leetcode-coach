# AGENTS.md：給 AI 協作者的交接說明

這份給在這個 repo 工作的 AI（Codex、Claude Code 等）看。先讀完再動手；做了跟這裡衝突的改動，順便更新這份。

## 這是什麼

**刷題教練（LeetCode Coach）**：幫忙準備美國軟體工程師面試的 PWA。題目還是在 LeetCode 上寫，這個 App 決定今天練哪幾題、用 FSRS 排複習、記筆記和解題步驟、計時模擬面試、用英文講解並拿 AI 回饋、行為面試的故事庫、微複習卡片、白板。

- 線上：https://coach.legoli.dev（自己的網域 legoli.dev，2026-11-19 在 Cloudflare 買的；網頁在 Cloudflare，不會睡；`/api` 轉給 Render）。https://leetcode-coach.ray1998514.workers.dev 也是同一個 Worker。舊網址 https://leetcode-coach-f6q7.onrender.com 照樣能用（Render 免費方案，閒置 15 分鐘會睡，第一次開要等 20 到 60 秒；上班時間有使用者設的外部 ping 讓它醒著，見待辦）
- Repo：https://github.com/Lego514/leetcode-coach（公開）
- 白板是另一個 repo：https://github.com/Lego514/dsa-whiteboard（本機 `C:\dev\dsa-whiteboard`），發佈在 npm，這裡用 `npm install dsa-whiteboard@X.Y.Z --save-exact` 裝固定的版本（以前從 GitHub 的 tag 裝，0.1.11 起改成 npm）
- 使用者：用 Python 刷題，這個 App 特別加強用英文講解解法。技術選擇要能寫進新鮮人的履歷。

## 跟使用者合作的方式

- **用繁體中文回覆。** 使用者用繁中下指令；程式碼的註解也是繁中，說明「為什麼」。
- **流程**：開分支做 → 自己驗證（測試、改到畫面就截圖）→ 用繁中報告做了什麼、怎麼驗證的 → **等使用者說「commit 並開 PR」才 commit、push、開 PR**。
  - 開了 PR 之後（2026-10-18 起使用者同意）：CI 失敗自己修到綠燈，CI 通過就自己合併，再把本機 main 拉到最新、刪掉分支。repo 開了 GitHub 的 auto-merge，main 規定 `check`、`e2e`、`docker` 都要通過才能合併：開 PR 後打開 auto-merge（`gh pr merge N --auto --merge`），綠燈就自動合併。Claude Code 另外開桌面版的自動修正。
  - 不要直接 push 到 main。
- **commit 訊息**：英文，第一行寫使用者看得到的改變（不寫 "feat:" 之類的前綴），內文寫為什麼和怎麼做。PR 描述分「What changes」和「Tests」兩段。
- 使用者看不到你的工具輸出，報告要自己說清楚：做了什麼、驗證結果（幾個測試過）、還沒驗證的部分、需要使用者做的事。

## 絕對不要做

- 不要 commit 或貼出任何秘密（API key、token、密碼、client secret）。秘密都由使用者自己設在 Render 或 GitHub。DSN、Account ID、公開網址這類不是秘密。
- 不要代使用者註冊帳號、登入、輸入密碼。需要外部服務（Sentry、GitHub OAuth App、Cloudflare…）時，寫好步驟請使用者做。
- 從這台電腦呼叫要付費的 API（Claude API）之前先問。
- 改 repo 設定、GitHub secrets/variables、Render 設定之前先問。

## 指令

需要 Node 24。開發不用另外裝資料庫（用 PGlite）。

```bash
npm install
npm run dev          # 網頁 http://localhost:5173 + API http://localhost:8787（Vite 把 /api 轉給 API）
npm test             # 前端單元測試，再跑後端（API、同步）測試
npm run typecheck    # 前端 tsc -b + 後端 tsc
npm run lint
npm run build:all    # 網頁到 dist/、API 到 server/dist/
npm run test:e2e     # 建置後跑 Playwright（只跑 Chromium）
npx playwright test  # 跑 Chromium 和 iPhone（WebKit）；要先 build:all
docker compose up --build   # 整套（網頁 + API + PostgreSQL）在 http://localhost:8080
```

## 架構地圖

```
src/                 React 19 + TypeScript 前端（PWA，hash 路由 #/…）
  store/             IndexedDB（Dexie）、所有寫入（actions.ts）、同步（sync.ts、tracking.ts）、帳號（cloud.ts）
  lib/               不含 React 的純邏輯：FSRS（srs.ts）、統計、卡片、衝刺計畫、錯誤追蹤…（大部分單元測試在這）
  pages/、components/ 畫面；components/board/ 把 dsa-whiteboard 接上存檔、同步、講解模式、共用
  data/              題庫、模式、提示、參考講解（explanations/ 延遲載入）、行為面試題
  i18n/messages/     介面文字，zh-TW.ts 和 en.ts 兩份
server/              Hono API（Node 24），esbuild 打包成 server/dist/index.js
  src/auth/          密碼登入、session、重設密碼、GitHub 登入（github.ts）
  src/push/          每日提醒（Web Push）：訂閱、POST /api/push/send-due（GitHub Actions 每小時呼叫）
  src/sync/          同步（通用的 records 表，last-write-wins by updatedAt）
  src/ai/            Claude 回饋（Opus 5.5，JSON schema 結構化輸出、每日額度）；提示詞在 shared/ai.ts
  migrations/        SQL migration，依檔名順序在啟動時套用；src/db/schema.ts 要跟著改
shared/              前後端共用：protocol.ts（zod schema、API 型別）、constants.ts、prompts.ts
e2e/                 Playwright；fake-github.mjs 是測試用的假 GitHub
```

## 一定要守的規則

- **所有本機寫入都經過 `src/store/actions.ts`**，並在同一個交易裡呼叫 `track()` 記進待上傳清單（outbox），登入後才同步得出去。
- **複習排程（progress）是從練習紀錄（attempts）算出來的，不同步**：改了 attempts 要 `rebuildProgress()`。排程在 FSRS-6 上多了這次的證據（`src/lib/srs.ts` 的 `evidenceWeight`）：寫題時間（`timeWeight`，花的時間 ÷ 題目的目標時間，超過就打折，兩倍以上 0.6）、提示看到第幾層（`HINT_LAYER_WEIGHT`）、卡在哪的種類（記憶類：沒思路、不會優化、寫不出來 × 0.75；執行類：語法／API、邏輯／邊界 × 0.9），相乘後乘在記得時穩定度長多少上；寫得不順（`isShaky`）就一週內確認（`CONFIRM_DAYS`），並記下 FSRS 本來會排的那天（`ReviewState.fsrsDue`）；同一天又做一次、看了解答或還不懂，隔天再看（`RELEARN_DAYS`，FSRS 同一天只小小調整穩定度，照它排會比看了提示還晚回來），一樣記下 `fsrsDue`；到那天以前畫面寫「該確認了」、不用紅字（`dueState`，在 `src/lib/stats.ts`），逾期的紅字只給記得的機率已經掉到目標以下的題。「為什麼隔幾天」裡提示那一行跟自己解出比（`hintVsSolo`），不寫乘在 Hard 上的倍數。很快解出（目標一半以內、沒提示、沒卡住）而且前後 3 天內講得清楚算 FSRS 的 Easy（`isEasy`）；講解紀錄從模擬面試算（`explanationMark`），所以重算排程的交易也要包含 `mocks`（`actions.ts` 的 `scheduleTables`），存或刪講解都會重算那一題。階段是學習中、複習中、記得住（30 天以上）、已熟練（還要最近一次講解講得清楚，`ProgressRecord.explained`），熟練度方格的四格跟階段一一對應，顏色不會隨時間掉；很久沒碰的題目在方格右上角加橘點（`fadeOf`，在 `src/lib/tree.ts`，門檻跟樹的黃葉、枯葉共用），題目列表的「記得 N%」小框只在快忘了（`fadeOf` 大於 0）才出現，用同樣的門檻上色；畫面上寫的 % 一律用 `recallPercent`（無條件捨去，數字才不會跟門檻對不上），模擬面試挑最不熟的題用 `strengthNow`（熟練度 × 現在還記得的機率）。權重列表在 `evidenceFactors`，「為什麼隔這幾天」的說明（`explainSchedule`，畫面在 `components/ScheduleWhy.tsx`）跟排程用同一份，改規則時兩邊一起變。重播時要給每題的目標時間（`practiceTargets`），會重算排程的交易要包含 `customProblems`。改了排程的算法，加一版 Dexie 的 upgrade 重算（見第 5 版和 `rebuildInUpgrade`）。
- **連續天數（含「保護」和補簽）的算法在 `shared/streak.ts`**，網頁和每日提醒共用：每天算「份數」（`dayPortions`：不同的題一題一份、卡片 5 張一份、開口練習一次一份，批次標記的舊題不算；網頁用 `practicePortions`，伺服器在 `server/src/push/routes.ts` 的 `portionsSince` 用 SQL 算同樣的數），漏掉的日子先用保護，用完了就在之後 3 天內拿多出來的一份補簽（`MAKE_UP_DAYS`，每 30 天最多 3 天），期限內還沒補的是 `pending`，連續天數先不斷；補簽和保護的日子都不算進天數。改規則時兩邊一起看；準備度、題型等級、征服、每週回顧在 `src/lib/motivation.ts`（征服是以前要幫忙、這次自己寫出來：複習頁只回想的紀錄帶 `recalled: true`，排程照算，但 `conquests` 跳過它和標記的題，慶祝看 `conqueredNow`；畫面上說一題練到哪只用三個詞：做過、會了＝`isReady`、已熟練＝階段，字在 i18n 的 `words`，每個數字旁邊都寫是哪一個；題型等級叫上手、開花，不要再用「會了」「熟練」），演算法樹的樹形、每題的樣子和生長階段（種子 → 發芽 → 小樹苗 → 小樹 → 大樹，看做過幾題）在 `src/lib/tree.ts`（畫圖在 `components/AlgorithmTree.tsx`，地面、橡實、樹幹這些插畫零件在 `components/TreeArt.tsx`，顏色是 `styles.css` 的 `--wood`、`--canopy` 等變數，深色模式另有一組），都從練習紀錄算出來，不另外存。陪刷題的卡皮巴拉（長大的階段、頭上的收藏和收集條件）在 `src/lib/companion.ts`，也是從紀錄算出來：收集條件只用不會變少的數字（最長連續天數、征服數、做過的題數），標記以前刷過的題不算；只存戴哪一個和慶祝過哪些（`src/store/companion.ts`，localStorage）。畫在 `components/Capybara.tsx`（頭和身體是同一塊、粗外框；今天卡上的動作由 `companionPose` 決定：還沒練習躺床、還沒做完用電腦、做完了喝珍奶或泡溫泉），`components/Companion.tsx` 放今天卡（寬的畫面在右上角，對話框裡先只有一句鼓勵的話，按「小知識」才打開一則小知識和下一個頭飾）、進度頁和慶祝訊息。進度頁的講解能力（每次講解的分數、五個重點、追問）在 `src/lib/explainProgress.ts`，從模擬面試的紀錄算出來：有 AI 評分用 AI 的分數，沒有就用自己勾的重點。講解練習可以用打字（`MockRecord.typed`）：送 AI 時帶 `typed`，提示詞（`buildUserMessage`、`chatPrompts.ts`）說明不是語音辨識；打字的講解照樣算五個重點、Easy 和「已熟練」，但不算「講得很順」的次數。講完的檢討頁是 `components/MockReview.tsx`：計時時勾的重點在這裡還能改，評分和儲存在 `.mock-review-side`（寬的畫面 sticky，手機放最前面）；AI 不能用的原因由 `useAiGate`（`components/useAiGate.tsx`）決定（沒登入時讀不用登入的 `GET /api/ai/open-to`：開給所有帳號才寫「登入後就能用」），檢討頁的回饋和追問只寫一次。複習頁的「現在講一次」連到 `/mock?problem=N&kind=explain&from=review`，存好會回複習頁；今天頁的「講一次就已熟練」（`oneExplanationAway`，在 `src/lib/motivation.ts`：記得住、還沒到期、今天還沒講過，最多 3 題，不算進今天的目標）用 `from=today`，存好回今天頁（`MockPage.tsx` 的 `RETURN_PAGES`）。今天頁的「下一步」是 `nextStep`（`src/lib/motivation.ts`）：先複習到期的、再做第一題新題、再一回合卡片，都做完就不顯示；登入／提醒的提示放在今天的目標下面，手機第一屏才看得到下一步（`e2e/today.spec.ts` 檢查）。還沒真的練過一題時（`firstRun`：沒有 `practiceAttempts`，只標記了以前刷過的也算）最上面是歡迎卡的三個步驟（`components/WelcomeCard.tsx`）和新題；從歡迎卡去標記是 `/problems?mark=1&from=today`，標記列的按鈕變成「回今天」，標記過第二步打勾。該複習的題目和登入／提醒的提示等有了排程（`progress.size > 0`，標記的也算）才出現，所以 e2e 要看這些提示時先用 `e2e/record.ts` 的 `logFirstNewProblem` 記一題；`firstRun` 時目標卡（`TodayCard` 的 `firstRun`）只留小框、樹和卡皮巴拉。「該複習的題目」沒有到期的題就不放；手機上只列前 3 題（`.due-rows`，`PHONE_DUE_ROWS`），藏起來的列不在無障礙樹裡，e2e 要數全部用 `.due-rows > li`。今天的計畫（要複習的題、每天的複習上限、新題、衝刺、自動調整難度）在 `buildDailyPlan`（`src/lib/dailyPlan.ts`，純函式），網頁用 `useDailyPlan`（`src/store/dailyPlan.ts`），今天頁、複習頁做完的「下一步」（`NextStepLink`）和個人 API 都用它，說的題目才一樣。題目列的按鈕用 `RowActions`（`components/ProblemRow.tsx`）：「計時做」和「已寫完」，到期的複習題是「複習」，連到 `/review?problem=N`。模擬面試頁記住上次選的類型、要不要逐字稿和用說的還是打字（`src/store/mockPrefs.ts`，localStorage；`ExplainHow` 跟行為面試的練習共用）；還沒選過類型時，做過題就預設講解練習，一題都沒做過才是完整模擬（`MockPage` 讀到紀錄才放 `MockSetup`，傳 `defaultKind`）；打字講解的輸入框空的時候有「填入講解架構」（手機上鍵盤會擋住下面的架構）；設定摘要裡的「沒有 AI 回饋」是灰字（`.summary-aside`），不做成小籤；打字講解時右欄放五句的架構、不放「邊想邊說」；摘要沒有逐字稿時標「沒有 AI 回饋」；摘要的小圖示在 `components/SetupIcons.tsx`。設定（`components/MockSetup.tsx`）只有一行摘要和「開始計時」，其他欄位收在「調整」裡，e2e 要改欄位先按「Adjust」；連結寫了 `kind` 或 `problem` 就照連結（題目頁的「模擬面試」沒寫 `kind`，是完整模擬）。設定頁的「自己的 AI 金鑰」（`components/OwnAiSettings.tsx`）放在外觀後面，平常收成一行（有沒有設定），按「設定」／「更改」才攤開，連到 `#own-ai` 時直接打開，e2e 要填欄位先按「Set up」或「Change」。設定頁的刷題計畫（`components/PlanSettings.tsx`）上面只放清單、每天新題數、目標日期，其他的收在「進階」，旁邊一行是目前設定的摘要，e2e 要改那些先用 `e2e/settings.ts` 的 `openAdvancedSettings`；說明用 `components/Hint.tsx`，只放第一句（`splitHint`，`src/lib/hint.ts`），其他的收在 ⓘ。別頁連到設定的欄位寫 `/settings#欄位的 id`（`#plan`、`#daily-new`、`#target-date`），路由捲過去、`useFocusFromLink` 把游標放上去。進度頁的順序：總覽 → 演算法樹 → 講解能力 → 準備度 → 卡在哪 → 各題型（`components/PatternSheet.tsx`，題型的等級和每一題的方格在同一列；最弱題型的建議是按鈕，連到 `/mock?kind=explain&source=weak&pattern=…`，`MockSetup` 讀 `source`、`pattern`）→ 每週回顧、每週次數、熱度圖（預設收起來，`Sheet` 的 `fold`：標題是開關，收起來不畫內容）→ 卡皮巴拉；標題下的小籤連到 `#卡片的 id`，指到收起來的卡片會打開那張。e2e 要看收起來的卡片先按它的標題。行為面試的練習頁讀 `?question=`、`?story=&theme=`（常見題目的「練這題」、故事頁的「用這個故事練」）；設定跟模擬面試一樣是摘要加「調整」（e2e 要改錄音、逐字稿先按「Adjust」），可以打字回答（`RehearsalRecord.typed`，五分鐘，送 AI 帶 `typed`，提示詞用 `TYPED_ANSWER_NOTE`；不算語速和贅字），回答時放 STAR 四段（`StarScaffold`），離開前用 `LeaveGuard` 確認。計時的時候（練習頁的 `.practice-dock`、模擬面試和行為面試的 `.mock-running`）手機上收起分頁列，改用 `.practice-leave` 的「離開」。練習頁的工具列在大計時器看得到時不寫時間（`useInView`，`components/useInView.ts`），按了「寫完了」大計時器收起來。常見題目照主題收在 `<details>` 裡。
- **演算法樹的美術**：做到的東西上色（光從左上方來，右下是陰影），還沒做到的是藍色虛線的藍圖；熟練度方格「還沒做」的那格也是（熱度圖的空格是沒練習的日子，不是藍圖）；題目列（`ProblemRow`）裡還沒做的題不畫方格、只留空位（`.row-slot`，新手會去點虛線方格），批次標記時勾選框放在那個位置（`lead`），還沒勾題時標記列只有一行。同一個東西到處用同一個元件：果實、花、小芽、葉子、各階段的小樹都在 `TreeArt.tsx`，樹上、圖例、慶祝訊息（`toast` 的第三個參數）、各題型的等級共用。空白和做完的時候的小插畫（澆水壺、卡片、筆記本、白板、問號路標、同步）在 `components/SpotArt.tsx`，用同一套顏色；只放在「還沒有東西」和「做完了」的地方，其他畫面保持安靜。深色模式的開關（`components/ThemeToggle.tsx`）是會滑動的開關，上面的太陽、月亮是 11×11 的點（`src/lib/pixelIcon.ts`），切換時點飛成另一個形狀；換外觀一律經過 `setTheme`，它用 View Transitions 讓整個畫面淡入淡出（`fadeTheme`，要求減少動態效果時直接換），開關自己有 `view-transition-class: theme-toggle`，不跟著淡化。App 的圖示可以在設定換（方格、方格樹、小芽、橡實；`src/lib/logo.ts`，跟深色模式一樣存在 localStorage），換的是側邊欄和分頁的小圖示；加到手機桌面的圖示（`public/pwa-*.png`）安裝時就固定，一直是方格。卡皮巴拉的 `.capy-ol`、`.capy-ln` 只給沒寫 `stroke`、`stroke-width` 的元素預設的深色粗外框：CSS 會蓋過 SVG 元素上的屬性，要別的顏色或粗細就直接寫在元素上。
- **個人 API（`/api/v1`，說明在 `docs/api.md`）**：給使用者自己的程式（例如桌面 To-Do）用金鑰讀刷題進度，只能讀。程式在 `server/src/personalApi/`，回應格式的 zod schema 在 `shared/personalApi.ts`。伺服器直接打包 `src/lib/dailyPlan.ts`、`src/lib/activity.ts` 算今天的計畫和今天練了什麼，跟網頁同一份；這兩個檔案和它們 import 的東西不能碰 React、Dexie、`src/store/db.ts` 的執行期程式（`server/test/planImports.test.ts` 檢查），型別可以。金鑰只存 SHA-256、只顯示一次、有 scope 和到期日、重設密碼時全部作廢；`/api/v1` 只看 `Authorization: Bearer`、不看 cookie、不開 CORS。回應不放筆記、逐字稿、AI 回饋、`stuckNote`、email。改了回應就跑 `UPDATE_API_EXAMPLES=1` 重新產生 `docs/api-examples/`（`server/test/apiExamples.test.ts`，沒更新會失敗），`scripts/fake-personal-api.mjs`（給桌面端測試的假伺服器，port 4330）讀那些檔案，`server/test/fakePersonalApi.test.ts` 檢查它跟正式的格式一樣。帳號頁的金鑰管理在 `components/ApiKeys.tsx`（登入才出現）。桌面 To-Do 那邊由 Codex 在別的 repo 做，這裡只管 API。
- **AI 的提示詞、輸出 schema、整理輸出的函式在 `shared/ai.ts`**：伺服器（`server/src/ai/feedback.ts`）和使用者自己的金鑰（`src/lib/llm.ts`，瀏覽器直接呼叫 Anthropic、OpenAI、OpenRouter）共用同一份，改評分標準只改一個地方。
- **使用者自己的 AI 金鑰只存在 localStorage（`src/store/ownAi.ts`）**：刻意不經過 `actions.ts`、不進同步的待上傳清單，永遠不送到我們的伺服器。測試裡用 `page.route` 攔下 AI 的網址，不要真的呼叫。
- **網頁的 CSP 和安全標頭**：CSP 在 `src/lib/csp.ts`，建置時放進 `index.html` 的 `<meta>`（`vite.config.ts`，只有正式建置），Cloudflare 和 Node 送的是同一份；`script-src` 只有 `'self'` 和 Cloudflare 流量統計的程式（Cloudflare 送網頁時自動加的，`ANALYTICS_SCRIPT_ORIGIN`；隱私說明有寫），不能有 inline script、不能 eval（zod 用 `jitless`，`src/lib/zodConfig.ts`）。瀏覽器要連新的網址（新的 AI 服務、新的外部服務）就加進 `connectSources`。`frame-ancestors` 和其他標頭在 `shared/securityHeaders.ts`，`public/_headers` 要寫一樣的（`server/test/securityHeaders.test.ts` 檢查）。`e2e/security.spec.ts` 逛過每一頁，有違規就失敗。
- **卡在哪的代號**：記錄時的選項是 `STUCK_REASONS`（`shared/constants.ts`）；舊紀錄還有 `edge`、`bug`、`time`（`LEGACY_STUCK_REASONS`），同步的 schema 兩種都收。顯示和統計用 `stuckKinds`（`src/lib/stuck.ts`）把 `edge`、`bug` 換成 `logic`；`time` 沒有選項了但保留，改紀錄時 `toggleStuck` 不會清掉它。不要改寫已經存的紀錄。
- **新題的順序**（設定的 `newOrder`）：照模式（NeetCode 的路線圖，`roadmapCompare`，`problemsInList` 回傳的就是這個順序）或 Grind 建議的順序（`inNewOrder`，照 `lists.ts` 裡 Grind 169 的題號順序，是 Grind 網站 26 週、40 小時列出的順序；不在 Grind 169 的題排最後）。Grind 的順序不是照出題頻率：簡單、基礎的在前，Hard 和 Premium 往後，模式輪著出（作者的 FAQ），畫面上不要寫成「常考」。沒選過時 Grind 169 照 Grind 的順序、其他照模式（`newOrderOf`）。今天頁和衝刺計畫用這個順序；照 Grind 的順序時「穿插」不另外挑別的模式（`PickInput.grindOrder`），常卡住的模式照樣補一題。Grind 169 的題號順序有意義，不要重排。
- **介面文字只放在 `src/i18n/messages/{zh-TW,en}.ts`**：兩份的 key 要一樣（有測試檢查），其他檔案裡出現中文字會讓測試失敗。同一件事一個名字：pattern 在中文畫面一律叫「題型」（不寫「模式」「模板卡」；白板的「講解模式」、深色模式不是 pattern），寫得不順、提早回來的複習叫「該確認了」，提示區「卡在哪一步」的按鈕用步驟條的短名稱（`solving.stepShort`）。
- **畫面上少放字**（使用者說字多就不想看）：卡片（`Sheet`）的 `note` 只放一直要看的短字（數字、狀態），說明放 `info`，收在標題旁的 ⓘ；頁面標題（`PageHead`）的 `lede` 一句短的，其他放 `info`；圖例用 `LegendFold`（`MasteryLegend` 已經收好），按「圖例」才打開。都在 `components/ui.tsx`，沒有標題的地方用 `useInfoToggle`（進度頁總覽的做過／會了／已熟練、示範橫幅）。題目列（`ProblemRow`）只寫難度、題型、到期（逾期幾天；在「該複習的題目」裡今天到期的不寫）、快忘了才寫記得幾 %、「重寫」，上次的結果在方格的說明和「重寫」的 title 裡；今天的目標卡打卡了、還沒做完時標題旁不寫字，卡皮巴拉只說一句，小知識和下一個頭飾收在「小知識」。題目頁只有「開始練習」一個主要的按鈕，不計時記錄、模擬面試、講解、白板收在「⋯」（`components/MoreMenu.tsx`）；筆記的欄位一直都在，可以直接打字（使用者試過把空的收成「＋」，覺得多按一下不方便）；複習排程放演算法樹上的樣子和下次複習、現在還記得、上次結果三行，狀態、記憶、做過幾次收在「詳細」；複習頁的「這題要重寫」是三格小圖（`RewriteSteps`），不寫一段說明。e2e 要看說明或圖例先按「More about this」或「Legend」，要用題目頁「⋯」裡的動作先 `openMoreActions`（都在 `e2e/info.ts`）。提示訊息（`components/toast.tsx`）畫面上一次只有一張：1.5 秒內接連出來的合成一張（慶祝的行排前面），換頁時收掉上一頁留下的（`Layout` 呼叫 `useDismissStaleToast`），手機上放在畫面上方、點得穿（`pointer-events: none`），不會擋住按鈕；e2e 看訊息用 `.toast`（`getByRole('status')` 會對到不只一個）。
- **改資料格式**：先改 `shared/protocol.ts` 的 zod schema；資料庫要加 `server/migrations/000N_*.sql` 並同步改 `server/src/db/schema.ts`；server 測試裡的 migration 清單（`server/test/infra.test.ts`）也要加。`docs/architecture.md` 的 Data model 一節有兩張 Mermaid ER 圖（伺服器的資料表、瀏覽器的每種紀錄），加了資料表或集合要一起改。
- **新的環境變數**：`server/src/env.ts`、`render.yaml`、`server/.env.example`、`docs/deploying.md`（中文的 `docs/deploying.zh-TW.md`）都要加。
- **示範資料**（`src/store/demo.ts`）：清除是清空整個瀏覽器的資料，所以只有除了設定以外什麼紀錄都沒有時才能載入（`canTryDemo`，筆記、故事、白板都算）；載入前的設定收在 localStorage，清除時放回去並記進待上傳清單。內容在 `src/lib/demo.ts`：六週的練習、講解練習、微複習，加上三個行為面試故事、兩次用這些故事練習講一題（一次有 AI 回饋）和兩題的白板（1、11；不要用 3，README 的白板截圖在那一題上放模板）。
- **畫面上的「今天」一律用 `useToday()`**（`src/store/queries.ts`）：整個 App 共用一個日期，午夜那一刻、回到前景時一起換；不要在畫面裡直接呼叫 `today()` 或 `new Date()` 判斷是不是今天（存檔當下的時間戳除外）。
- **Dexie 不要用會開 key cursor 的查詢**（`uniqueKeys`、`eachKey`）：iOS 上會丟 "Unable to open cursor"。整張讀出來用 JS 處理。
- **隱私**：錯誤追蹤（Sentry）不能送使用者資料，規則在 `src/lib/monitoring.ts`、`server/src/monitoring.ts`；新增的 log 不要帶 email、筆記、逐字稿。
- **白板功能改在 dsa-whiteboard repo**，這裡只負責接上存檔和講解模式。發新版的流程見那邊的 AGENTS.md。共用的連結是 `?room=…`（能改），只能看的連結是 `?watch=…`（`?view=` 已經給參考板書用了），在 `BoardEditor.tsx`；只能看的人照樣不存檔，能不能改由白板的伺服器決定。白板的標題列有語言和深淺色切換（`components/board/BoardPrefs.tsx` 的 `useBoardPrefs`，傳給白板的 `menu`，改的是整個 App 的設定），因為收到共用連結的人只看得到白板；手機上它們和匯出圖片收進白板的「⋯」選單，所以 e2e 用 `headerButton()` 找這些按鈕（手機上會先打開選單），用 `saveStatus()` 看存檔狀態的文字。題目的白板是空的時候有「放上這題的範例」按鈕：範例在 `src/data/examples.ts`（每題一行 LeetCode Input 的寫法，跟參考講解的「For example」用同一組資料，`examples.test.ts` 檢查每題都有、都畫得出來、跟講解一致）。新增題目時兩邊一起加。**參考板書**（`src/data/referenceBoards/`）：做好的白板，每一步的字幕是參考講解的一句（從 `EXPLANATIONS_EN` 直接拿），講解五句都要出現、照順序、最後兩步是複雜度（白板上有複雜度區塊）和邊界情況，`referenceBoards.test.ts` 會檢查（也檢查每一步的串列沒有一個節點同時指兩個方向，`nodesWithTwoNext`：反轉時改了 `links` 的一格，要想想旁邊那格是不是也該變；DP 的箭頭只能從已經填好的格子指到正在算的格子，`wrongDpArrows`：第一列、第一欄和一維的起始值是直接填的，`at` 不要放在那裡，兩個字母一樣時用 `deps: 'diag'`；格子裡的字沒有被截成 …，`cutOff`）；白板上畫的例子要跟那一句講解是同一組數字；打開是 `/board/N?view=reference`（`ReferenceBoardView`，白板的 `readOnlySteps`、`startAtStep`，不存檔，可以「複製到我的白板」），題目頁、複習頁的參考講法旁邊和題目白板的選單有按鈕，什麼時候都能看（使用者決定的）。題庫每一題都有（自己新增的題目沒有），一種題型一個檔案（`arrays.ts`、`trees.ts`…，`index.ts` 的 `REFERENCE_BOARD_LOADERS`），用到那個題型才載入；新增題目時在那個題型的檔案加一塊，測試會檢查每題都有。大部分用 `build.ts` 的 `walk()`：五句各一步，範例前可以多走幾步（`before`），範例那句還沒走到答案就在後面再走（`after`），複雜度區塊和邊界情況的便利貼最後才加。1143、206、200 改了要重新匯出到 dsa-whiteboard 的 `app/examples/`（網站的範例），README 的 GIF 也重錄。白板的樹是「第 i 個節點的子節點在 2i+1、2i+2」，LeetCode 省略 null 的寫法要先用 `leetTree()` 換。版面橫著排，下面留給播放列，畫面照最後一步排（每一步的東西都要在最後一步的範圍附近）。窄的元件（堆疊、一兩格的陣列、只有兩個節點的遞迴樹）標題放不下會被截斷，標題要短；格子 44 寬放 4 個字左右，長的字用 `table`（64 寬）或變數框。
- 新增的套件釘版本（exact），選發佈超過一週的版本；看 `node_modules` 裡的型別確認 API（例如 Sentry v11 用 `dataCollection`，不是 `sendDefaultPii`）。

## 測試

- 每個改動都要有測試：純邏輯寫單元測試（`src/**/*.test.ts`、`server/test/`），畫面流程寫 Playwright（`e2e/`）。
- **e2e 跑的是正式建置**：Playwright 會用 `npm start` 開 API（port 4310，記憶體 PGlite）和假 GitHub（port 4320），所以改了程式要先 `npm run build:all`，不然測到的是舊版。
- 需要登入的 e2e 標 `@desktop`：正式模式的 cookie 是 Secure，WebKit 在 http://localhost 不收。
- **密碼註冊同一個 IP 每小時只能 10 次**（`server/src/auth/routes.ts`），整套 e2e 共用一台伺服器，已經剛好用了 10 次：新的測試只是需要一個帳號時，用 `e2e/github.ts` 的 `signUpWithGithub`（假 GitHub，不算註冊次數），不要再用密碼註冊。登入後的寫入 1.5 秒後才上傳（`PUSH_DELAY_MS`），要從伺服器讀剛存的東西先 `expect.poll` 等它到。
- **本機的 iPhone 測試不可信**：這台 Windows 電腦的顯示縮放是 125%，模擬的 iPhone 寬度變成 312px，底部分頁列會擋住按鈕，有幾個測試在 main 上也會失敗。iPhone 的結果看 CI（Linux）。截手機畫面用 Chromium 加 390×844、isMobile。
- 外部服務一律用假的：GitHub 用 `e2e/fake-github.mjs`；白板共用的 WebSocket 用 `page.routeWebSocket`（見 `e2e/board-share.spec.ts`）。注意 `page.route` 攔不到轉址（302）之後的請求。
- 截圖確認畫面：寫一個暫時的 `e2e/zz-*.tmp.spec.ts` 截圖，用完刪掉。
- **README 的圖**：`npm run screenshots` 用示範資料重拍 `docs/images/` 的截圖（`scripts/screenshots/readme.spec.ts`），也錄參考板書一步一步播放的 GIF（206、1143、210 三題，`reference-board{,-dp,-graph}-{light,dark}.gif`，題目在 `GIF_BOARDS`，用 `gifenc` 和 `pngjs` 一格一格編，1 倍解析度讓檔案小一點），還有 README 第一屏的導覽動畫（`scripts/screenshots/tour.spec.ts` → `tour-{light,dark}.gif`：今天、練習、記錄、講解拿 AI 回饋、參考板書、演算法樹，左下角一行說明；AI 回饋用假的，示範帳號每次不同），最後跑 `scripts/screenshots/capybara.ts` 畫卡皮巴拉一天的動畫（SVG）。共用的東西（匯入示範資料、假的語音辨識和 AI、示範帳號、`writeGif`）在 `scripts/screenshots/helpers.ts`。README 和履歷上的試用連結是 `…/?demo`（`openDemoFromLink`，`src/store/demo.ts`）：空的瀏覽器直接載入示範資料，有自己紀錄的不動。動畫用 Vite 的 `ssrLoadModule` 載入 `Capybara.tsx` 和介面文字、顏色從 `styles.css` 讀，App 改了重跑就跟著變；這個 `.ts` 由 Node 24 直接執行，只能用會被拿掉的型別語法。畫面改很多的時候順便重拍，功能說明也一起更新。
- **README 和文件**：`README.md`（英文）和 `README.zh-TW.md`（中文）只放第一屏（一句話、一行事實（一個人做的、線上網址、約略的測試數量）、試用連結、導覽動畫、三個用結果講的重點、一行技術）、八項功能、技術重點、技術表、架構圖、本機執行、文件目錄和授權（MIT，`LICENSE`），保持短；第一屏給不懂技術的人看，不寫術語，技術細節放在「技術重點」，同一件事不要在第一屏、功能、技術重點重複講；細節在 `docs/`：`features.md`（每個功能的說明，中文 `features.zh-TW.md`）、`architecture.md`（程式結構、同步、資料模型、安全、詳細的技術表）、`scheduling.md`（複習排程）、`decisions.md`（八個設計上的決定，各寫問題、選擇、沒選什麼、代價，中文 `decisions.zh-TW.md`；改了其中的做法要一起改，內容使用者確認過、面試時要講得出來）、`development.md`、`deploying.md`（中文的開發和部署在 `deploying.zh-TW.md`）、`privacy.md`。加功能時改 `features.md` 和 `features.zh-TW.md`，大功能才動 README 的八項。`docs/architecture.svg` 是手寫的 SVG（有深色模式的 CSS），架構改了要一起畫。
- Playwright 會把測試檔（和它 import 的 `.tsx`）裡的 JSX 換成自己的物件，在 e2e 裡 `renderToStaticMarkup` 元件會失敗。要單獨看元件（例如小圖示），用 esbuild 打包（`NODE_PATH` 指到 repo 的 `node_modules`）在 repo 外面跑；不要放在 `e2e/`，`tsc -b` 會檢查那裡。

## CI 與部署

- CI（`.github/workflows/ci.yml`）有三個工作：`check`（lint、typecheck、單元測試、建置）、`e2e`（PostgreSQL 17，Chromium + iPhone）、`docker`（用 compose 建映像跑起來，再對容器跑一部分 e2e）。
- Render 在 main 的 CI 通過後自動部署（`render.yaml`，`autoDeployTrigger: checksPass`），啟動時跑 migration。
- **網頁也部署到 Cloudflare**（`wrangler.jsonc`、`edge/worker.ts`、`.github/workflows/edge.yml`，2026-11-17 加的，2026-11-19 上線）：靜態檔走 Cloudflare 不會睡，`/api/*` 由 Worker 轉給 Render（`API_ORIGIN`），cookie、轉址照轉，使用者 IP 從 `cf-connecting-ip` 放進 `x-forwarded-for`；設了 `EDGE_PROXY_SECRET`（Worker 的 secret 和 Render 的環境變數同一個值，要先設 Worker）時另外帶 `x-edge-secret`、`x-edge-client-ip`（`shared/edge.ts`），伺服器只相信帶對密碼的，其他請求用 `x-forwarded-for` 的最後一個，也就是 Render 的代理加的（`server/src/http.ts` 的 `clientIp`；Render 只在後面加、不清掉用戶端自己填的）。快取和安全標頭在 `public/_headers`（跟 `server/src/app.ts` 一樣）。CI 通過後才部署；repo 的 `CLOUDFLARE_API_TOKEN`（只有這個帳號的 Workers 權限、沒有 zone 權限，2026-11-19 設好）、`CLOUDFLARE_ACCOUNT_ID` 沒設時跳過。`coach.legoli.dev` 是在 Cloudflare 後台 Worker 的 Domains 加的 Custom Domain（不在 `wrangler.jsonc`：部署用的 token 沒有 zone 權限，`wrangler deploy` 不會動到後台加的網域）。Render 的 `APP_ORIGINS` 是 https://coach.legoli.dev、workers.dev 和 onrender.com 三個，`APP_URL` 是 https://coach.legoli.dev；GitHub OAuth App 的 redirect URI 三個網址都有（一個 OAuth App 可以列好幾個），但伺服器照 `APP_URL` 送 callback，所以 GitHub 登入一律回到 https://coach.legoli.dev。本機試：`npm run build:all`，伺服器 `PORT=4399 APP_ORIGINS=http://localhost:8799 DATABASE_URL=pglite:memory`，再 `npx wrangler dev --port 8799 --var API_ORIGIN:http://localhost:4399`。Render 上的網址照樣能用。
- Render 上的設定（使用者設，不在 repo 裡）：`DATABASE_URL`（Neon）、`ANTHROPIC_API_KEY`、`BREVO_API_KEY`/`MAIL_FROM`、`GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET`（GitHub 登入，2026-10-20 設好）、`VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`CRON_SECRET`（每日提醒，2026-10-20 設在 Render；但 repo 的 Actions secrets 是空的，見待辦）、`SENTRY_DSN`/`SENTRY_AUTH_TOKEN`/`SENTRY_ORG`/`SENTRY_PROJECT`（錯誤追蹤，2026-11-10 設好：Sentry 的 org 是 `lego-1a`、專案 `leetcode-coach`（平台選 React），建置時上傳 source map；測試的錯誤 LEETCODE-COACH-1 收到了，堆疊指得回原本的檔案）、`EDGE_PROXY_SECRET`（2026-12-05 設好：先設 Cloudflare Worker 的 Secret、再設 Render，兩邊同一個值；Render 啟動的日誌寫「Client IP: from the Cloudflare Worker…」。要換密碼也是先 Worker 再 Render，步驟在 `docs/deploying.md`；日誌出現 `wrong x-edge-secret` 表示兩邊不一樣）。
- 還沒設定的：`ADMIN_EMAILS`（回報收件匣）。2026-10-20 的日誌顯示 `AI_ALLOWED_EMAILS` 是空的（AI 回饋沒有帳號能用），已請使用者補上。沒設定時那個功能就不出現；伺服器啟動時的日誌會逐項寫出哪些功能開著。
- 白板共用伺服器在 dsa-whiteboard 的 Cloudflare Worker；網址放在 `.env.production` 的 `VITE_COLLAB_URL`（公開設定，建置時用）。

## 這台電腦的坑（Windows）

- Shell 是 Git Bash / PowerShell。檔案一律用 LF；Python 寫檔用 `write_bytes`（`write_text` 會變 CRLF），中文內容用 `python -X utf8`。
- Bash heredoc 很長或有反斜線時容易壞掉，改用編輯工具寫檔。
- 後端開發用 `node --watch --import tsx`，不要換成 `tsx watch`（在 Windows 會卡住）。
- 沒有安裝 Docker；Docker 相關的只能在 CI 驗證。
- 用到的 port：5173（Vite）、8787（API 開發）、4310（e2e API）、4320（假 GitHub）、4330（個人 API 的假伺服器）、8080（Docker）。測完記得把自己開的 server 關掉。
- `LEARN.md`、`docs/resume.md` 是使用者自己的筆記，在 `.git/info/exclude` 裡，不要 commit 也不要改。

## 多個 AI 一起工作

- 動手前先 `git pull` main，看 `gh pr list` 有哪些 PR 開著，不要改到別人正在改的檔案；真的要改，等那個 PR 合併後再從新的 main 開分支。
- 一個改動一個分支、一個 PR。Codex 的分支用 `codex/<主題>` 開頭，Claude 用 `feature/`、`fix/`、`docs/`，一看就知道是誰的。
- 不要在別人的分支上 commit，除非使用者要你接手。
- 做完重要的功能，把這份的「規則」「待辦」更新一下，下一個接手的才不會踩一樣的坑。

## 待辦（使用者提過、還沒做的）

- **Cloudflare 還沒做完的**（2026-11-19 上線）：使用者自己的履歷改成新網址；選用的 Sentry repo variables（`SENTRY_DSN`、`SENTRY_ORG`、`SENTRY_PROJECT`）和 secret（`SENTRY_AUTH_TOKEN`），沒設的話 Cloudflare 上的網頁不回報錯誤。
- **每日提醒從來沒寄出去過**（2026-11-10 查到）：`.github/workflows/reminders.yml` 每次都印 `CRON_SECRET is not set; skipping.`，因為 repo 的 Actions secrets 裡沒有 `CRON_SECRET`（`gh secret list` 是空的）。要使用者自己把 Render 上的同一個值加成 repo 的 secret，再手動跑一次（`gh workflow run reminders.yml`）確認伺服器有回應。另外 GitHub 的排程不準：寫每小時一次，實際一天只跑 2 到 5 次，提醒會晚好幾個小時或整天沒寄；考慮改用 Cloudflare Worker 的 Cron Triggers 呼叫 `POST /api/push/send-due`（白板的 Worker 已經在 Cloudflare 上）。
- 網站不睡的 ping 是使用者在外部服務設的、不在 repo 裡，**只在 HR 上班時間**讓 Render 醒著（不是整個月，所以不會用完免費的 750 小時）。上班時間外伺服器會睡，第一次打開要等 20 到 30 秒，這是預期的。2026-11-11 測過：美東半夜 12 點到 1 點不在設定的時段，每 20 分鐘連一次要等 19 到 32 秒（睡著了）；同一天美東下午 1:00、1:20、1:40 三次都在 0.25 秒內（一直醒著），所以上班時間的 ping 有在運作。測的時候要在設定的時段裡，而且先關掉 App：登入後分頁在畫面上時每 5 分鐘同步一次（`src/store/cloud.ts` 的 `POLL_MS`），伺服器就不會睡，會測不準。
- 使用者要做的設定：Render 補上 `AI_ALLOWED_EMAILS`；選用的 `ADMIN_EMAILS`。
- **開發用套件的 `npm audit`**（2026-12-05 查的，都只在開發和建置時用，不會進網頁或伺服器）：`wrangler` 4.171.0（帶修好的 `ws`）、`typescript-eslint`、`@sentry/vite-plugin` 2026-12-11 升好了；`package.json` 的 `overrides` 把用 11 版的 `minimatch` 都固定在 11.0.10（npm 會自動裝最新的 11.0.x，那時才發佈一兩天），以後要升 `minimatch` 改那一行。`vite-plugin-pwa` → `workbox-build` 用的 `glob`、`minimatch` 還沒有不破壞相容的修正版，先不動（`npm audit fix --force` 會把 `vite-plugin-pwa` 降回 1.1.0，不要用）。
- 跟朋友互相模擬面試（面試官看題目和評分表，兩邊共用白板）：2026-11-23 使用者決定先擱著，不要主動做，也不要寫進公開的「What's next」。
- 求職進度追蹤使用者在別的專案做了，這裡不做。
