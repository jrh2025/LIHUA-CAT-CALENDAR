package tw.xiaolihua.calendar

import android.content.Context
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import tw.xiaolihua.calendar.widget.LihuaWidgetProvider
import tw.xiaolihua.calendar.widget.WidgetDbReader

/**
 * 提供 WebView 前端呼叫原生小工具更新與 SQLite 讀取診斷之橋接介面
 */
private class WidgetJsBridge(private val appContext: Context) {
    /** 重新繪製所有桌面小工具並回傳最新 SQLite 讀取結果 JSON */
    @JavascriptInterface
    fun refreshWidgets(): String {
        val updatedCount = LihuaWidgetProvider.triggerUpdate(appContext)
        val snapshot = WidgetDbReader.readSnapshot(appContext)
        return WidgetDbReader.toJsonString(snapshot, updatedCount)
    }

    /** 僅檢查原生 Kotlin 端能否唯讀開啟 Tauri SQLite 並回傳 JSON */
    @JavascriptInterface
    fun inspectSqliteForWidget(): String {
        val snapshot = WidgetDbReader.readSnapshot(appContext)
        return WidgetDbReader.toJsonString(snapshot)
    }
}

class MainActivity : TauriActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
    }

    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        // 掛載原生橋接物件供 M5 Widget SQLite Spike 驗證使用
        webView.addJavascriptInterface(WidgetJsBridge(applicationContext), "XiaolihuaNative")
    }
}
