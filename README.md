# FlowOpt v4.1｜運輸最佳化

開啟網站就能看到 Walsh 的配送圖。點節點修改供需，點線或運量修改單位運費。拖曳節點只移動圖形。使用「＋ 新增」加入節點後，再新增路線。關閉「自動計算」即可一次修改多項條件，完成後按「重新計算」。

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
- 敏感度分析會依目前的策略、滿足率目標及預算重算各個情境。重新整理網頁會清除編輯內容。

## 本機快速啟動

建議使用 Python 3.12。在專案根目錄執行下列指令後開啟 [本機網頁](http://127.0.0.1:5000)。

```powershell
python -m pip install -r requirements.txt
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

> 用 Git 指令也可以：在這個資料夾執行 `git init`、`git add .`、`git commit -m "Deploy FlowOpt v4.1"`，再依 GitHub 建立儲存庫後提供的指令推送。`.gitignore` 會阻擋 `.venv`、暫存檔與日誌。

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
| Start Command | `gunicorn app:app --bind 0.0.0.0:$PORT --workers 1 --threads 1 --timeout 120` |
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
- **目前沒有儲存功能**：重新整理頁面後不保證保留模型；資料不會寫入持久資料庫。
- **情境分析不是經典影子價格報告**：每次只改動單一數值，重新求出新問題的最優解；新增運量、容量等的外部成本未納入。
- **不保證 Render 永久免費**：請在建立服務時再次確認 Instance Type = Free，不要因平台提示而選擇付費方案。

## 專案主要檔案

```text
.
├─ app.py                   Flask 網頁與 API（包含 /health）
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

本機測試正式伺服器（macOS / Linux）：

```bash
gunicorn app:app --bind 127.0.0.1:5000 --workers 1 --threads 1
```

官方參考：
- [Render 部署 Flask 官方說明](https://render.com/docs/deploy-flask)
- [Render 免費方案限制](https://render.com/docs/free)
- [Render Python 版本設定](https://render.com/docs/python-version)
