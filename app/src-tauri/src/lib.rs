// 《小狸花陪你過日子》Tauri v2 主程式庫進入點

use tauri::Manager;

/// 回傳 tauri-plugin-sql 在本裝置上實際使用的 SQLite 資料庫路徑（供 M5 Widget 路徑交叉核對）
#[tauri::command]
fn get_sqlite_db_path(app: tauri::AppHandle) -> Result<String, String> {
    let config_dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("無法取得 app_config_dir：{e}"))?;
    Ok(config_dir
        .join("xiaolihua.db")
        .to_string_lossy()
        .into_owned())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // 註冊 SQLite 外掛，供前端與原生 Kotlin Widget 共用本機資料庫
        .plugin(tauri_plugin_sql::Builder::default().build())
        .invoke_handler(tauri::generate_handler![get_sqlite_db_path])
        .run(tauri::generate_context!())
        .expect("啟動《小狸花陪你過日子》時發生錯誤");
}
