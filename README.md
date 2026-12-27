# FlowOpt v4.0｜管理數學實驗室

首頁直接載入 Walsh 網路與求解結果。點節點修改供需，點線條或運量修改單位運費。拖曳節點只會移動圖形。使用「＋ 新增」加入節點後，請再新增路線。關閉「自動計算」可以一次修改多項條件，完成後按「重新計算」。

## 四個工具

- **運輸網路**　支援直接運輸、單層轉運、需求分級、路線停用、敏感度及情境試算。「調整條件」裡的預算可留白。設定預算 B 時，先最小化 max(0, Z − B)，再最小化需求缺口，最後最小化成本 Z。強制全數運出時可能超支。運量可為小數。
- **目標規劃**　可設定 1–10 個非負變數及 1–24 筆條件，選擇連續或整數。硬限制必須滿足。依 P1 到 P12 逐層最小化同級加權偏差，固定每層的最佳值。每次求解時間預算為 5 秒。範例包含 W10 陶器公司及 Bay City。陶器題的加班 10 小時目標等價於總工時目標上限 50，修改正常工時後請一併更新此欄。
- **矩陣運算**　支援 1–8 列與欄，可輸入整數、小數、分數。提供加減乘、轉置、行列式、反矩陣、A⁻¹B、聯立方程式、高斯消去、RREF、rank、nullity、主元欄與相依關係、Span 及矩陣冪次。對角化模式使用已知的 P、D 驗證 AP = PD，再計算冪次。次方範圍為 −12 至 12。
- **向量與組合**　用 1–4 個二維或三維欄向量組成矩陣，調整係數觀察 Ax。拖曳圓點調整 x、y，三維時可編輯 z、拖曳空白處旋轉。圖形採浮點近似值，分數驗算可用矩陣乘法。

各頁預設顯示結果與公式，展開「詳細步驟」查看過程。試算不會寫入資料庫，重新整理會清除編輯內容。範例按鈕會換掉目前題目。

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

> 用 Git 指令也可以：在這個資料夾執行 `git init`、`git add .`、`git commit -m "Deploy FlowOpt v4.0"`，再依 GitHub 建立儲存庫後提供的指令推送。`.gitignore` 會阻擋 `.venv`、暫存檔與日誌。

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
├─ algebra.py               分數運算與逐步消去
├─ goals.py                 逐層目標規劃及整數規劃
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
