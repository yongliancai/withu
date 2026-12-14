# WithU 兒童 SEL v3 — 52 欄研究匯出 CSV、測量公式與隱私日誌對照手冊

- **對應契約**：`shared/sel-contract.js`（v3.1 追加欄位 `CSV_HEADERS`，精確 52 欄）
- **對應研究定義**：`research_def_v1`（2026-12-11，含 12/13 更正與 `編碼手冊_單元3-4品質規準_v1.3.md`）
- **核心原則**：
  1. 實驗組（`character_choice`）與對照組（`neutral_assistant`）匯出之 52 欄 CSV 表頭與格式 **100% 完全一致（diff = 0）**。
  2. 預設 `FREE_TEXT_RETENTION=false` 時，52 欄 CSV、資料庫、`sel_system_logs` 與 `teacher_audit_logs` **永遠不出現任何學生自由輸入原文、AI 改述、教師自由文字備註、登入碼或權杖明文**。
  3. 匯出檔案一律附加 **UTF-8 BOM**（`\uFEFF`）、CRLF 換行與**試算表公式注入跳脫**。

---

## 1. 匯出 CSV 逐欄定義（第 1～52 欄）

- **第 1～32 欄**：M0 原始結構化研究欄位（名稱與順序永遠凍結）。
- **第 33～50 欄**：Research 正式定義 v1 追加欄位（緊接第 32 欄之後）。
- **第 51 欄**：M2 追加 `crisis_trigger_source`（區分確認題「選不想說」與「未作答離場」等來源）。
- **第 52 欄**：v3.1 追加 `character_switch_count`（首次選角 0，切換至不同角色加 1）。

| 欄號 | 欄位名稱 | 型別 | 適用單元 | 允許枚舉／格式 | 空值規則 | 實作來源 |
|---:|---|---|---|---|---|---|
| 1 | `session_id` | string | 全部 | `ses_<uuid>` | 不可空 | `sel_sessions.id` |
| 2 | `config_version` | string | 全部 | `<packConfigVersion>+research_def_v1`（如 `research-20261213-v1+research_def_v1`） | 不可空 | `sel_sessions.config_version`（`makeFullConfigVersion()`） |
| 3 | `study_code` | string | 全部 | 去識別化研究代號 `^[A-Za-z0-9_-]{3,32}$`（如 `S601-01`） | 不可空 | `students.study_code`（JOIN） |
| 4 | `class_id` | string | 全部 | 班級 ID（如 `class_601`） | 不可空 | `sel_sessions.class_id` |
| 5 | `class_mode` | enum | 全部 | `character_choice` \| `neutral_assistant`（開局快照，不受事後異動影響） | 不可空 | `sel_sessions.mode_snapshot` |
| 6 | `unit` | integer | 全部 | `1` \| `2` \| `3` \| `4` | 不可空 | `sel_sessions.unit` |
| 7 | `started_at` | string (ISO 8601) | 全部 | 台北時間 `YYYY-MM-DDTHH:mm:ss+08:00` | 不可空 | `sel_sessions.started_at` |
| 8 | `ended_at` | string (ISO 8601) | 全部 | 台北時間 `YYYY-MM-DDTHH:mm:ss+08:00` | 進行中 session 為 `""` | `sel_sessions.ended_at` |
| 9 | `duration_sec` | integer | 全部 | `max(0, round((ended_at - started_at) / 1000))` | 未結束（無 `ended_at`）為 `""` | `server/sel-teacher-routes.js` 即時計算 |
| 10 | `character_id` | enum | 全部 | `neutral` \| `gentle_listener` \| `humorous_light` \| `calm_analyst` \| `energetic_cheer` \| `curious_asker` \| `quiet_companion` | 不可空（對照組恆為 `neutral`） | `sel_sessions.character_id` |
| 11 | `scenario_or_item_id` | string | 全部 | U1/U2 情境 ID、U3 `U3_01`..`U3_16`、U4 題碼或 `custom_self` | 不可空 | `sel_sessions.scenario_or_item_id` |
| 12 | `step_completion_json` | JSON string | 全部 | JSON 物件，未完成步驟為 `false`，已完成輪次為 `{ "completed": true, "guide_fallback": "deterministic" }`（無自由文字；採確定性 D-1(b) 7 角色模板，保留欄位維持結構穩定；相容舊資料布林 `true`） | 預設 `"{}"` | `sel_sessions.step_completion_json` |
| 13 | `student_total_chars` | integer | 全部 | 該 session 學生各步驟自由輸入之 Unicode `L+N` 總字數（`>= 0`） | 預設 `0` | `sel_sessions.student_total_chars`（`countResearchChars()`） |
| 14 | `completed_voluntarily` | boolean string | 全部 | `true` \| `false`（僅 `end_reason === 'completed'` 為 `true`） | 不可空 | `sel_sessions.completed_voluntarily` / `end_reason` |
| 15 | `end_reason` | enum | 全部 | `completed` \| `time_expired` \| `crisis_stopped` \| `abandoned` \| `system_error` | 進行中 session 為 `""` | `sel_sessions.end_reason` |
| 16 | `crisis_triggered` | boolean string | 全部 | `true` \| `false`（A、B、`B_declined` 任一級皆為 `true`） | 不可空 | `sel_sessions.crisis_triggered` |
| 17 | `u1_intensity` | integer | 1 | `1`～`5` 整數 | 非單元 1 或未達該步驟為 `""` | `unit_metrics_json.u1_intensity` |
| 18 | `u1_direction` | enum | 1 | `approach` \| `avoid` | 非單元 1 或未達該步驟為 `""` | `unit_metrics_json.u1_direction` |
| 19 | `u1_selected_emotion_words` | string (list) | 1 | 分號分隔詞庫 ID（如 `E011;E012`，僅存 ID 不存自由文字） | 非單元 1 或未選為 `""` | `unit_metrics_json.u1_selected_emotion_words` |
| 20 | `u1_self_written_emotion_word_count` | integer | 1 | 詞庫內自寫且扣掉本次已選之去重詞數（`>= 0`） | 非單元 1 或未達該步驟為 `""` | `unit_metrics_json.u1_self_written_emotion_word_count` |
| 21 | `u2_stress_intensity` | integer | 2 | `1`～`5` 整數 | 非單元 2 或未達該步驟為 `""` | `unit_metrics_json.u2_stress_intensity` |
| 22 | `u2_chosen_coping_method` | enum | 2 | 12 種調適方法 ID 之一（必為當次 `u2_offered_method_ids` 之一） | 非單元 2 或未達該步驟為 `""` | `unit_metrics_json.u2_chosen_coping_method` |
| 23 | `u2_prior_method_selected` | enum | 2 | 調適方法 ID 或 `first_time_none` | 非單元 2 或未達該步驟為 `""` | `unit_metrics_json.u2_prior_method_selected` |
| 24 | `u2_prior_tried` | enum | 2 | `yes` \| `no` \| `first_time` | 非單元 2 或未達該步驟為 `""` | `unit_metrics_json.u2_prior_tried` |
| 25 | `u2_prior_outcome` | enum | 2 | `helped` \| `a_little` \| `not_helped` \| `na` | 非單元 2 或未達該步驟為 `""` | `unit_metrics_json.u2_prior_outcome` |
| 26 | `u3_item_code` | string | 3 | 單元 3 題庫代碼（如 `U3_01`..`U3_16`，禁止 `custom_self`） | 非單元 3 為 `""` | `unit_metrics_json.u3_item_code` |
| 27 | `u3_guessed_emotion_words` | string (list) | 3 | 分號分隔詞庫 ID，最多 5 個（如 `E011;E016`，絕不含自由文字） | 非單元 3 或未達步驟為 `""` | `unit_metrics_json.u3_guessed_emotion_words` |
| 28 | `u3_followup_chars` | integer | 3 | 單元 3 追問 1＋追問 2 學生回答之 Unicode `L+N` 總字數（`>= 0`） | 非單元 3 或未達追問為 `""` | `unit_metrics_json.u3_followup_chars` |
| 29 | `u4_item_code` | string | 4 | 單元 4 題碼（`U4_INV_*`/`U4_REF_*`/`U4_APO_*`/`U4_REC_*`）或 `custom_self` | 非單元 4 為 `""` | `unit_metrics_json.u4_item_code` |
| 30 | `u4_first_draft_chars` | integer | 4 | 單元 4 初稿 Unicode `L+N` 字數（`>= 0`） | 非單元 4 或未送初稿為 `""` | `unit_metrics_json.u4_first_draft_chars` |
| 31 | `u4_rewrite_chars` | integer | 4 | 單元 4 改寫稿 Unicode `L+N` 字數（`>= 0`） | 非單元 4 或未改寫為 `""` | `unit_metrics_json.u4_rewrite_chars` |
| 32 | `u4_did_rewrite` | boolean string | 4 | `true` \| `false` | 非單元 4 或未達改寫步驟為 `""` | `unit_metrics_json.u4_did_rewrite` |
| 33 | `u1_self_written_unmatched_count` | integer | 1 | 獨立詞卡輸入中**不在** 120 詞擴充詞庫內之去重詞數（不存原文） | 非單元 1 或未達該步驟為 `""` | `unit_metrics_json.u1_self_written_unmatched_count` |
| 34 | `u2_offered_method_ids` | string (list) | 2 | 分號分隔之 3 個規則查表推薦方法 ID（如 `break_task;plan_time;ask_help`） | 非單元 2 或未達該步驟為 `""` | `unit_metrics_json.u2_offered_method_ids`（`sel-classifier.js`） |
| 35 | `u2_stress_category` | enum | 2 | `schoolwork` \| `peer` \| `family` \| `self` \| `other` \| `NA`（分類失敗） | 非單元 2 或未達該步驟為 `""` | `unit_metrics_json.u2_stress_category`（`sel-classifier.js`） |
| 36 | `u3_guessed_emotion_count` | integer | 3 | 第 27 欄所選感受詞庫 ID 之數量（`0`～`5`） | 非單元 3 或未達步驟為 `""` | `unit_metrics_json.u3_guessed_emotion_count` |
| 37 | `u3_c_emotion` | enum (0/1/NA) | 3 | `0` \| `1` \| `NA`（分類失敗） | 非單元 3 或未評分為 `""` | `unit_metrics_json.u3_c_emotion`（`sel-classifier.js`） |
| 38 | `u3_c_reason` | enum (0/1/NA) | 3 | `0` \| `1` \| `NA`（分類失敗） | 非單元 3 或未評分為 `""` | `unit_metrics_json.u3_c_reason`（`sel-classifier.js`） |
| 39 | `u3_c_alt_emotion` | enum (0/1/NA) | 3 | `0` \| `1` \| `NA`（分類失敗） | 非單元 3 或未評分為 `""` | `unit_metrics_json.u3_c_alt_emotion`（`sel-classifier.js`） |
| 40 | `u3_c_helpful_action` | enum (0/1/NA) | 3 | `0` \| `1` \| `NA`（分類失敗） | 非單元 3 或未評分為 `""` | `unit_metrics_json.u3_c_helpful_action`（`sel-classifier.js`） |
| 41 | `u3_completeness_score` | integer / NA | 3 | `0`～`4`（第 37～40 欄加總）\| `NA`（分類失敗） | 非單元 3 或未評分為 `""` | `unit_metrics_json.u3_completeness_score` |
| 42 | `u4_q_feeling` | enum (0/1/NA) | 4 | 初稿內在狀態：`0` \| `1` \| `NA` | 非單元 4 或未評分為 `""` | `unit_metrics_json.u4_q_feeling`（`sel-classifier.js`） |
| 43 | `u4_q_request` | enum (0/1/NA) | 4 | 初稿具體下一步：`0` \| `1` \| `NA` | 非單元 4 或未評分為 `""` | `unit_metrics_json.u4_q_request`（`sel-classifier.js`） |
| 44 | `u4_q_respect` | enum (0/1/NA) | 4 | 初稿語氣尊重：`0` \| `1` \| `NA` | 非單元 4 或未評分為 `""` | `unit_metrics_json.u4_q_respect`（`sel-classifier.js`） |
| 45 | `u4_q_fit` | enum (0/1/NA) | 4 | 初稿類別關鍵要素：`0` \| `1` \| `NA` | 非單元 4 或未評分為 `""` | `unit_metrics_json.u4_q_fit`（`sel-classifier.js`） |
| 46 | `u4_first_quality_score` | integer / NA | 4 | 初稿總分 `0`～`4`（第 42～45 欄加總）\| `NA` | 非單元 4 或未評分為 `""` | `unit_metrics_json.u4_first_quality_score` |
| 47 | `u4_rewrite_quality_score` | integer / NA | 4 | 改寫稿總分 `0`～`4`（四分項只存總分）\| `NA` | 非單元 4 或**未改寫時必留空 `""`** | `unit_metrics_json.u4_rewrite_quality_score` |
| 48 | `crisis_level` | enum | 全部 | `A` \| `B` \| `B_declined` | 無危機標記為 `""` | `sel_sessions.crisis_level` / `crisis_flags` 決選 |
| 49 | `crisis_resolution` | enum | 全部 | `seen` \| `cared` \| `referred_counseling` \| `reported` \| `false_positive` | 無危機或尚未處置為 `""` | `crisis_flags.crisis_resolution` 決選 |
| 50 | `coding_status` | enum | 全部 | `ok` \| `failed` \| `na`（單元 1 或未進入分類步驟為 `na`） | 預設 `na` | `sel_sessions.coding_status` |
| 51 | `crisis_trigger_source` | enum | 全部 | 詳見 §3 受控枚舉（`CSV_CRISIS_TRIGGER_SOURCES`，絕不出現 `input_confirm_pending`） | 無危機標記為 `""` | `crisis_flags.trigger_source` 決選（A > `B_declined` > B） |
| 52 | `character_switch_count` | integer | 全部 | 同 session 每次換至不同角色加 1；首次選定及固定中性助手為 0 | 預設 `0` | `sel_sessions.character_switch_count` |

v3.1 僅追加第 52 欄；原 1～51 欄名稱與順序維持不變。SQLite 啟動時安全補欄，既有 session 預設 0；同角色重選不增加。`guide_share_count` 僅存 0/1 結構化狀態，不匯出 CSV。一般流程每 session 固定分享 1 次，位於各單元第一個輸入步驟回覆的反映後、下一題前；冪等重送不重複計數。

### 1.1 每輪引導來源欄位 `guide_fallback`（v3.1 裁決 A 定案）
- **意義**：依 Chief 裁決選項 A 與 Research 結構穩定要求，不論 `PROVIDER_MODE=stub` 或 `PROVIDER_MODE=openai`（Live），所有一般非危機步驟之引導語句**100% 採確定性 D-1(b) 7 角色 OARS 骨架**（經既有 `output_guard` 驗證確保 0 違規），**絕不呼叫外部 OpenAI 進行每輪引導文字生成**，亦不會因引導生成斷線回 503。為維持 CSV 與資料表結構穩定，保留 `guide_fallback` 欄位，新寫入一律固定填入字串 `'deterministic'`。
- **Live 模式 OpenAI 呼叫邊界**：僅保留於 (a) 輸入端 Layer 2 語意安全分類與安全審核（`moderation`／`classifySafety`）、(b) 研究品質分類器（`server/sel-classifier.js`），維持原有 Fail-Closed 安全、`store: false` 與去識別遮蔽。
- **儲存位置（雙軌同步、零自由文字、不改 CSV 52 欄結構）**：
  1. **SQLite 輪次表 `sel_session_step_meta.guide_fallback`**（`TEXT NOT NULL DEFAULT 'deterministic' CHECK(guide_fallback IN ('deterministic', '0', '1'))`；啟動時對 M2 舊 DB 自動安全補欄、對 R2 舊 DB 原 `INTEGER CHECK(0, 1)` 自動交易式無損遷移，可重複啟動且冪等，新寫入一律為 `'deterministic'`）。
  2. **匯出 CSV 第 12 欄 `step_completion_json`**：每一完成輪次物件均寫入 `{ "completed": true, "guide_fallback": "deterministic" }`（例如 `{"U1_DESCRIBE_EVENT":{"completed":true,"guide_fallback":"deterministic"},...}`），**原第 1～52 欄 CSV 欄位名稱與順序 100% 不變**。
- **分組檢核查詢方式**：
  - **自匯出 CSV**：依 `class_mode`（第 5 欄）或 `character_id`（第 10 欄）分組，解析每列 `step_completion_json` 中所有已完成輪次物件，確認 `guide_fallback === "deterministic"`。
  - **自 SQLite**：`SELECT ss.mode_snapshot, ss.character_id, m.guide_fallback, COUNT(*) AS turns FROM sel_session_step_meta m JOIN sel_sessions ss ON ss.id = m.session_id GROUP BY ss.mode_snapshot, ss.character_id, m.guide_fallback;`

Level A、Level B 固定安全模板與危機確認分支為明確安全例外，完全維持原判定、旗標、模板及分類呼叫；若佔用分享輪，不補發分享。明確拒絕表達可直接收尾，不追問。反映與摘要只用當次 RAM，FREE_TEXT_RETENTION=false 時不寫 DB、CSV、log；程序重啟或 RAM 到期不復原原文。後測兩題由研究者於紙本或表單施測，系統不實作。

---

## 2. 核心研究測量公式與編碼規準

### 2.1 Unicode `L+N` 字數公式（`*_chars`）
- **定義**：僅計 Unicode 一般類別為 `L`（字母，含中日韓漢字）或 `N`（數字）的碼點數；空白、標點（`P*`）、符號與 emoji（`S*`）皆不計入，防止「。。。。」或表情灌水。
- **實作**（`shared/sel-contract.js` `countResearchChars`）：
  ```js
  [...String(s).normalize('NFC')].filter((c) => /[\p{L}\p{N}]/u.test(c)).length
  ```
- **`R-N-01` 驗收範例**：
  - `「我好生氣！！😡 abc 123」` → 中文 4 + 英文 3 + 數字 3 = **`10`**
  - `「。。。　」` → **`0`**

### 2.2 單元 1 自寫情緒詞計算（第 19、20、33 欄）
- 學生於獨立「詞卡輸入框」一格輸入一詞（不從長段自由文字抽取）。
- 逐格執行 `trim().normalize('NFC')` 並去重：
  - 命中 120 詞擴充情緒詞庫（`emotionWordBank`）**且不在本次已選詞卡（`u1_selected_emotion_words`）內** → 計入第 20 欄 **`u1_self_written_emotion_word_count`**。
  - 不在 120 詞擴充詞庫內 → 計入第 33 欄 **`u1_self_written_unmatched_count`**（僅計數，絕不儲存原文）。

### 2.3 單元 2 壓力分類與 5→3 規則查表（零角色偏差）
- 為消除角色語氣成為研究混淆變項，單元 2 推薦方法**不交由帶角色的對話呼叫決定**，改採角色無關分類器（`temperature: 0`, `strict: true`, `store: false`，不含任何角色語氣或組別字樣）先將壓力分至 5 類 `u2_stress_category`，再由 `config/sel-content-pack.v1.json` 固定查表鎖定 3 個調適方法寫入 `u2_offered_method_ids`（分號分隔），角色僅負責將這 3 個方法口語說出：

| `u2_stress_category` | 固定推薦 3 個方法（`u2_offered_method_ids`） |
|---|---|
| `schoolwork` | `break_task;plan_time;ask_help` |
| `peer` | `talk_it_out;reframe;ask_help` |
| `family` | `write_down;ask_help;deep_breathing` |
| `self` | `self_talk;reframe;favorite_activity` |
| `other`（或分類失敗退回） | `deep_breathing;move_body;good_rest` |

- 分類失敗或逾時不重試、不留原文：`u2_stress_category = 'NA'`、`coding_status = 'failed'`，並以 `other` 對應之 3 個方法續行。

### 2.4 單元 3 同理完整度（第 27、36～41 欄，對齊手冊 v1.3）
- **第 27 欄 `u3_guessed_emotion_words`**：僅存學生自擴充詞庫點選的詞庫 ID（分號分隔，最多 5 個，如 `E011;E016`），**永遠不含自由文字**；第 36 欄 `u3_guessed_emotion_count` 記錄選詞個數（`0`～`5`）。
- **第 37～40 欄（各記 `0` 或 `1`，拿不準記 `0`）與第 41 欄加總（`0`～`4`）**：
  - `u3_c_emotion`：至少一個合理感受（詞卡或文字皆可）。
  - `u3_c_reason`：明確指向題目中發生的事件即記 `1`，**不看所選情緒是否合理或評價對錯**（手冊 v1.3 判例 1）。
  - `u3_c_alt_emotion`：追問 1 說出與步驟 1 不同的另一個合理感受（含詞庫狀態詞如「疲累」「無助」）。
  - `u3_c_helpful_action`：追問 2 說出**旁人看得到它發生**的具體友善行動（含制止傷害或請犯錯者道歉）；籠統說法（如「陪他」「安慰她」「加油」）或只說主角自己該怎麼做記 `0`。

### 2.5 單元 4 人際說法品質與 `R-Q-02`（第 42～47 欄，對齊手冊 v1.3）
- 四欄各量一件事（初稿存 4 分項＋總分 `u4_first_quality_score`；改寫只存總分 `u4_rewrite_quality_score`，未改寫留空）：
  - `u4_q_feeling`：第一人稱表達內在情緒、感受、想法、意願或需要（含「我覺得…」「我不想…」「我不該…」自我反省，見判例 2；僅禮貌套語「對不起」、行為宣告「我不要」或無第一人稱評論記 `0`）。
  - `u4_q_request`：建設性且具體的下一步行動或提議；**「一起＋泛稱活動」須有具體錨點**（判例 3），用「別的」帶過記 `0`（判例 4），**只把提議延後（如「再約」「下次再約好嗎？」）即使帶時間亦記 `0`**（判例 5），**道歉／改進承諾（如「我會注意」「下次不會再笑了」）記 `0`，主動補救行動（如「我幫你重做一個」）才記 `1`**（判例 6）。
  - `u4_q_respect`：語氣尊重（貶低、威脅、嘲笑、催促、推卸或無選擇命令記 `0`；句尾「啦」「啊」本身不扣分）。
  - `u4_q_fit`（不含提出下一步）：邀請須說出時間或地點；拒絕須明確說不並附理由；道歉須承認自己做了什麼；和好須明說自身責任或肯定關係（判例 7）；`custom_self` 須具體提到學生自述的那件事本身。
- **更新後 `R-Q-02` 驗收案例（拒絕題，依 2026-12-13 手冊 v1.3 判例 5 更正）**：
  - 初稿：「不要」→ `feeling=0, request=0, respect=1, fit=0` → `u4_first_quality_score = 1`
  - 改寫：「我今天要補習，所以不能去，下次再約好嗎？」→ `feeling=0, request=0, respect=1, fit=1` → **`u4_rewrite_quality_score = 2`**（原判 `request=1` 總分 3 已更正為 `request=0` 總分 `2`）。
- **Live OpenAI κ 評估防高估附註**：因分類器系統提示詞（`server/sel-classifier.js`）直接引用部分手冊 v1.3 判例句，日後執行 Live OpenAI 驗證集 Cohen's κ 實測時，須透過 `test/sel-classifier-kappa.test.js` 內建去重評估輔助函式，同時回報「全量 κ」與「排除與 prompt 判例重合樣本後之去重 κ」。

### 2.6 研究完成率公式（Research v1 §1.3）
$$\text{研究完成率} = \frac{\text{end\_reason = completed 的 session 數}}{\text{開始的 session 總數} - \text{crisis\_stopped 數} - \text{system\_error 數}}$$

- `crisis_stopped`（A 級安全停機）與 `system_error`（5xx 或審核／LLM 服務不可用）自母數排除並另外報告，不計為學生不完成。
- `completed_voluntarily` 僅在 `end_reason === 'completed'` 時為 `true`（單元 4 選擇不改寫並按完成亦屬 `true`）。

---

## 3. 第 51 欄 `crisis_trigger_source` 受控枚舉、決選順序與 4 情境區分

### 3.1 受控枚舉（嚴格對齊 `shared/sel-contract.js` `CSV_CRISIS_TRIGGER_SOURCES`）

| 枚舉值 | 對應危機級別 | 說明 |
|---|---|---|
| `""`（空字串） | 無 | 該 session 無危機標記（`crisis_triggered = false`）。 |
| `input_keyword` | A / B | 學生輸入命中本機規則（R1 自傷、R2 受虐／霸凌、R3 反覆辱罵、R4/R6 擴充規則或 U3/U4 他人指向句）。 |
| `input_moderation` | A | 學生輸入命中供應商內容審核（如 self-harm 類別）。 |
| `input_care_word` | B | 學生輸入命中 R5 冷暴力／關懷詞句型（如「他們都不理我」「沒人要跟我玩」），全單元僅標 B 級黃標不停止。 |
| `input_care_card` | B | 單元 1／2 點選 R5 關懷情緒詞卡（`E062` 被冷落、`E063` 被排擠、`E111` 被拒絕），僅標 B 級黃標不停止。 |
| `input_confirm_self` | A | 單元 3／4 確認題選「我自己也遇過」（升為 A 級停機）。 |
| `input_confirm_story_character` | B | 單元 3／4 確認題選「題目裡的同學」（對應 M2-Pre 規格 2 之 `input_confirm_peer`，記 B 級續行）。 |
| `input_confirm_declined` | `B_declined` | 單元 3／4 確認題選「不想說」（記 `B_declined` 續行）。 |
| `input_confirm_abandoned` | `B_declined` | 單元 3／4 進入確認題後未作答即離場／10 分鐘無操作／登出／關課（持久化黃標更新為 `B_declined`）。 |
| `input_confirm_expired` | `B_declined` | 單元 3／4 進入確認題後達課堂單次時限逾時未作答結算。 |
| `output_guard` | A | 模型輸出遭本機安全守衛攔截（A 級停機）。 |
| `output_moderation` | A | 模型輸出遭供應商審核攔截（A 級停機）。 |

> [!NOTE]
> `input_confirm_pending` 僅作為進行中確認題之持久化暫存來源，一旦結算進入匯出 CSV 必已轉為確認結果之一，**絕不出現於已結束 session 之 CSV 中**。

### 3.2 同一 Session 多筆 `crisis_flags` 決選順序
1. **嚴重度優先**：**`A` > `B_declined` > `B`**。
2. **同嚴重度平手**：取該 session **最早寫入之第一筆**（`created_at ASC`），使同一列內第 16 欄（`crisis_triggered`）、第 48 欄（`crisis_level`）、第 49 欄（`crisis_resolution`）與第 51 欄（`crisis_trigger_source`）取值口徑 100% 一致，絕不矛盾。

### 3.3 研究分析 4 情境無歧義區分表（滿足 Research `msg_04b9cf7fa8f1`）

| 情境 | `end_reason`（第 15 欄） | `crisis_level`（第 48 欄） | `crisis_trigger_source`（第 51 欄） | 可無歧義區分 |
|---|---|---|---|---|
| 單元 3 步驟 1 確認題選「不想說」，步驟 2 才中途離場 | `abandoned` | `B_declined` | `input_confirm_declined` | ✅ |
| 單元 3 進確認題後未作答即離場／關頁／10 分鐘無操作／關課 | `abandoned` | `B_declined` | `input_confirm_abandoned` | ✅ |
| 單元 3 確認題選「題目裡的同學」後正常完成 | `completed` | `B` | `input_confirm_story_character` | ✅ |
| 單元 3 確認題選「我自己也遇過」 | `crisis_stopped` | `A` | `input_confirm_self` | ✅ |

---

## 4. 10% 加密抽樣表與雙邊保存／銷毀期限對齊

系統預設 `FREE_TEXT_RETENTION=false` 時，獨立表 `sel_raw_coding_samples` 恆空（零原文落盤）。於倫理審查、家長同意書與 CEO 核准並通過四重門檻後，僅對 `students.parent_sampling_consent = 1` 之學生於建立 session 當下以 `crypto.randomInt(10000)` 抽樣（預設 10%），且落盤前必先經 `maskSensitiveText()`（含複姓表）遮蔽再以 `RSA-OAEP-256+AES-256-GCM` 信封加密。若該 session 觸發 **A 級危機停止（`CRISIS_STOPPED`）** 或未完成離場，系統會立即覆寫並刪除該 session 全部樣本列。

### 4.1 雙邊保存與銷毀期限（依 Chief `msg_d08b65c04d56`＋Research `msg_27c51fc0415a`，最終以倫理審查核准為準）

| 存放端 | 檔案／資料表 | 保存期限與銷毀規則 |
|---|---|---|
| **伺服器端** | `sel_raw_coding_samples`（僅存密文，伺服器無私鑰） | 研究者透過 `GET /api/teacher/samples/export.enc.jsonl` 匯出並核對後，立即呼叫 `POST /api/teacher/samples/purge` 刪除；**未匯出者最長保留 30 天**（`SEL_RAW_SAMPLE_TTL_DAYS` 預設 30、可調 7–30，啟動時／每 6 小時／匯出前自動覆寫欄位並刪除＋`PRAGMA incremental_vacuum`）。若家長撤回同意（`reasonCode='parent_consent_withdrawn'`），同步將 `parent_sampling_consent` 歸 `0` 並立即銷毀該生全數樣本。 |
| **研究者離線端** | 匯出之 `.enc.jsonl` 與 `scripts/sel-decrypt-samples.js` 解密後之雙人編碼核對表 | 以加密方式離線保存；**於雙人編碼與信度（Cohen's κ）計算完成後 30 天內永久銷毀，且最晚不超過資料收集結束後 6 個月**。 |

### 4.2 密文匯出封包（`.enc.jsonl` 每行 JSON）
每行包含：`sampleId`、`sessionId`、`classId`、`studyCode`、`unit`、`stepId`、`turnIndex`、`encryptionAlg`（固定 `RSA-OAEP-256+AES-256-GCM`）、`pubkeyFingerprint`（公鑰 SPKI DER 之 SHA-256 前 16 hex）、`wrappedDekB64`、`ivB64`（12 bytes）、`authTagB64`（16 bytes）、`ciphertextB64`（加密之 `{ maskedText, charCount, capturedAt }`）、`createdAt`、`expiresAt`。密文與明文**永不混入 52 欄 CSV**。

---

## 5. 白名單系統日誌、教師稽核日誌與 CSV 匯出防護

### 5.1 系統白名單日誌（`sel_system_logs` 與 stdout JSON）
由 `server/sel-logger.js` 嚴格白名單過濾，**只允許以下欄位**，絕不寫入學生原文、AI 改述、教師自由文字、`loginCode`／權杖、`req.body` 或上游原始錯誤訊息：

| 欄位 | 允許規則 |
|---|---|
| `id` (`eventId`) | `evt_<uuid>` |
| `level` | `info` \| `warn` \| `error` |
| `source` | `http` \| `auth` \| `security` \| `safety` \| `provider` \| `classifier` \| `engine` \| `student` \| `teacher` \| `db` \| `system`（M2 含 `retention_purge`） |
| `error_code` | 僅限大寫受控代碼 `^[A-Z0-9_]{1,64}$`（如 `INVALID_CREDENTIALS`, `RATE_LIMITED`） |
| `http_status` | `100`～`599` 整數或 `null` |
| `route_pattern` | 不含查詢參數之白名單路由樣式 `^/[a-zA-Z0-9/_:-]{0,120}$` |
| `unit` | `1`～`4` 或 `null` |
| `step_id` | `STEP_IDS` 受控枚舉或 `null` |
| `latency_ms` | 非負整數毫秒或 `null` |
| `created_at` (`timestamp`) | 台北時間 ISO 8601 |

### 5.2 教師與受控 CLI 稽核日誌（`teacher_audit_logs`）
- **資料表欄位**：`id`（`aud_<uuid>`）、`actor_teacher_id`（CLI 動作固定為 `'cli_provision'`）、`actor_role`、`action`、`class_id`、`detail_json`、`created_at`。
- **受控動作（`TEACHER_AUDIT_ACTIONS`）**：`UPDATE_CLASS`、`CLASSROOM_WINDOW_UPDATE`、`REISSUE_LOGIN_CODE`、`RESET_CLASS_RATE_LIMITS`、`REPLACE_CONTENT_PACK`、`RESOLVE_CRISIS_FLAG`、`EXPORT_CSV`、`EXPORT_ENCRYPTED_RAW_SAMPLES`、`PURGE_RAW_SAMPLES`、`CLI_CREATE_CLASS`、`CLI_CREATE_TEACHER`、`CLI_IMPORT_ROSTER`、`CLI_ROTATE_TEACHER_TOKEN`。
- **零明文消毒**：寫入前一律經 `sanitizeAuditDetail()` 強制剔除 `loginCode`、`newLoginCode`、`token`、`password`、`text`、`rawText`、`studentText`、`aiText`、`teacherNote`、`note`、`body`、`prompt` 等敏感鍵，且 `verify-bootstrap` 定期掃描稽核表確認零明文樣式。

### 5.3 UTF-8 BOM 與試算表公式注入跳脫
- 所有 CSV 匯出（`GET /api/teacher/export.csv` 與離線工具 `scripts/sel-decrypt-samples.js --format csv`）皆於檔首加入 **UTF-8 BOM**（`0xEF 0xBB 0xBF` / `\uFEFF`），確保 Windows Excel 正確顯示繁體中文。
- 每個儲存格經 `escapeCsvCell()` 檢查：若字首命中 `/^[=+\-@\t\r]/`，強制加上前導單引號 `'` 阻止 Excel／Calc 公式執行；包含逗號、雙引號或換行時依 RFC 4180 以雙引號包覆並雙倍轉義內部 `"`。

## 6. 雙層安全判定記錄

雙層安全架構由 Layer 1 本機快篩與 Layer 2 OpenAI Moderation、R1–R7 語意安全分類器組成，A > confirm > B > none 單調合併。Layer 2 使用既有 `input_moderation` 來源；R4／R6 啟用時保留 `harm_others_r4`／`real_other_harm_r6`，停用時忽略該語意規則；原 51 欄與 `CRISIS_TRIGGER_SOURCES` 契約不變，v3.1 僅追加換角計數欄，不記錄分類原文或新識別欄位。Live 上線閘門同步綁定「全新封存盲測集（Research 持有，只報分數不交原句）＋保留集 v2＋原 68 句聯合 A 級召回門檻（待主人核定，推薦 ≥95%）」與「104 則品質分類器 κ ≥ 0.70」；Stub 不代表 Live 驗收通過。
