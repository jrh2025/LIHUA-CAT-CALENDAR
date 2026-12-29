# prototype 原型說明

`index.html` 是 MVP 原型單檔（圖片內嵌，約 7 MB），瀏覽器直接開啟即可，離線可跑。

- 已實作：翻月與 12 月場景、農曆／節氣／假日／民俗日、宜忌、行程新增／完成／刪除（記憶體，重新整理回範例）、字體三段、貓動畫狀態機與喵聲合成、天氣卡與五城市切換（2026-12-29 13:57 快照資料，非即時）、Widget 2×2／4×2 預覽。
- 關鍵程式位置（搜尋函式名）：`toLunar` 農曆、`solarTermOf` 節氣、`yijiOf` 宜忌、`holidayOf` 假日、`THEMES`＋`sceneSVG` 場景、`POSES`＋`startState/chooseNext/updateCat` 貓動畫、`meowSound` 喵聲、`WX`＋`wxInfo`＋`locateCity` 天氣、`renderCalendar/renderPanel/renderWidgets` 畫面。
- 與正式版差異：行程不持久化、天氣非即時、Widget 為預覽非原生、提醒未實作。

## 最新版說明（2026-12-29 下午重新打包）

本檔為原型 Space 最新版 export：名稱統一《小狸花陪你過日子》、對話泡泡避讓標籤、地面帶（58px）＋貓腳步線離底 60px／按鈕頂 50px、走動全寬避開按鈕、翻滾錨點抬到地面帶上緣。天氣仍為快照（正式版接即時 API），行程只存在記憶體。
