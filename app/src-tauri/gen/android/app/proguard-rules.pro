# 《小狸花陪你過日子》Release R8／ProGuard 保留規則
# 保留 WebView JavascriptInterface 與原生接收器／小工具類別，避免混淆或裁切

-keepattributes JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class tw.xiaolihua.calendar.XiaolihuaJsBridge { *; }
-keep class tw.xiaolihua.calendar.MainActivity { *; }
-keep class tw.xiaolihua.calendar.CalendarIntentHelper { *; }
-keep class tw.xiaolihua.calendar.RecurrenceExpander { *; }
-keep class tw.xiaolihua.calendar.widget.** { *; }
-keep class tw.xiaolihua.calendar.reminder.** { *; }
-keep class tw.xiaolihua.calendar.alarm.** { *; }
-keep class tw.xiaolihua.calendar.steps.** { *; }

# 保留行號以利 Play Console 崩潰堆疊還原
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
