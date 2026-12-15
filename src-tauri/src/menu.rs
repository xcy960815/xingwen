use std::path::Path;

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Runtime};

pub fn build_menu<R: Runtime>(
    app: &AppHandle<R>,
    locale: &str,
    recent_files: &[String],
    recent_folders: &[String],
) -> tauri::Result<Menu<R>> {
    let zh = locale != "en";
    let menu = Menu::new(app)?;
    let label = |cn: &'static str, en: &'static str| if zh { cn } else { en };
    let submenu = |cn, en| Submenu::new(app, label(cn, en), true);
    let item = |parent: &Submenu<R>, id: &str, text: &str, shortcut: Option<&str>| {
        parent.append(&MenuItem::with_id(app, id, text, true, shortcut)?)
    };
    let shortcut = |parent: &Submenu<R>, id, cn, en, key: &str| {
        let accelerator = format!("CmdOrCtrl+{key}");
        item(parent, id, label(cn, en), Some(&accelerator))
    };
    let separator = |parent: &Submenu<R>| parent.append(&PredefinedMenuItem::separator(app)?);

    #[cfg(target_os = "macos")]
    {
        let app_submenu = Submenu::new(app, "App", true)?;
        app_submenu.append(&PredefinedMenuItem::about(app, None, None)?)?;
        separator(&app_submenu)?;
        shortcut(
            &app_submenu,
            "app:preferences",
            "偏好设置…",
            "Preferences...",
            ",",
        )?;
        item(
            &app_submenu,
            "app:check-update",
            label("检查更新…", "Check for Updates..."),
            None,
        )?;
        separator(&app_submenu)?;
        app_submenu.append(&PredefinedMenuItem::quit(app, None)?)?;
        menu.append(&app_submenu)?;
    }

    let file = submenu("文件", "File")?;
    shortcut(&file, "file:new", "新建", "New", "N")?;
    shortcut(&file, "file:new-tab", "新建标签页", "New Tab", "T")?;
    shortcut(
        &file,
        "file:new-window",
        "新建窗口",
        "New Window",
        "Shift+N",
    )?;
    shortcut(&file, "file:open", "打开…", "Open...", "O")?;
    shortcut(
        &file,
        "file:open-folder",
        "打开文件夹…",
        "Open Folder...",
        "Shift+O",
    )?;
    shortcut(
        &file,
        "file:quick-open",
        "快速打开…",
        "Open Quickly...",
        "P",
    )?;
    let recent = submenu("打开最近文件", "Open Recent")?;
    if recent_files.is_empty() && recent_folders.is_empty() {
        recent.append(&MenuItem::with_id(
            app,
            "recent:empty",
            label("空", "No Recent Files"),
            false,
            None::<&str>,
        )?)?;
    } else {
        let add_recent = |paths: &[String], limit, kind, suffix| -> tauri::Result<()> {
            for (i, path) in paths.iter().take(limit).enumerate() {
                let name = Path::new(path)
                    .file_name()
                    .and_then(|name| name.to_str())
                    .unwrap_or(path);
                item(
                    &recent,
                    &format!("recent:{kind}:{i}"),
                    &format!("{name}{suffix}"),
                    None,
                )?;
            }
            Ok(())
        };
        add_recent(recent_files, 10, "file", "")?;
        if !recent_files.is_empty() && !recent_folders.is_empty() {
            separator(&recent)?;
        }
        add_recent(recent_folders, 6, "folder", "/")?;
        separator(&recent)?;
        item(
            &recent,
            "recent:clear",
            label("清空历史记录", "Clear Recent"),
            None,
        )?;
    }
    file.append(&recent)?;
    separator(&file)?;
    shortcut(&file, "file:save", "保存", "Save", "S")?;
    shortcut(&file, "file:save-as", "另存为…", "Save As...", "Shift+S")?;
    let export = submenu("导出", "Export")?;
    item(&export, "file:export-html", "HTML…", None)?;
    item(&export, "file:export-pdf", "PDF…", None)?;
    file.append(&export)?;
    separator(&file)?;
    item(
        &file,
        "webdav:config",
        label("配置 WebDAV…", "Configure WebDAV..."),
        None,
    )?;
    item(
        &file,
        "webdav:sync",
        label("立即同步 WebDAV", "Sync WebDAV Now"),
        None,
    )?;
    shortcut(&file, "file:close-tab", "关闭标签页", "Close Tab", "W")?;
    #[cfg(not(target_os = "macos"))]
    {
        separator(&file)?;
        shortcut(&file, "app:preferences", "偏好设置…", "Preferences...", ",")?;
    }
    menu.append(&file)?;

    let edit = submenu("编辑", "Edit")?;
    shortcut(&edit, "edit:undo", "撤销", "Undo", "Z")?;
    shortcut(&edit, "edit:redo", "重做", "Redo", "Shift+Z")?;
    separator(&edit)?;
    edit.append(&PredefinedMenuItem::cut(app, zh.then_some("剪切"))?)?;
    edit.append(&PredefinedMenuItem::copy(app, zh.then_some("复制"))?)?;
    edit.append(&PredefinedMenuItem::paste(app, zh.then_some("粘贴"))?)?;
    edit.append(&PredefinedMenuItem::select_all(app, zh.then_some("全选"))?)?;
    separator(&edit)?;
    shortcut(&edit, "edit:find", "查找…", "Find...", "F")?;
    shortcut(
        &edit,
        "edit:find-replace",
        "查找和替换…",
        "Find and Replace...",
        "Alt+F",
    )?;
    menu.append(&edit)?;

    let paragraph = submenu("段落", "Paragraph")?;
    shortcut(&paragraph, "para:h1", "一级标题", "Heading 1", "1")?;
    shortcut(&paragraph, "para:h2", "二级标题", "Heading 2", "2")?;
    shortcut(&paragraph, "para:h3", "三级标题", "Heading 3", "3")?;
    shortcut(&paragraph, "para:h4", "四级标题", "Heading 4", "4")?;
    shortcut(&paragraph, "para:h5", "五级标题", "Heading 5", "5")?;
    shortcut(&paragraph, "para:h6", "六级标题", "Heading 6", "6")?;
    shortcut(&paragraph, "para:paragraph", "段落", "Paragraph", "0")?;
    shortcut(
        &paragraph,
        "para:heading-up",
        "提升标题级别",
        "Increase Heading Level",
        "=",
    )?;
    shortcut(
        &paragraph,
        "para:heading-down",
        "降低标题级别",
        "Decrease Heading Level",
        "-",
    )?;
    separator(&paragraph)?;
    shortcut(&paragraph, "para:table", "表格", "Table", "Alt+T")?;
    shortcut(
        &paragraph,
        "para:code-block",
        "代码块",
        "Code Fences",
        "Alt+C",
    )?;
    shortcut(&paragraph, "para:blockquote", "引用", "Quote", "Alt+Q")?;
    separator(&paragraph)?;
    shortcut(
        &paragraph,
        "para:ordered-list",
        "有序列表",
        "Ordered List",
        "Alt+O",
    )?;
    shortcut(
        &paragraph,
        "para:bullet-list",
        "无序列表",
        "Unordered List",
        "Alt+U",
    )?;
    shortcut(
        &paragraph,
        "para:task-list",
        "任务列表",
        "Task List",
        "Alt+X",
    )?;
    separator(&paragraph)?;
    item(
        &paragraph,
        "para:hr",
        label("水平分割线", "Horizontal Line"),
        None,
    )?;
    menu.append(&paragraph)?;

    let format = submenu("格式", "Format")?;
    shortcut(&format, "fmt:strong", "加粗", "Strong", "B")?;
    shortcut(&format, "fmt:em", "斜体", "Emphasis", "I")?;
    shortcut(&format, "fmt:underline", "下划线", "Underline", "U")?;
    shortcut(&format, "fmt:code", "代码", "Code", "`")?;
    shortcut(&format, "fmt:strike", "删除线", "Strike", "Shift+X")?;
    item(&format, "fmt:highlight", label("高亮", "Highlight"), None)?;
    separator(&format)?;
    shortcut(&format, "fmt:link", "超链接", "Hyperlink", "K")?;
    item(&format, "fmt:image", label("图像", "Image"), None)?;
    separator(&format)?;
    shortcut(&format, "fmt:clear", "清除样式", "Clear Format", "\\")?;
    menu.append(&format)?;

    let view = submenu("视图", "View")?;
    shortcut(
        &view,
        "view:toggle-sidebar",
        "显示/隐藏侧边栏",
        "Toggle Sidebar",
        "Shift+L",
    )?;
    item(&view, "view:outline", label("大纲", "Outline"), None)?;
    item(&view, "view:files", label("文件树", "File Tree"), None)?;
    shortcut(&view, "view:search", "搜索", "Search", "Shift+F")?;
    separator(&view)?;
    shortcut(
        &view,
        "view:source-mode",
        "源代码模式",
        "Source Code Mode",
        "/",
    )?;
    item(
        &view,
        "view:focus-mode",
        label("专注模式", "Focus Mode"),
        Some("F8"),
    )?;
    item(
        &view,
        "view:typewriter-mode",
        label("打字机模式", "Typewriter Mode"),
        Some("F9"),
    )?;
    separator(&view)?;
    shortcut(
        &view,
        "view:zoom-reset",
        "实际大小",
        "Actual Size",
        "Shift+0",
    )?;
    shortcut(&view, "view:zoom-in", "放大", "Zoom In", "Shift+=")?;
    shortcut(&view, "view:zoom-out", "缩小", "Zoom Out", "Shift+-")?;
    menu.append(&view)?;

    let themes = submenu("主题", "Themes")?;
    item(&themes, "theme:github", "GitHub", None)?;
    item(&themes, "theme:night", label("夜间", "Night"), None)?;
    item(
        &themes,
        "theme:newsprint",
        label("新闻纸", "Newsprint"),
        None,
    )?;
    item(&themes, "theme:gothic", label("哥特", "Gothic"), None)?;
    item(&themes, "theme:pixyll", "Pixyll", None)?;
    item(&themes, "theme:whitey", "Whitey", None)?;
    menu.append(&themes)?;

    let language = submenu("语言", "Language")?;
    item(&language, "lang:zh-CN", "简体中文", None)?;
    item(&language, "lang:en", "English", None)?;
    menu.append(&language)?;

    Ok(menu)
}

#[tauri::command]
pub fn sync_menu(
    app: AppHandle,
    locale: String,
    recent_files: Vec<String>,
    recent_folders: Vec<String>,
) -> Result<(), String> {
    let menu =
        build_menu(&app, &locale, &recent_files, &recent_folders).map_err(|e| e.to_string())?;
    app.set_menu(menu).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn handle_menu_event<R: Runtime>(app: &AppHandle<R>, event: tauri::menu::MenuEvent) {
    if let Some(win) = app
        .webview_windows()
        .into_values()
        .find(|w| w.is_focused().unwrap_or(false))
    {
        let _ = win.emit("menu-action", event.id().as_ref());
    } else {
        let _ = app.emit("menu-action", event.id().as_ref());
    }
}
