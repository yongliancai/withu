# WithU 兒童 SEL v3 — 獨立部署、隔離與維運手冊

> [!CAUTION]
> **【尚未核准執行聲明】**  
> 本文件為工程部署規格，**不代表已核准部署、建立金鑰、啟用 Live OpenAI 或展開真實兒童試用**；每次執行前均須經 **CEO 當次核准**並由 **Chief** 統一推進。  
> 在獲得正式核准及倫理審查／家長同意書核准前，所有環境一律維持 `PROVIDER_MODE=stub` 與 `FREE_TEXT_RETENTION=false`。

---

## 1. 決策依據與系統隔離邊界（CEO `OD-CEO-01`～`OD-CEO-04`）

本部署架構嚴格落實 CEO 2026-12-11 方向決策（僅為方向核准，非執行核准）：

| 決策編號 | 方向定案 | 本手冊對應之工程落地 |
|---|---|---|
| **OD-CEO-01** | 現有主機採**獨立 Docker 容器＋獨立子網域**，資料與成人版完全隔離 | 獨立啟動入口 `node server/sel-index.js`、獨立 Docker Compose 專案與網路（`withu_sel_kids_net`）、獨立資料卷 `/sel-data`（內含 `sel.db`）、獨立 Caddy 虛擬主機區塊；**與成人版 `server/index.js`、`./data`、`.env`、網路、Cookie 與金鑰零共享**。 |
| **OD-CEO-02** | 另建**兒童研究專用 OpenAI API Key**，與成人版分開 | 專屬環境變數 `SEL_OPENAI_API_KEY` 僅置於兒童容器專屬 `.env.sel`（`0600`）；未獲 CEO 當次核准前**絕不建立或寫入**。 |
| **OD-CEO-03(1)** | 本機遮蔽後設 `store: false` 外送 OpenAI，**須等倫理審查與家長同意書核准後**才啟用 Live | 預設永遠鎖定 `PROVIDER_MODE=stub`；僅於倫理與家長同意書核准並經 CEO 當次核准後，方可切換為 `PROVIDER_MODE=openai`（強制經 `maskSensitiveText()` 含複姓表遮蔽＋Payload Firewall＋`store: false`）。 |
| **OD-CEO-03(2)** | 家長同意後隨機保存 10% 遮蔽後原文供雙人工編碼核對；系統預設仍為不留存 | 預設永遠鎖定 `FREE_TEXT_RETENTION=false`；啟用時須同時通過**四重 Fail-Closed 門檻**（見 §3.2），伺服器僅持離線公鑰，絕不存放私鑰。 |
| **OD-CEO-04** | A 級危機由導師當下關懷後轉介輔導室，研究者僅記受控處置代碼；**不跨次鎖帳號** | 教師端置頂紅標＋學生端一次提醒卡；危機處置 API 嚴拒自由文字備註。 |

### 隔離紅線檢核
- **零成人路由**：`server/sel-index.js` 僅掛載 `/api/health`、`/api/sel/*`、`/api/teacher/*` 與靜態目錄 `public/sel/`；所有成人路由（`/api/meet`、`/api/feed`、`/api/push/*` 等）一律回 `404`。
- **零共用資料庫**：兒童版專屬 `SEL_DATA_DIR/sel.db`（WAL 模式），絕不掛載成人版 `/data` 卷。
- **零共用備份腳本**：兒童版**明確不沿用成人版 `scripts/backup.js`**（詳見 §6）。
- **離線工具絕不進容器**：研究員離線解密工具 `scripts/sel-decrypt-samples.js` 與私鑰 PEM **嚴禁部署或複製至正式伺服器**。

---

## 2. 獨立容器與反向代理設定範例（現有主機隔離部署）

### 2.1 獨立 Docker Compose 範例（`docker-compose.sel.yml`，部署核准時於主機獨立目錄建立）

```yaml
# 獨立專案名稱啟動：docker compose -p withu-sel-kids -f docker-compose.sel.yml up -d
services:
  sel-kids-app:
    build:
      context: .
      dockerfile: Dockerfile.sel   # 僅 COPY server/ shared/ config/ public/sel/ scripts/sel-provision.js，排除 sel-decrypt-samples.js 與成人靜態檔
    container_name: withu-sel-kids-app
    restart: unless-stopped
    env_file:
      - /etc/withu-sel-kids/.env.sel   # 權限 0600，與成人版 .env 完全分離
    environment:
      NODE_ENV: production
      SEL_PORT: "3100"
      SEL_DATA_DIR: /sel-data
    volumes:
      - sel_kids_data:/sel-data
    networks:
      - withu_sel_kids_net
    # 僅綁定主機 loopback，不直接對外暴露容器連接埠
    ports:
      - "127.0.0.1:3100:3100"
    read_only: true
    tmpfs:
      - /tmp:noexec,nosuid,size=32m
    security_opt:
      - no-new-privileges:true
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3100/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 30s
      timeout: 5s
      retries: 3
    command: ["node", "server/sel-index.js"]

volumes:
  sel_kids_data:
    name: withu_sel_kids_data

networks:
  withu_sel_kids_net:
    name: withu_sel_kids_net
    driver: bridge
```

> [!IMPORTANT]
> 獨立建置兒童版映像檔時，**請勿複製 `scripts/sel-decrypt-samples.js`** 至容器內，亦不可將任何研究員私鑰放入映像或掛載卷。

### 2.2 獨立子網域 Caddy 反向代理設定範例

於主機既有的 Caddy 反向代理新增**獨立子網域**（例如 `sel.example.edu.tw`），與成人版網域完全分離（確保 Cookie 不跨站共享）：

```caddyfile
sel.example.edu.tw {
    encode gzip zstd

    request_body {
        max_size 128KB
    }

    reverse_proxy 127.0.0.1:3100 {
        header_up Host {host}
        header_up X-Real-IP {remote_host}
        header_up X-Forwarded-For {remote_host}
        header_up X-Forwarded-Proto {scheme}
    }

    header {
        Strict-Transport-Security "max-age=15552000"
        X-Content-Type-Options "nosniff"
        X-Frame-Options "DENY"
        Referrer-Policy "strict-origin-when-cross-origin"
        Permissions-Policy "microphone=(), camera=(), geolocation=(), payment=()"
        -Server
    }
}
```

### 2.3 `SEL_TRUST_PROXY` 設定說明
- 若 Caddy 透過主機 `127.0.0.1:3100` 轉發：`SEL_TRUST_PROXY=loopback`（或 `1`）。
- 若 Caddy 透過獨立 Docker 內部網路轉發：設定為 Caddy 所在子網 CIDR（例如 `172.28.0.0/16`）或 `1`。
- **禁止**無條件對公網直連服務開啟 `SEL_TRUST_PROXY=true`，避免攻擊者偽造 `X-Forwarded-For` 繞過學生／教師分層限流；反之若反向代理存在卻漏設 `SEL_TRUST_PROXY`，會導致全校來源 IP 被視為同一代理 IP，進而誤觸 `STUDENT_IP`（100 次／15 分鐘）與 `TEACHER_IP` 限流。

---

## 3. 環境變數完整清單與 Fail-Closed 門檻

### 3.1 核心必要與選用環境變數（`.env.sel`）

| 變數名稱 | 預設值 | 必填／上線規範 | 說明 |
|---|---|---|---|
| `SEL_PORT` | `3100` | 選填 | 兒童版 HTTP 監聽埠（僅綁定內部代理）。 |
| `SEL_PUBLIC_ORIGIN` | `http://localhost:3100` | **上線必填** | 正式對外來源（如 `https://sel.example.edu.tw`，不可加尾斜線）；用於嚴格同源 CSRF 檢查與 `Secure` Cookie 旗標。 |
| `SEL_DATA_DIR` | `./data/sel` | **上線必填** | 兒童版獨立資料目錄（容器內建議 `/sel-data`），存放 `sel.db`。 |
| `SEL_AUTH_PEPPER` | （開發預設僅限 localhost） | **上線強制必填** | **≥16 字元強隨機密鑰**（建議 32 bytes hex／base64url：`openssl rand -base64 32`）。只要 `SEL_PUBLIC_ORIGIN` 非 `http://localhost:*` 或為 `https://`，未設定、長度 `<16` 或使用開發預設值時，`loadSelConfig()` 會立即 **Fail-Closed 拒絕啟動**。 |
| `SEL_TRUST_PROXY` | `false` | **經代理必填** | Express `trust proxy` 設定（如 `loopback`、`1` 或 proxy CIDR）；格式不合法時啟動直接拋錯。 |
| `TEACHER_IPS` | `""`（不限） | 選填 | 逗號分隔之允許登入教師控制台 IP 白名單（如學校固定出口 IP）。 |
| `PROVIDER_MODE` | `stub` | **預設鎖定 `stub`** | `stub` 或 `openai`。未獲倫理審查、家長同意書與 CEO 當次核准前一律維持 `stub`。Live（`openai`）模式下引導語句採確定性 D-1(b) 7 角色模板（無每輪引導生成呼叫，亦不因引導生成斷線回 503），OpenAI 僅用於輸入安全 Layer 2 與研究品質分類器。 |
| `SEL_OPENAI_API_KEY` | （空） | 僅 Live 核准後必填 | 兒童研究專用 OpenAI API Key（`OD-CEO-02`），絕不與成人版共用。 |
| `FREE_TEXT_RETENTION` | `false` | **預設鎖定 `false`** | 是否啟用家長同意後 10% 遮蔽原文加密抽樣（見 §3.2）。 |

### 3.2 10% 加密抽樣四重 Fail-Closed 啟動門檻（`FREE_TEXT_RETENTION=true` 時適用）

系統預設永遠為 `FREE_TEXT_RETENTION=false`（零原文落盤）。欲開啟 10% 加密抽樣供雙人工編碼核對，必須於倫理與 CEO 核准後**同時滿足以下 4 項條件**，缺一即退回零原文落盤或啟動直接拒啟：

1. **環境開關與合法抽樣率**：`FREE_TEXT_RETENTION=true` 且 `SEL_RAW_SAMPLE_RATE` 介於 `0.01`～`0.20`（預設 `0.10`，超出範圍拒絕啟動）。
2. **離線非對稱公鑰已設定（伺服器絕不存私鑰）**：設定 `SEL_RAW_EXPORT_PUBKEY_PEM` 或 `SEL_RAW_EXPORT_PUBKEY_PATH`（限 ≥2048-bit RSA 公鑰，供 `RSA-OAEP-256+AES-256-GCM` 信封加密）；若缺設、非公鑰或 `<2048-bit`，啟動直接 Fail-Closed 拋錯。
3. **強制到期天數已設定**：`SEL_RAW_SAMPLE_TTL_DAYS` 必為 `7`～`30` 之整數（預設 `30` 天，未匯出最長保留 30 天，與研究定義附記 2 與 `docs/sel-log-schema.md` 完全一致；禁止 `0`、超過 `30` 或無限期）；可選 `SEL_RAW_SAMPLE_UNITS`（預設 `1,2,3,4`，或依研究方案鎖定 `3,4`）。
4. **個別學生家長同意標記**：`students.parent_sampling_consent === 1`（由受控建置 CLI 依去識別化書面同意書登錄；未同意者抽樣機率恆為 `0%`）。

> [!NOTE]
> **雙邊保存與銷毀期限對齊口徑（Chief `msg_d08b65c04d56`＋Research `msg_27c51fc0415a`，最終以倫理審查核准為準）**  
> - **伺服器端**：研究者完成加密匯出並核對後即呼叫 `POST /api/teacher/samples/purge` 刪除；未匯出資料最長保留 **30 天**（到期自動覆寫欄位並刪除＋`incremental_vacuum`）。  
> - **研究者離線端**：匯出後以加密檔離線保存，於雙人編碼與信度計算完成後 **30 天內銷毀**，且最晚不超過資料收集結束後 **6 個月**。

---

## 4. 受控建置 SOP（`scripts/sel-provision.js`）

系統不提供任何公開 HTTP 建班／建號端點。所有班級、教師與去識別化學生名冊皆由獲授權維運者於獨立容器內透過 `scripts/sel-provision.js` 執行（全程零明文進資料庫、稽核表、stdout 與 stderr）。

### 步驟 1：建立實驗組／對照組班級（鎖定分組模式）

```bash
# 實驗組（自選角色，預設關閉課堂時段，由導師上課前開啟）
docker exec -i withu-sel-kids-app node scripts/sel-provision.js create-class \
  --class-id class_601 \
  --class-code 601 \
  --label "六年一班" \
  --mode character_choice \
  --unit 1 \
  --session-limit-minutes 20 \
  --classroom-open false

# 對照組（固定中性助手）
docker exec -i withu-sel-kids-app node scripts/sel-provision.js create-class \
  --class-id class_602 \
  --class-code 602 \
  --label "六年二班" \
  --mode neutral_assistant \
  --unit 1 \
  --session-limit-minutes 20 \
  --classroom-open false
```

- 重複 `class-id` 或 `class-code` 會冪等失敗（exit 1），絕不覆寫既有研究分組。

### 步驟 2：建立教師與研究管理員帳號

> [!WARNING]
> `--out-token-file` **嚴禁指向 repo 目錄或 `public/` 靜態目錄**（CLI 會直接拒寫），請輸出至主機暫存交接目錄（例如 `/tmp/sel-handoff/`），以安全通道交接給老師後**立即永久刪除**。

```bash
# 建立班導師（一般教師禁止傳 --classes '*'，僅可列舉授權班級）
docker exec -i withu-sel-kids-app node scripts/sel-provision.js create-teacher \
  --teacher-id teacher_601 \
  --role teacher \
  --classes class_601 \
  --out-token-file /tmp/sel-handoff/teacher_601.token.txt

# 建立研究管理員（需全班權限時明確傳 '*'）
docker exec -i withu-sel-kids-app node scripts/sel-provision.js create-teacher \
  --teacher-id research_admin_1 \
  --role research_admin \
  --classes '*' \
  --out-token-file /tmp/sel-handoff/research_admin_1.token.txt
```

### 步驟 3：準備去識別化名冊 CSV 並先執行 `--dry-run`

名冊 CSV **嚴格僅允許白名單表頭 `study_code,parent_sampling_consent`**（若偵測到 `name`、`姓名`、`座號`、`phone`、`email`、`parent_name`、`身分證` 或任何未知欄位，CLI 立即 exit 1 且零寫入）：

```csv
study_code,parent_sampling_consent
S601-01,1
S601-02,0
S601-03,1
```

先預演檢查筆數與同意人數（零 DB 寫入、零產卡）：

```bash
docker exec -i withu-sel-kids-app node scripts/sel-provision.js import-roster \
  --class-id class_601 \
  --roster-csv /tmp/sel-handoff/class_601_study_codes.csv \
  --out-cards-html /tmp/sel-handoff/class_601_login_cards.html \
  --dry-run
```

### 步驟 4：正式匯入名冊、列印 A4 登入卡並**立即永久刪除暫存檔**

```bash
docker exec -i withu-sel-kids-app node scripts/sel-provision.js import-roster \
  --class-id class_601 \
  --roster-csv /tmp/sel-handoff/class_601_study_codes.csv \
  --out-cards-html /tmp/sel-handoff/class_601_login_cards.html
```

1. 將 `/tmp/sel-handoff/class_601_login_cards.html` 透過受保護本機方式下載至離線列印端。
2. 以瀏覽器離線開啟並列印 A4 裁切卡（純離線零外部資源，每張卡含班級代碼、`study_code`、9 碼登入碼 `XXX-XXX-XXX` 與「AI 角色」標示）。
3. **列印確認清晰後，立即永久刪除伺服器與本機上的 HTML 登入卡檔、名冊 CSV 暫存檔及教師權杖文字檔**（Linux 使用 `shred -u` / `rm -f`，Windows 刪除後清空資源回收筒）。
4. 課堂期間若學生遺失登入卡，由班導師在教師控制台直接重發（`POST /api/teacher/classes/:classId/students/:studyCode/reissue-login-code`），無需維運者介入。

### 步驟 5：上線前唯讀自檢（`verify-bootstrap`）

```bash
docker exec -i withu-sel-kids-app node scripts/sel-provision.js verify-bootstrap
```

確認輸出 JSON 滿足：
- `ok: true`
- `safetyRulesLoaded: true`
- `configSummary.authPepperStrong: true` 且 `authPepperIsDevDefault: false`
- `schemaAudit.studentsHasPiiColumns: false`
- `auditLogHygiene.clean: true`（`suspiciousPlaintextRows: 0`）
- 各班 `studentCount`、`consentStudentCount` 與 `authorizedTeacherCount` 正確無誤。

### 步驟 6：教師權杖輪替或停用

```bash
# 權杖疑慮或定期輪替（立即清空該師既有 teacher_auth_sessions 並作廢舊權杖）
docker exec -i withu-sel-kids-app node scripts/sel-provision.js rotate-teacher-token \
  --teacher-id teacher_601 \
  --out-token-file /tmp/sel-handoff/teacher_601_new.token.txt

# 研究結束或帳號撤銷時停用
docker exec -i withu-sel-kids-app node scripts/sel-provision.js rotate-teacher-token \
  --teacher-id teacher_601 \
  --disable
```

---

## 5. 研究員離線解密流程（僅於離線本機執行）

當已獲核准啟用 10% 加密抽樣時，研究管理員由 `GET /api/teacher/samples/export.enc.jsonl` 下載密文封包後，**於不連網或受保護的研究員本機**執行：

```bash
node scripts/sel-decrypt-samples.js \
  --input /secure-local/withu-sel-samples-class_601-20261213.enc.jsonl \
  --private-key /secure-local/researcher_private.pem \
  --out /secure-local/decoded-class_601.csv \
  --format csv
```

- 工具會逐行檢驗 `encryptionAlg === 'RSA-OAEP-256+AES-256-GCM'`、核對公鑰指紋、解封 DEK、驗證 AES-256-GCM 驗證標籤並立即清零記憶體 DEK，輸出帶 UTF-8 BOM 與公式跳脫的 CSV（或 `--format jsonl`）。
- 雙人編碼完成核對後，立即透過教師控制台 `POST /api/teacher/samples/purge` 清除伺服器端對應樣本；離線解密檔依倫理核准期限（編碼完成後 30 天內、最晚資料收集結束後 6 個月）永久銷毀。

---

## 6. 兒童版專屬 `sel.db` 加密備份與 30 天到期銷毀策略

> [!CAUTION]
> **明確禁止沿用成人版 `scripts/backup.js`！**  
> 成人版 `scripts/backup.js` 綁定成人資料目錄、成人資料庫結構與成人備份保留邏輯。兒童版 `sel.db` 必須使用完全獨立的備份路徑、獨立加密金鑰與強制 30 天到期銷毀機制。

### 6.1 設計原則
1. **線上一致快照**：透過 SQLite `VACUUM INTO` 或 `.backup` 指令於獨立兒童卷產生一致性快照（絕不直接 `cp` 正在寫入之 WAL 檔案）。
2. **靜態加密落盤**：快照於暫存記憶體盤（`/dev/shm` 或 `tmpfs`）即刻以**兒童研究專屬離線公鑰**（例如 `age -r <SEL_BACKUP_AGE_PUBKEY>` 或 GPG 非對稱加密）加密後再寫入獨立備份目錄 `/var/backups/withu-sel-kids/`（權限 `0700`），隨即刪除未加密快照。
3. **30 天強制到期銷毀（防舊備份復活已銷毀原文）**：
   - 每日排程清除超過 **30 天**（或依倫理審查核准天數）之加密備份檔（`find /var/backups/withu-sel-kids/ -type f -name 'sel-*.db.age' -mtime +30 -exec shred -u {} \;`）。
   - 若個別學生撤回抽樣同意或研究結案執行 `purge`，須記錄於備份清冊，確保滿期覆寫後無任何過期備份殘留；**研究資料全數匯出並通過核對後，應於倫理核准期限內銷毀全部過期伺服器端備份**。

### 6.2 獨立備份腳本範本（須經 CEO 當次核准部署時由維運者佈建於主機）

```bash
#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="/var/backups/withu-sel-kids"
TMP_SNAP="/dev/shm/sel-snap-$(date +%Y%m%dT%H%M%S).db"
OUT_ENC="${BACKUP_DIR}/sel-$(date +%Y%m%dT%H%M%S).db.age"
RETENTION_DAYS="${SEL_BACKUP_RETENTION_DAYS:-30}"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"
trap 'rm -f "${TMP_SNAP}"' EXIT

# 1. 於兒童容器內產生一致快照並匯出至記憶體暫存（嚴禁寫入 repo 或成人備份目錄）
docker exec withu-sel-kids-app node -e "
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync('/sel-data/sel.db', { readOnly: true });
  db.exec(\"VACUUM INTO '/tmp/sel-snap.db'\");
  db.close();
"
docker cp withu-sel-kids-app:/tmp/sel-snap.db "${TMP_SNAP}"
docker exec withu-sel-kids-app rm -f /tmp/sel-snap.db

# 2. 以離線公鑰加密（主機不存私鑰）
age -r "${SEL_BACKUP_AGE_PUBKEY}" -o "${OUT_ENC}" "${TMP_SNAP}"
chmod 600 "${OUT_ENC}"
rm -f "${TMP_SNAP}"

# 3. 30 天強制到期銷毀
find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'sel-*.db.age' -mtime +"${RETENTION_DAYS}" -exec shred -u {} \;
```

---

## 7. 事故應變與回退步驟（須附完整 Commit SHA 並經 CEO 當次核准）

> [!IMPORTANT]
> 除立即止血之課堂關閉（教師控制台內建操作）外，任何正式環境組態變更、資料清除、映像重部署或版本回退，**均須提供完整 Git Commit SHA、備份與 Dry-Run 評估，並經 CEO 當次核准後方可執行**。

### 7.1 常見事故快速處置矩陣

| 事故情境 | 立即止血動作 | 後續核准與查核 |
|---|---|---|
| **懷疑外送 OpenAI 發生漏遮蔽或供應商異常** | 立即向 CEO 申請核准，將 `.env.sel` 切回 `PROVIDER_MODE=stub` 並重啟兒童容器；必要時請班導師關閉課堂時段。 | 檢查 `sel_system_logs` 錯誤碼與安全測試；修補並重跑隱私防火牆測試通過後才評估恢復。 |
| **教師權杖或登入卡檔案疑似外洩** | 立即執行 `scripts/sel-provision.js rotate-teacher-token --teacher-id <id> --disable`（或輪替新權杖）並確認 `teacher_auth_sessions` 已清空；學生登入碼由教師控制台單筆重發。 | 檢視 `teacher_audit_logs` 異常存取時間與來源動作，通報 Chief 與 CEO。 |
| **10% 抽樣設定異常或家長撤回同意** | 立即切回 `FREE_TEXT_RETENTION=false`；個別學生撤回同意時由 `research_admin` 呼叫 `POST /api/teacher/samples/purge`（`reasonCode: 'parent_consent_withdrawn'`）。 | 透過 `verify-bootstrap` 確認 `freeTextRetentionEnabled: false` 且樣本表筆數已歸零。 |
| **正式版本功能異常需回退** | 備份當下 `sel.db`（見 §6）→ 確認目標回退版本之**完整 40 碼 Git Commit SHA** → 報 CEO 當次核准後執行 §7.2 回退流程。 | 回退後執行 `verify-bootstrap` 與 `/api/health` 確認服務恢復。 |

### 7.2 標準回退流程（經 CEO 當次核准後執行）

```bash
# 1. 事前備份當下 sel.db（切勿略過）
/usr/local/sbin/backup-sel-kids.sh

# 2. 檢出經 CEO 核准之指定完整 Commit SHA（範例，不可使用縮寫或浮動標籤）
TARGET_SHA="<40-char-approved-commit-sha>"
git fetch origin
git checkout --detach "${TARGET_SHA}"
git rev-parse HEAD   # 核對輸出與 TARGET_SHA 完全一致

# 3. 僅重建並重啟兒童版獨立容器（絕不影響成人版容器）
docker compose -p withu-sel-kids -f docker-compose.sel.yml up -d --build

# 4. 驗證健康檢查與唯讀自檢
curl -fsS http://127.0.0.1:3100/api/health
docker exec -i withu-sel-kids-app node scripts/sel-provision.js verify-bootstrap
```

## 8. 雙層安全架構、確定性引導與 Live 閘門

- **確定性引導邊界（v3.1 裁決 A）**：不論 `PROVIDER_MODE=stub` 或 `PROVIDER_MODE=openai`（Live），所有一般非危機步驟之引導語句均採確定性 D-1(b) 7 角色 OARS 模板（經 `output_guard` 驗證 0 違規），**絕不呼叫外部 OpenAI 進行每輪引導文字生成**，亦不會因引導生成斷線回 503。Live 模式下 OpenAI 僅用於 (a) 輸入端 Layer 2 安全審核與語意安全分類（`moderation`／`classifySafety`）與 (b) 研究品質分類器（`server/sel-classifier.js`），維持原有 Fail-Closed、`store: false` 與本機去識別遮蔽。
- **雙層輸入安全與 Live 閘門**：Layer 1 本機快篩命中 A 即停止；否則依序執行 Layer 2 OpenAI Moderation 與 R1–R7 語意安全分類器，按 A > confirm > B > none 單調合併。兩個外部安全檢查各有 5 秒 Fail-Closed 保護，失敗回 503；Stub 語意分類固定無操作、零外連。Live 上線前閘門同步綁定「全新封存盲測集（Research 持有，只報分數不交原句）＋保留集 v2＋原 68 句聯合 A 級召回門檻（待主人核定，推薦 ≥95%）」與「104 則品質分類器 κ ≥ 0.70」；本輪維持 `PROVIDER_MODE=stub`、`FREE_TEXT_RETENTION=false`，Live κ 明確 SKIP。
