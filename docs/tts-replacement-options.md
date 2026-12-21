# 語音替代方案評估（只評估，未實作）

查詢日期：2026-12-19；金額為 USD。官方列 `tts-1`、`tts-1-hd`、`gpt-4o-mini-tts` 系列於 2027-01-06 停用，推薦 `gpt-realtime-2.1-mini`。[官方停用表](https://developers.openai.com/api/docs/deprecations)

| 方案 | 做法與估計工時（含 mock、整合、PM 驗收修正） | 每千中文字費用 | 聲音、延遲與風險 |
| --- | --- | --- | --- |
| Realtime mini（推薦後續方案） | 保留文字聊天，伺服器另開 WebSocket session，把已完成文字交給 `gpt-realtime-2.1-mini` 朗讀，收音訊事件、轉存音檔；做取消、逾時、用量記錄。約 4–7 人日。 | 官方每千字價查不到；每百萬文字輸入 tokens $0.60、音訊輸出 tokens $20。每千字成本公式為 `(0.60 × T + 20 × A) / 1,000,000`，T 含提示詞、A 為該千字實際音訊 tokens，須日後核准試錄才能估準。 | 可串流降低首段等待；仍需等文字回覆完成。聲音即使同名也不能保證維持角色原聲；需逐角色試聽。模型可能改寫原文，需控制朗讀指令並核對逐字稿。連線、格式、取消與費用上限都要新增處理。 |
| `gpt-audio-1.5` | 以支援音訊輸出的 Chat Completions 建立伺服器轉接器，收回音訊並存檔；約 3–5 人日。 | 官方每千字價查不到；每百萬文字輸入 tokens $2.50、音訊輸出 tokens $64。同上用實際 T、A 計算，未含其他輸出 tokens。 | 請求／回應較接近現有流程；完整檔案等候較長，實測延遲查不到。原聲、口音、逐字一致性都需驗收，單位音訊 token 價高於 mini。 |
| 本次裝置朗讀 | 使用現有保底，不加新雲端模型；跨裝置驗收約 0.5–1 人日。 | 應用端雲端 API 費 $0；裝置／系統語音是否需連線依平台。 | 通常少一道應用伺服器網路等待；沒有中文語音則只顯示文字。角色聲音會改成裝置聲音，已明示標籤。 |

費率來源：[官方價格](https://developers.openai.com/api/docs/pricing)。工時與延遲判斷為本專案工程估計，未進行付費測量；無官方固定字數與音訊 token 換算率，因此不宣稱每千中文字固定價格。[Realtime 連線方式](https://developers.openai.com/api/docs/guides/realtime)、[session 與音訊事件](https://developers.openai.com/api/docs/guides/realtime-conversations)。

推薦先於 12/23 前審查本次保底，PM 驗收後由主人核准上線；另排 Realtime mini 的獨立遷移，保留文字聊天與已存音檔。不能只把 `/audio/speech` 的 model 改名；要改連線、事件與音訊處理。本次沒有寫第二步遷移程式。
