# FlowOpt v5.1.1｜運輸最佳化與 Gemini 對話

## 開始使用

1. 首頁預設是對話。可以貼上整題，或按「送出」分次補充供需、轉運點、運費及優先順序。Enter 送出，Shift + Enter 換行。
2. 按「計算並看圖」會一併送出輸入框中的草稿。Gemini 整理單一對話的資料，Flask 檢查路線與數字，SciPy HiGHS 求解。成功後切換到可編輯的圖表。若沒有足夠資料或無可行解，請在原對話補充。
3. 也能直接按「運輸圖表」。沒有題目時先預覽 Walsh，單純預覽不會把範例當成你的題目。修改圖表、指定範例或索取推薦後即連結至該對話。
4. 按「策略推薦」會回到原對話，依最新圖表重算三種方案。收到回覆後可一鍵套用建議。推薦文字由模型解釋，數字請以求解器與圖表為準。
5. 不同題目可按「新增對話」。左側可切換或刪除對話，手機請開啟左上角選單。每次切換只顯示一個畫面。

## 在 Render 啟用 Gemini

不必建立第二個服務。使用原本的 Web Service，確認部署分支為 `flowopt-v4-classroom` 或包含本次程式碼的版本。

1. 到 [Google AI Studio](https://aistudio.google.com/apikey) 取得 API 金鑰，先確認所選專案的使用額度和計費設定。
2. 到 [Render Dashboard](https://dashboard.render.com/) 選擇現有服務，按 **Environment → Add variable**。如有 **Edit**，先按它。
3. 名稱填 `GEMINI_API_KEY`，值貼上金鑰。選擇儲存並重新部署。金鑰只在伺服器端使用，請勿提交至 GitHub、貼在對話中或寫入網頁。
4. 網頁重新整理後，輸入框左下會由「範例模式」變為「Gemini」，只代表已載入設定。請使用自訂題目測試，例如「甲倉供應 10，乙店需要 8，每件運費 3」，按計算後預期運費 24、配送 8、缺口 0。內建的三個原始範例直接由求解器處理，無法驗證金鑰。

| 環境變數 | 用途 |
|---|---|
| `GEMINI_API_KEY` | 使用自訂自然語言題目時需要。未設定時可直接計算三個內建範例、手動編圖和取得求解器的策略比較。 |
| `GEMINI_MODEL` | 選填，預設 `gemini-3.1-flash-lite`。替換時須支援 generateContent 與 JSON Schema。 |
| `FLOWOPT_AI_DAILY_LIMIT` | 每個伺服器程序最近 24 小時最多呼叫次數，預設 100。另有每分鐘 12 次限制。重啟會重置，這些限制不能保證費用上限。 |

公開服務的訪客會共用站方的 Gemini 額度。建議使用獨立專案並確認供應商端的配額與費用。本站沒有登入機制。對話紀錄、輸入草稿與題目保存在同一瀏覽器的 localStorage，沒有跨裝置同步，共用電腦請用完後刪除對話。重新整理會清除復原步驟及暫時拖曳位置。

每個對話有獨立編號。前端只提交單一對話的快照，後端逐筆檢查訊息編號，不維護全站共用聊天歷史。AI 請求會包含該串上次計算前最近 10 則上下文、現有題目與後續訊息。請勿輸入機密。按計算時，後端重新驗證模型與數值，仍請核對 Gemini 對題目的解讀。請求上限 128 KiB，前端每次最多提交 300 則相關訊息。不同對話的結果可先後到達，等待期間改過圖表時會捨棄過時回覆。

## 編輯運輸圖

圖表上方可直接切換「只直送」、「必經轉運點」或「兩者皆可」。選最後一項時，求解器會依運費、容量與配送策略決定怎麼分流。綠線代表直送，橘線代表轉運，虛線表示這次沒有使用。切換方式會保留圖表已填的運費。若缺一段路線，按「設定運費」，取消對應的「停用」，再填入單位運費。免費請明確填 0。

上方與進階設定的「供應量限制」同步。「可有剩餘」允許貨留在倉庫。「全部運出」要求每個供應點送出所有貨物，需求量仍是各店收貨上限。若可用路線或轉運容量不足，可能無可行解，可按「復原」回到前一個設定。

點節點修改供需，點線或運量修改單位運費。拖曳節點只移動圖形。使用「＋ 新增」加入節點後，再新增路線。關閉「自動計算」即可一次修改多項條件，完成後按「重新計算」。

## 口語測試

使用 Gemini 時，每組另開一個對話，貼上引文並按「計算並看圖」。這些句子會實際送給 Gemini。下列數字是依題意建模後的求解器結果，供核對辨識是否正確。

### 1. 直送，途中改口

> 欸，台北倉有 50 箱，桃園有 40。新竹要 30、台中 40，啊等一下新竹是 35 才對。就直接送，台北到新竹一箱 2 塊，到台中 6 塊。桃園過去也是照剛剛那個順序，4 跟 3。沒送完的先放著，怎麼送最省？

預期台北送新竹 35 箱，桃園送台中 40 箱，台北剩 15 箱，總運費 190 元。

### 2. 一定要轉運

> 甲倉 20 箱，乙倉 30 箱，今天都得清掉。北店要 30，南店要 20。喔對，兩邊都要先過中轉站，不能直接送店裡。那站最多收 50。甲過去一箱 2 塊、乙 3 塊，再從站裡送北店 1 塊，南店 4 塊，這樣總共多少？

預期轉運站流入及流出各 50 箱，總運費 240 元。

### 3. 直送、轉運一起用

> 台中倉那 50 箱今天都要出，高雄店剛好全收。直送一箱 8 塊，也能繞嘉義，台中到嘉義 2 塊，嘉義再下去 3 塊。嘉義說能轉 30 箱，欸剛剛又說只剩 20。可以拆開送啦，怎樣比較省？

預期直送 30 箱、轉運 20 箱，運費 340 元。沒有 Gemini 時，可在圖表的範例選單選「直送與轉運分流（嘉義限量）」重現。

接著在同一對話追加這句，其他條件應維持不變。

> 他們又喬出空間了，嘉義現在最多能過 35 箱，其他照舊，再幫我算一下。

預期直送 15 箱、轉運 35 箱，運費降到 295 元。

### 4. 缺資料時先追問

> 我有 50 箱要從台中送去高雄，可以直接送也可以繞嘉義。直送一箱 8 塊，台中到嘉義 2 塊，怎樣送比較划算？

預期追問嘉義到高雄的單位運費。接著補「喔對，那段一箱 3 塊，嘉義最多過 20 箱」，再按計算，預期 340 元。

### 5. 便當團購，先改數量再改路線

> 欸午餐那個，西螺說要 25 個，虎尾 30，啊等一下，虎尾老師那桌還有 5 個，所以虎尾總共 35。斗六這邊剛好做了 60 個，今天都要送掉。直接送虎尾一個算 4 塊，西螺 9 塊。也可以先拿去莿桐給人家轉送，斗六到莿桐一個 2 塊，他再送去虎尾加 1 塊，送西螺加 2 塊。可是他機車只能載 30 個，今天就跑這一趟。可以一部分自己送，幫我看怎麼分比較省？

預期直送虎尾 30 個，經莿桐轉送虎尾 5 個、西螺 25 個。總運費 235 元。

接著在同一對話補充下句，或點圖上的「莿桐 → 虎尾」並取消「啟用此路線」。

> 等等，虎尾那邊剛打來，他們說只收斗六直接送的，莿桐就別送虎尾了，西螺還是都可以。那這樣多多少？

預期直送虎尾 35 個，轉送西螺 25 個。總運費 240 元，增加 5 元。

## 比較同一題的三種配送方案

按「比較方案」查看各站收貨量、最低滿足率、缺口與成本差異。按「套用」會更新同一張運輸圖。各策略共用供給、需求、轉運容量、可用路線及運費資料。所有運量都是非負連續變數。

| 策略 | 依序最佳化的目標 |
|---|---|
| 總缺口優先 | 最小總缺口 → 最低總運費 |
| 分級需求 | 依高、中、低順序逐級最小化缺口 → 最低總運費 |
| 各站達標 | 最小加權未達量 → 最小總缺口 → 最低總運費 |

每一階段都固定先前的最佳目標值。「調整條件」裡的運費預算可留白。填入預算 B 時，三種策略都先最小化超支 max(0, Z − B)。如果強制全數運出，仍可能超支。

### 目標規劃如何用在配送

預設每一站的目標量為該站需求的 85%，可在比較區修改。設第 j 站的需求量為 Dⱼ、實收量為 yⱼ、目標比例為 α。未達量 gⱼ = max(αDⱼ − yⱼ, 0)。各站達標策略最小化 G = Σ wⱼgⱼ，高、中、低優先級的權重分別為 3、2、1。超過目標不扣分。目標可以未達，且最小化 G 不等於最大化達標站數。需要絕對優先順序時選「分級需求」。

Walsh 範例的總配送量為 260，總缺口為 30。總缺口優先的運費為 10,043，最低滿足率為 75%。在 85% 目標下，各站達標的運費為 10,091，最低滿足率為 85%。兩者使用相同供應量。

### 線性組合與流量驗算

- 展開「試算折衷配送量」並拖曳滑桿。運量 x = (1 − t)xᴬ + txᴮ，其中 0 ≤ t ≤ 1。兩種方案符合相同的線性限制，混合後仍可行，但不一定最優。未達量會依混合後的實收量重新計算。
- 展開「流量驗算」查看 Ax。矩陣 A 每欄對應一條啟用路線，起點為 −1，終點為 +1。Ax 是各站淨流入量，轉運站應為 0。單位運費向量 c 和運量向量 x 的內積 cᵀx 是總運費。
- 敏感度分析會依目前的策略、滿足率目標及預算重算各個情境。修改節點後請重新產生敏感度分析。

## 本機快速啟動

建議使用 Python 3.12。在專案根目錄執行下列指令後開啟 [本機網頁](http://127.0.0.1:5000)。

```powershell
python -m pip install -r requirements.txt
# 選用，私密輸入金鑰後只傳給目前 PowerShell 工作階段的子程序
$env:GEMINI_API_KEY = [System.Net.NetworkCredential]::new("", (Read-Host "Gemini API Key" -AsSecureString)).Password
python app.py
```

**部署方式：** 將此資料夾內的所有檔案上傳到 GitHub 儲存庫根目錄，然後在 Render 建立一個 **Free** Web Service。GitHub Pages 本身無法執行此 Python 後端。

> 這個版本使用 Render 的免費 Web Service，不包含資料庫或付費資源。免費服務通常在閒置約 15 分鐘後休眠，首次開啟可能需要等候重新啟動。免費額度及政策以 Render 官網為準。

## 方式 A：GitHub + Render（建議，純網頁操作）

### 步驟 1：建立 GitHub 儲存庫

1. 到 [GitHub](https://github.com/) 登入，選擇 **New repository**。
2. Repository name 建議填 `flowopt-transportation`，選 Public（方便課堂分享）或 Private（需要授權 Render 存取），按 **Create repository**。
3. 開啟新儲存庫，點選 **uploading an existing file** 或 **Add file → Upload files**。
4. **先解壓 ZIP**，將 `app.py`、`solver.py`、`sensitivity.py`、`requirements.txt`、`render.yaml`、`templates/`、`static/` 等**整個專案的內容**上傳到儲存庫**根目錄**。不要只上傳 ZIP，不要多包一層資料夾。
5. 按 **Commit changes**。GitHub 應能在首頁直接看到 `app.py` 和 `render.yaml`。

> 用 Git 指令也可以：在這個資料夾執行 `git init`、`git add .`、`git commit -m "Deploy FlowOpt v5.1.1"`，再依 GitHub 建立儲存庫後提供的指令推送。`.gitignore` 會阻擋 `.venv`、暫存檔與日誌。

### 步驟 2：部署至 Render（手動建立服務）

1. 到 [Render Dashboard](https://dashboard.render.com/) 登入，連結你的 GitHub 帳號。
2. 選 **New → Web Service**，選擇 `flowopt-transportation` GitHub 儲存庫。
3. 填入或確認下表的設定：

| 欄位 | 值 |
| --- | --- |
| Name | `flowopt-transportation`（名稱如果被使用可自訂） |
| Language / Runtime | `Python 3` |
| Branch | `main` |
| Root Directory | 留空（專案放在根目錄） |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `gunicorn app:app --bind 0.0.0.0:$PORT --workers 1 --threads 2 --timeout 120` |
| Instance Type | **Free（US$0）**，不要選 Starter |
| Health Check Path（如有） | `/health` |

4. 按 **Deploy Web Service**。第一次部署需要安裝 NumPy / SciPy，通常比較久。
5. 當 Render 顯示 **Live**，點選它提供的 `https://...onrender.com` 網址。
6. 開啟 `/health` 應看到 `{"status":"ok"}`，首頁則是 FlowOpt 網頁。試用 Walsh 範例，核對總成本 `10043`、缺口 `30`。

**替代方式（Blueprint）：** 專案根目錄已提供 `render.yaml`。也可以選 Render **New → Blueprint**，連結 GitHub repo，檢查即將建立的服務 `plan: free`，再按 **Deploy Blueprint**。使用 Blueprint 之後，該服務會由 Blueprint 管理；一般首次部署建議用上面的 Web Service 操作更直觀。不要同時用 Blueprint 與 Web Service 建立兩個重複的服務。

### 步驟 3：更新網站

在 GitHub 儲存庫直接修改檔案並 Commit，或用 Git 推送新版本，Render 預設會自動建置及重新部署。看不到新畫面時可在 Render 檢查 Events / Logs。

## 方式 B：Windows 本機執行

保留 v3 原有方式（不需要 Render 或 GitHub）：解壓縮到一般目錄，雙擊 `start_windows.bat`，或執行 `start_debug_console.cmd` 以便排除雙擊問題。程式會在 `http://127.0.0.1:5000` 執行。

如果 BAT 沒有反應，在 PowerShell 進入專案目錄後執行：

```powershell
cmd /k start_windows.bat
```

如果仍無法執行，請參考 [`Windows_啟動教學.txt`](Windows_啟動教學.txt) 或 [`docs/README_local_v3.md`](docs/README_local_v3.md)。線上 Render 版不需要任何 BAT。

## 重要限制

- **Web Service 是公開的**：只上傳非機密資料，勿在程式碼中加入密碼、API key 或私人資料；本專案不需要帳號或資料庫。
- **免費服務會休眠**：閒置後第一次請求較慢，課堂展示前請先進入網站。Render 免費額度及服務政策可能變動。
- **記憶體只有 512 MB**：已限制 Gunicorn 單工作程序與 BLAS 執行緒，但大型題目、密集敏感度分析或多人同時求解仍可能超過免費服務效能。前端和後端已有節點數限制。
- **本機紀錄**　清除網站資料或更換瀏覽器後無法取回原對話。
- **情境分析不是經典影子價格報告**：每次只改動單一數值，重新求出新問題的最優解；新增運量、容量等的外部成本未納入。
- **不保證 Render 永久免費**：請在建立服務時再次確認 Instance Type = Free，不要因平台提示而選擇付費方案。

## 專案主要檔案

```text
.
├─ app.py                   Flask 網頁與 API（包含 /health）
├─ assistant_service.py     Gemini 介面與運輸資料檢查
├─ static/chat.js           多對話、畫面切換與非同步回覆管理
├─ solver.py                線性規劃及字典序優先求解
├─ sensitivity.py           敏感度情境試算
├─ static/plans.js          配送方案比較、折衷試算與流量驗算
├─ examples.py              包含 Walsh 講義案例
├─ requirements.txt         Flask、NumPy、SciPy、Gunicorn
├─ render.yaml              Render 免費 Blueprint 設定
├─ .gitignore               不提交虛擬環境與日誌
├─ templates/index.html     網頁介面
├─ static/                  互動程式與樣式
├─ start_windows.bat        Windows 本機啟動（保留）
└─ tests/                   求解器及部署相關測試
```

## 本機執行測試

```bash
python -m pip install -r requirements.txt
python -m unittest discover -s tests -v
```

選用的瀏覽器測試使用模擬 Gemini 回覆，刻意讓 A 的計算晚於 B 返回。可在測試環境安裝 Playwright 和 Chromium 後執行 `python tests/browser_chat.py`。可選用 `CHROMIUM_BIN` 指定 Chromium 路徑。

本機測試正式伺服器（macOS / Linux）：

```bash
gunicorn app:app --bind 127.0.0.1:5000 --workers 1 --threads 2
```

官方參考：
- [Render 部署 Flask 官方說明](https://render.com/docs/deploy-flask)
- [Render 免費方案限制](https://render.com/docs/free)
- [Render Python 版本設定](https://render.com/docs/python-version)
