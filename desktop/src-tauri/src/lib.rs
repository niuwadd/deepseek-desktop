use std::io::{BufRead, BufReader};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, RunEvent, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_notification::NotificationExt;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

const PORT: u16 = 3080;
const SERVER_URL: &str = "http://127.0.0.1:3080/";
const NOTIFY_MARKER: &str = "__DSH_NOTIFY__";

/// The spawned `dsh web` process, owned for the lifetime of the app.
struct RuntimeChild(Mutex<Option<Child>>);

/// Resolved runtime launch paths.
struct RuntimePaths {
    node: PathBuf,
    bin: PathBuf,
    cwd: PathBuf,
    patch: PathBuf,
}

/// The repository root, derived from the crate location (`desktop/src-tauri`),
/// used only for the dev fallback when no bundled runtime is present.
fn repo_root() -> PathBuf {
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    dunce::canonicalize(manifest.join("../..").join("deepseek-harness"))
        .unwrap_or_else(|_| manifest.join("../..").join("deepseek-harness"))
}

/// Resolve the runtime launch paths. A packaged build reads the bundled
/// `runtime/` resources; a dev run falls back to the in-repo built `apps/cli`
/// and the system Node.
fn resolve_runtime(app: &AppHandle) -> RuntimePaths {
    let resource_dir = app.path().resource_dir().unwrap_or_default();
    let bundled_dsh = resource_dir.join("runtime").join("dsh");
    let bundled_node = resource_dir.join("runtime").join("node").join("node.exe");
    let bundled_bin = bundled_dsh
        .join("node_modules")
        .join("@deepseek-ai")
        .join("dsh")
        .join("lib")
        .join("bin.js");
    let bundled_patch = resource_dir.join("runtime").join("cordis.patch.yml");
    if bundled_node.is_file() && bundled_bin.is_file() {
        return RuntimePaths {
            node: bundled_node,
            bin: bundled_bin,
            cwd: bundled_dsh,
            patch: bundled_patch,
        };
    }
    let root = repo_root();
    RuntimePaths {
        node: PathBuf::from("node"),
        bin: root.join("apps").join("cli").join("lib").join("bin.js"),
        cwd: root,
        patch: PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("runtime")
            .join("cordis.patch.yml"),
    }
}

fn spawn_runtime(paths: &RuntimePaths, app: &AppHandle) -> std::io::Result<Child> {
    let mut command = Command::new(&paths.node);
    command
        .arg(&paths.bin)
        .arg("web")
        .arg("--port")
        .arg(PORT.to_string())
        .arg("--patch")
        .arg(&paths.patch)
        .current_dir(&paths.cwd)
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    // node.exe is a console-subsystem binary; without this flag Windows gives
    // it a fresh console window when spawned from the windowed app.
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    let mut child = command.spawn()?;

    if let Some(stdout) = child.stdout.take() {
        let app = app.clone();
        std::thread::spawn(move || watch_stdout(stdout, app));
    }

    Ok(child)
}

fn watch_stdout(stdout: ChildStdout, app: AppHandle) {
    let reader = BufReader::new(stdout);
    for line in reader.lines() {
        let Ok(line) = line else { break };
        if line.starts_with(NOTIFY_MARKER) {
            let hidden = app
                .get_webview_window("main")
                .map(|window| !window.is_visible().unwrap_or(true))
                .unwrap_or(true);
            if hidden {
                let _ = app
                    .notification()
                    .builder()
                    .title("DeepSeek Harness")
                    .body("任务完成")
                    .show();
            }
        }
    }
}

fn wait_ready(timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if TcpStream::connect(("127.0.0.1", PORT)).is_ok() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    false
}

fn stop_runtime(state: &State<'_, RuntimeChild>) {
    if let Some(mut child) = state.0.lock().unwrap().take() {
        let pid = child.id();
        if cfg!(windows) {
            let mut kill = Command::new("taskkill");
            kill.args(["/PID", &pid.to_string(), "/T", "/F"])
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            #[cfg(windows)]
            kill.creation_flags(0x0800_0000);
            let _ = kill.status();
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn tray_icon() -> Image<'static> {
    Image::from_bytes(include_bytes!("../icons/icon.png")).expect("failed to decode tray icon")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_notification::init())
        .manage(RuntimeChild(Mutex::new(None)))
        .setup(|app| {
            let paths = resolve_runtime(app.handle());
            let child = spawn_runtime(&paths, app.handle()).expect("failed to spawn dsh runtime");
            app.state::<RuntimeChild>().0.lock().unwrap().replace(child);

            if !wait_ready(Duration::from_secs(60)) {
                eprintln!("dsh runtime did not become ready on port {PORT}");
            }

            WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::External(SERVER_URL.parse().expect("valid server url")),
            )
            .title("DeepSeek Harness")
            .inner_size(1280.0, 800.0)
            .build()?;

            let show = MenuItem::with_id(app, "show", "显示窗口", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;

            TrayIconBuilder::with_id("main-tray")
                .icon(tray_icon())
                .tooltip("DeepSeek Harness")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().0.as_str() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => {
                        stop_runtime(&app.state::<RuntimeChild>());
                        app.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building dsh desktop")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                stop_runtime(&app.state::<RuntimeChild>());
            }
        });
}
