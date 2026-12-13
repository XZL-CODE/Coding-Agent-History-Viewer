//! Runtime state and read-only data-source path resolution.

use crate::external::ExternalStore;
use crate::indexer::AppIndex;
use crate::models::{Agent, SettingsInput};
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::async_runtime::{Mutex as AsyncMutex, RwLock};
use tauri::{AppHandle, Manager};

pub struct AppState {
    /// The current in-memory index. Readers clone the `Arc` and never wait for a rebuild.
    pub index: RwLock<Option<Arc<AppIndex>>>,
    /// Serializes index builds so concurrent commands share one build instead of racing.
    pub build_lock: AsyncMutex<()>,
    /// Imported external Markdown sessions. Never part of the index; `Arc` so commands can move
    /// a handle into `spawn_blocking`.
    pub external: Arc<std::sync::Mutex<ExternalStore>>,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            index: RwLock::new(None),
            build_lock: AsyncMutex::new(()),
            external: Arc::new(std::sync::Mutex::new(ExternalStore::new())),
        }
    }
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Debug, Clone)]
pub struct ClaudeDataPaths {
    pub root: PathBuf,
    pub history: PathBuf,
    pub projects: PathBuf,
    pub sessions: PathBuf,
}

#[derive(Debug, Clone)]
pub struct CodexDataPaths {
    pub root: PathBuf,
    pub history: PathBuf,
    pub sessions: PathBuf,
    pub archived_sessions: PathBuf,
}

/// The Antigravity source: Antigravity CLI and the retired Gemini CLI share `~/.gemini`.
#[derive(Debug, Clone)]
pub struct GeminiDataPaths {
    pub root: PathBuf,
    /// Antigravity CLI input history: one line per prompt with its workspace.
    pub antigravity_history: PathBuf,
    /// Antigravity CLI conversations, `brain/<conversation id>/.system_generated/logs/`.
    pub antigravity_brain: PathBuf,
    /// Antigravity CLI `cache/last_conversations.json`: workspace to its latest conversation.
    pub antigravity_last_conversations: PathBuf,
    /// Gemini CLI sessions, `tmp/<project>/chats/`.
    pub gemini_tmp: PathBuf,
    /// Gemini CLI `projects.json`: project path to its directory name under `tmp/`.
    pub gemini_projects: PathBuf,
}

impl GeminiDataPaths {
    /// The standard layout below one `~/.gemini`-style root.
    pub fn under(root: PathBuf) -> Self {
        let antigravity_cli = root.join("antigravity-cli");
        Self {
            antigravity_history: antigravity_cli.join("history.jsonl"),
            antigravity_brain: antigravity_cli.join("brain"),
            antigravity_last_conversations: antigravity_cli
                .join("cache")
                .join("last_conversations.json"),
            gemini_tmp: root.join("tmp"),
            gemini_projects: root.join("projects.json"),
            root,
        }
    }
}

/// The Grok Build source: the TUI and Grok CLI under `~/.grok`, the old Cursor CLI and the
/// agent transcripts under `~/.cursor`, and the desktop app's data directory.
#[derive(Debug, Clone)]
pub struct GrokDataPaths {
    pub grok_root: PathBuf,
    /// TUI 2.x sessions, `agent-host/sessions/<session id>/`.
    pub tui_sessions: PathBuf,
    /// TUI 2.x transcripts, `agent-host/projects/<slug>/agent-transcripts/`.
    pub tui_projects: PathBuf,
    /// Grok CLI 1.x sessions and every version's `prompt_history.jsonl`, `sessions/<cwd>/`.
    pub cli_sessions: PathBuf,
    /// `~/.cursor`, and on Linux also `~/.config/cursor`: old Cursor CLI chats under `chats/`,
    /// agent transcripts under `projects/<slug>/agent-transcripts/`.
    pub cursor_roots: Vec<PathBuf>,
    /// The desktop app's data directory, still named `Cursor`.
    pub desktop_root: PathBuf,
}

impl GrokDataPaths {
    pub fn under(grok_root: PathBuf, cursor_roots: Vec<PathBuf>, desktop_root: PathBuf) -> Self {
        let agent_host = grok_root.join("agent-host");
        Self {
            tui_sessions: agent_host.join("sessions"),
            tui_projects: agent_host.join("projects"),
            cli_sessions: grok_root.join("sessions"),
            grok_root,
            cursor_roots,
            desktop_root,
        }
    }

    /// The desktop app's global database: sessions and their messages.
    pub fn desktop_db(&self) -> PathBuf {
        self.desktop_root
            .join("User")
            .join("globalStorage")
            .join("state.vscdb")
    }

    /// One directory per opened folder, each naming its folder and its sessions.
    pub fn desktop_workspaces(&self) -> PathBuf {
        self.desktop_root.join("User").join("workspaceStorage")
    }
}

/// The DeepSeek Harness source: `dsh` session logs under `~/.dsh`.
#[derive(Debug, Clone)]
pub struct DeepSeekDataPaths {
    pub root: PathBuf,
    /// `sessions/<project dir>/<session dir>/session*.jsonl[.zstd]`.
    pub sessions: PathBuf,
}

impl DeepSeekDataPaths {
    pub fn under(root: PathBuf) -> Self {
        Self {
            sessions: root.join("sessions"),
            root,
        }
    }
}

/// The Freehand source: one directory per session under `~/.freehand/sessions`.
#[derive(Debug, Clone)]
pub struct FreehandDataPaths {
    pub root: PathBuf,
    /// `sessions/<session id>/`: `session.json`, `config.json`, `log/journal.jsonl`, ...
    pub sessions: PathBuf,
}

impl FreehandDataPaths {
    pub fn under(root: PathBuf) -> Self {
        Self {
            sessions: root.join("sessions"),
            root,
        }
    }
}

#[derive(Debug, Clone)]
pub struct DataPaths {
    pub claude: ClaudeDataPaths,
    pub codex: CodexDataPaths,
    pub gemini: GeminiDataPaths,
    pub grok: GrokDataPaths,
    pub deepseek: DeepSeekDataPaths,
    pub freehand: FreehandDataPaths,
    /// Sources the user turned off in settings; the index does not scan them.
    pub hidden_agents: Vec<Agent>,
}

impl DataPaths {
    /// Whether the index scans this source.
    pub fn shows(&self, agent: Agent) -> bool {
        !self.hidden_agents.contains(&agent)
    }

    /// Whether this machine has a place where the source keeps its history. Turned-off sources
    /// count too: their data is still on the machine.
    pub fn source_found(&self, agent: Agent) -> bool {
        match agent {
            Agent::Claude => self.claude.history.is_file() || self.claude.projects.is_dir(),
            Agent::Codex => {
                self.codex.history.is_file()
                    || self.codex.sessions.is_dir()
                    || self.codex.archived_sessions.is_dir()
            }
            Agent::Antigravity => {
                self.gemini.antigravity_history.is_file()
                    || self.gemini.antigravity_brain.is_dir()
                    || self.gemini.gemini_tmp.is_dir()
            }
            Agent::Grok => {
                self.grok.grok_root.is_dir()
                    || self.grok.cursor_roots.iter().any(|root| root.is_dir())
                    || self.grok.desktop_db().is_file()
            }
            // Profiles keep their own `sessions/` below the root.
            Agent::DeepSeek => self.deepseek.root.is_dir(),
            Agent::Freehand => self.freehand.sessions.is_dir(),
        }
    }

    /// The directory named for a source when none of them has any history.
    pub fn source_root(&self, agent: Agent) -> &Path {
        match agent {
            Agent::Claude => &self.claude.root,
            Agent::Codex => &self.codex.root,
            Agent::Antigravity => &self.gemini.root,
            Agent::Grok => &self.grok.grok_root,
            Agent::DeepSeek => &self.deepseek.root,
            Agent::Freehand => &self.freehand.root,
        }
    }
}

/// Environment the data roots default from; [`resolve_from_settings`] reads the real one.
#[derive(Debug, Clone, Default)]
pub struct DataRootEnv {
    pub codex_home: Option<OsString>,
    pub grok_home: Option<OsString>,
    pub dsh_home: Option<OsString>,
    pub freehand_home: Option<OsString>,
    pub home: Option<PathBuf>,
    /// The system's application data directory (`~/Library/Application Support`, `%APPDATA%`,
    /// `$XDG_CONFIG_HOME` or `~/.config`).
    pub config_dir: Option<PathBuf>,
}

fn project_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
}

fn legacy_settings_path() -> PathBuf {
    project_root().join("settings.json")
}

pub fn config_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|dir| dir.join("settings.json"))
        .map_err(|error| format!("Unable to locate the application config directory: {error}"))
}

fn read_settings_file(path: &Path) -> SettingsInput {
    fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

/// Prefer the app config file but retain the original repository-local development fallback.
pub fn load_settings(app: &AppHandle) -> (SettingsInput, PathBuf) {
    let primary = config_file_path(app).ok();
    if let Some(path) = &primary {
        if path.is_file() {
            return (read_settings_file(path), path.clone());
        }
    }
    let legacy = legacy_settings_path();
    if legacy.is_file() {
        return (read_settings_file(&legacy), legacy);
    }
    (SettingsInput::default(), primary.unwrap_or(legacy))
}

pub fn save_settings(app: &AppHandle, settings: &SettingsInput) -> Result<PathBuf, String> {
    let path = config_file_path(app)?;
    if let Some(directory) = path.parent() {
        fs::create_dir_all(directory)
            .map_err(|error| format!("Unable to create the config directory: {error}"))?;
    }
    let file = fs::File::create(&path)
        .map_err(|error| format!("Unable to write the settings file: {error}"))?;
    serde_json::to_writer_pretty(file, settings)
        .map_err(|error| format!("Unable to serialize settings: {error}"))?;
    Ok(path)
}

/// Pure resolver used by tests. Explicit settings win, then CODEX_HOME, then ~/.codex; the
/// Antigravity root is the explicit setting, then ~/.gemini.
pub fn resolve_from_settings_with(
    settings: &SettingsInput,
    codex_home: Option<OsString>,
    home: Option<PathBuf>,
) -> Result<DataPaths, String> {
    resolve_from_settings_env(
        settings,
        &DataRootEnv {
            codex_home,
            grok_home: None,
            dsh_home: None,
            freehand_home: None,
            config_dir: home.as_ref().map(|home| home.join(".config")),
            home,
        },
    )
}

/// Every root: the explicit setting, then the environment variable where the agent has one,
/// then the default under the home or application data directory.
pub fn resolve_from_settings_env(
    settings: &SettingsInput,
    env: &DataRootEnv,
) -> Result<DataPaths, String> {
    let codex_home = env.codex_home.clone();
    let home = env.home.clone();
    let claude_root = if settings.claude_data_dir.trim().is_empty() {
        home.as_ref()
            .map(|path| path.join(".claude"))
            .ok_or_else(|| "Unable to locate ~/.claude; configure claudeDataDir.".to_string())?
    } else {
        PathBuf::from(settings.claude_data_dir.trim())
    };

    let claude_pick = |explicit: &str, child: &str| {
        if explicit.trim().is_empty() {
            claude_root.join(child)
        } else {
            PathBuf::from(explicit.trim())
        }
    };

    let codex_root = if !settings.codex_data_dir.trim().is_empty() {
        PathBuf::from(settings.codex_data_dir.trim())
    } else if let Some(path) = codex_home.filter(|path| !path.is_empty()) {
        PathBuf::from(path)
    } else {
        home.as_ref()
            .map(|path| path.join(".codex"))
            .ok_or_else(|| "Unable to locate ~/.codex; configure codexDataDir.".to_string())?
    };

    let gemini_root = if !settings.gemini_data_dir.trim().is_empty() {
        PathBuf::from(settings.gemini_data_dir.trim())
    } else {
        home.as_ref()
            .map(|path| path.join(".gemini"))
            .ok_or_else(|| "Unable to locate ~/.gemini; configure geminiDataDir.".to_string())?
    };

    let grok_root = if !settings.grok_data_dir.trim().is_empty() {
        PathBuf::from(settings.grok_data_dir.trim())
    } else if let Some(path) = env.grok_home.clone().filter(|path| !path.is_empty()) {
        PathBuf::from(path)
    } else {
        home.as_ref()
            .map(|path| path.join(".grok"))
            .ok_or_else(|| "Unable to locate ~/.grok; configure grokDataDir.".to_string())?
    };
    let cursor_roots = if !settings.cursor_data_dir.trim().is_empty() {
        vec![PathBuf::from(settings.cursor_data_dir.trim())]
    } else {
        let home = home
            .as_ref()
            .ok_or_else(|| "Unable to locate ~/.cursor; configure cursorDataDir.".to_string())?;
        let mut roots = vec![home.join(".cursor")];
        if cfg!(target_os = "linux") {
            roots.push(home.join(".config").join("cursor"));
        }
        roots
    };
    let desktop_root = if !settings.cursor_app_data_dir.trim().is_empty() {
        PathBuf::from(settings.cursor_app_data_dir.trim())
    } else {
        env.config_dir
            .as_ref()
            .map(|path| path.join("Cursor"))
            .ok_or_else(|| {
                "Unable to locate the Grok Build app data; configure cursorAppDataDir.".to_string()
            })?
    };

    let dsh_root = if !settings.dsh_data_dir.trim().is_empty() {
        PathBuf::from(settings.dsh_data_dir.trim())
    } else if let Some(path) = env.dsh_home.clone().filter(|path| !path.is_empty()) {
        PathBuf::from(path)
    } else {
        home.as_ref()
            .map(|path| path.join(".dsh"))
            .ok_or_else(|| "Unable to locate ~/.dsh; configure dshDataDir.".to_string())?
    };

    let freehand_root = if !settings.freehand_data_dir.trim().is_empty() {
        PathBuf::from(settings.freehand_data_dir.trim())
    } else if let Some(path) = env.freehand_home.clone().filter(|path| !path.is_empty()) {
        PathBuf::from(path)
    } else {
        home.as_ref()
            .map(|path| path.join(".freehand"))
            .ok_or_else(|| "Unable to locate ~/.freehand; configure freehandDataDir.".to_string())?
    };

    Ok(DataPaths {
        claude: ClaudeDataPaths {
            root: claude_root.clone(),
            history: claude_pick(&settings.history_file, "history.jsonl"),
            projects: claude_pick(&settings.projects_dir, "projects"),
            sessions: claude_pick(&settings.sessions_dir, "sessions"),
        },
        codex: CodexDataPaths {
            history: codex_root.join("history.jsonl"),
            sessions: codex_root.join("sessions"),
            archived_sessions: codex_root.join("archived_sessions"),
            root: codex_root,
        },
        gemini: GeminiDataPaths::under(gemini_root),
        grok: GrokDataPaths::under(grok_root, cursor_roots, desktop_root),
        deepseek: DeepSeekDataPaths::under(dsh_root),
        freehand: FreehandDataPaths::under(freehand_root),
        hidden_agents: visible_hidden_agents(&settings.hidden_agents),
    })
}

/// The hidden list as the index applies it: hiding every source would leave nothing to show, so
/// that case shows them all.
pub fn visible_hidden_agents(hidden: &[Agent]) -> Vec<Agent> {
    if Agent::ALL.iter().all(|agent| hidden.contains(agent)) {
        return Vec::new();
    }
    let mut hidden: Vec<Agent> = Agent::ALL
        .into_iter()
        .filter(|agent| hidden.contains(agent))
        .collect();
    hidden.dedup();
    hidden
}

pub fn resolve_from_settings(settings: &SettingsInput) -> Result<DataPaths, String> {
    resolve_from_settings_env(
        settings,
        &DataRootEnv {
            codex_home: std::env::var_os("CODEX_HOME"),
            grok_home: std::env::var_os("GROK_HOME"),
            dsh_home: std::env::var_os("DSH_HOME"),
            freehand_home: std::env::var_os("FREEHAND_HOME"),
            home: dirs::home_dir(),
            config_dir: dirs::config_dir(),
        },
    )
}

pub fn resolve_data_paths(app: &AppHandle) -> Result<DataPaths, String> {
    let (settings, _) = load_settings(app);
    resolve_from_settings(&settings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn any_single_source_counts_as_found() {
        let home = std::env::temp_dir().join(format!(
            "cc-history-state-sources-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|elapsed| elapsed.as_nanos())
                .unwrap_or(0)
        ));
        fs::create_dir_all(&home).unwrap();
        let paths = resolve_from_settings_with(&SettingsInput::default(), None, Some(home.clone()))
            .unwrap();
        assert!(Agent::ALL.iter().all(|&agent| !paths.source_found(agent)));
        assert_eq!(paths.source_root(Agent::Freehand), home.join(".freehand"));

        // A Freehand-only machine: no Claude Code or Codex history at all.
        fs::create_dir_all(home.join(".freehand").join("sessions")).unwrap();
        let found: Vec<Agent> = Agent::ALL
            .into_iter()
            .filter(|&agent| paths.source_found(agent))
            .collect();
        assert_eq!(found, [Agent::Freehand]);

        // Turned-off sources still count as found.
        let mut hidden = paths.clone();
        hidden.hidden_agents = vec![Agent::Freehand];
        assert!(hidden.source_found(Agent::Freehand));

        fs::create_dir_all(home.join(".dsh")).unwrap();
        assert!(paths.source_found(Agent::DeepSeek));
        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn old_settings_shape_migrates_with_empty_codex_dir() {
        let value = r#"{
          "claudeDataDir": "/synthetic/claude",
          "historyFile": "",
          "projectsDir": "",
          "sessionsDir": ""
        }"#;
        let settings: SettingsInput = serde_json::from_str(value).unwrap();
        assert_eq!(settings.claude_data_dir, "/synthetic/claude");
        assert!(settings.codex_data_dir.is_empty());
    }

    #[test]
    fn codex_root_precedence_is_setting_then_env_then_home() {
        let mut settings = SettingsInput::default();
        let home = Some(PathBuf::from("/synthetic/home"));

        let from_home = resolve_from_settings_with(&settings, None, home.clone()).unwrap();
        assert_eq!(
            from_home.codex.root,
            PathBuf::from("/synthetic/home/.codex")
        );

        let from_env = resolve_from_settings_with(
            &settings,
            Some(OsString::from("/synthetic/env-codex")),
            home.clone(),
        )
        .unwrap();
        assert_eq!(from_env.codex.root, PathBuf::from("/synthetic/env-codex"));

        assert_eq!(
            from_home.gemini.root,
            PathBuf::from("/synthetic/home/.gemini")
        );
        assert_eq!(
            from_home.gemini.antigravity_brain,
            PathBuf::from("/synthetic/home/.gemini/antigravity-cli/brain")
        );

        settings.codex_data_dir = "/synthetic/setting-codex".to_string();
        settings.gemini_data_dir = "/synthetic/setting-gemini".to_string();
        let explicit = resolve_from_settings_with(
            &settings,
            Some(OsString::from("/synthetic/env-codex")),
            home,
        )
        .unwrap();
        assert_eq!(
            explicit.codex.root,
            PathBuf::from("/synthetic/setting-codex")
        );
        assert_eq!(
            explicit.gemini.gemini_tmp,
            PathBuf::from("/synthetic/setting-gemini/tmp")
        );
    }

    #[test]
    fn grok_roots_follow_setting_then_env_then_home() {
        let mut settings = SettingsInput::default();
        let env = DataRootEnv {
            codex_home: None,
            grok_home: Some(OsString::from("/synthetic/env-grok")),
            dsh_home: None,
            freehand_home: None,
            home: Some(PathBuf::from("/synthetic/home")),
            config_dir: Some(PathBuf::from("/synthetic/appdata")),
        };
        let from_env = resolve_from_settings_env(&settings, &env).unwrap();
        assert_eq!(
            from_env.grok.grok_root,
            PathBuf::from("/synthetic/env-grok")
        );
        assert_eq!(
            from_env.grok.tui_sessions,
            PathBuf::from("/synthetic/env-grok/agent-host/sessions")
        );
        assert_eq!(
            from_env.grok.cursor_roots[0],
            PathBuf::from("/synthetic/home/.cursor")
        );
        assert_eq!(
            from_env.grok.desktop_db(),
            PathBuf::from("/synthetic/appdata/Cursor/User/globalStorage/state.vscdb")
        );

        let from_home = resolve_from_settings_env(
            &settings,
            &DataRootEnv {
                grok_home: None,
                ..env.clone()
            },
        )
        .unwrap();
        assert_eq!(
            from_home.grok.grok_root,
            PathBuf::from("/synthetic/home/.grok")
        );

        settings.grok_data_dir = "/synthetic/setting-grok".to_string();
        settings.cursor_data_dir = "/synthetic/setting-cursor".to_string();
        settings.cursor_app_data_dir = "/synthetic/setting-app".to_string();
        let explicit = resolve_from_settings_env(&settings, &env).unwrap();
        assert_eq!(
            explicit.grok.grok_root,
            PathBuf::from("/synthetic/setting-grok")
        );
        assert_eq!(
            explicit.grok.cursor_roots,
            vec![PathBuf::from("/synthetic/setting-cursor")]
        );
        assert_eq!(
            explicit.grok.desktop_root,
            PathBuf::from("/synthetic/setting-app")
        );
    }

    #[test]
    fn dsh_root_follows_setting_then_env_then_home() {
        let mut settings = SettingsInput::default();
        let env = DataRootEnv {
            dsh_home: Some(OsString::from("/synthetic/env-dsh")),
            home: Some(PathBuf::from("/synthetic/home")),
            config_dir: Some(PathBuf::from("/synthetic/appdata")),
            ..DataRootEnv::default()
        };
        let from_env = resolve_from_settings_env(&settings, &env).unwrap();
        assert_eq!(
            from_env.deepseek.sessions,
            PathBuf::from("/synthetic/env-dsh/sessions")
        );
        let from_home = resolve_from_settings_env(
            &settings,
            &DataRootEnv {
                dsh_home: None,
                ..env.clone()
            },
        )
        .unwrap();
        assert_eq!(
            from_home.deepseek.root,
            PathBuf::from("/synthetic/home/.dsh")
        );
        settings.dsh_data_dir = "/synthetic/setting-dsh".to_string();
        let explicit = resolve_from_settings_env(&settings, &env).unwrap();
        assert_eq!(
            explicit.deepseek.root,
            PathBuf::from("/synthetic/setting-dsh")
        );
    }

    #[test]
    fn freehand_root_follows_setting_then_env_then_home() {
        let mut settings = SettingsInput::default();
        let env = DataRootEnv {
            freehand_home: Some(OsString::from("/synthetic/env-freehand")),
            home: Some(PathBuf::from("/synthetic/home")),
            config_dir: Some(PathBuf::from("/synthetic/appdata")),
            ..DataRootEnv::default()
        };
        let from_env = resolve_from_settings_env(&settings, &env).unwrap();
        assert_eq!(
            from_env.freehand.sessions,
            PathBuf::from("/synthetic/env-freehand/sessions")
        );
        let from_home = resolve_from_settings_env(
            &settings,
            &DataRootEnv {
                freehand_home: None,
                ..env.clone()
            },
        )
        .unwrap();
        assert_eq!(
            from_home.freehand.root,
            PathBuf::from("/synthetic/home/.freehand")
        );
        settings.freehand_data_dir = "/synthetic/setting-freehand".to_string();
        let explicit = resolve_from_settings_env(&settings, &env).unwrap();
        assert_eq!(
            explicit.freehand.root,
            PathBuf::from("/synthetic/setting-freehand")
        );
    }

    #[test]
    fn hidden_agents_are_skipped_unless_every_source_is_hidden() {
        let env = DataRootEnv {
            home: Some(PathBuf::from("/synthetic/home")),
            config_dir: Some(PathBuf::from("/synthetic/appdata")),
            ..DataRootEnv::default()
        };
        let settings = SettingsInput {
            hidden_agents: vec![Agent::Grok, Agent::Grok, Agent::Claude],
            ..SettingsInput::default()
        };
        let paths = resolve_from_settings_env(&settings, &env).unwrap();
        assert_eq!(paths.hidden_agents, vec![Agent::Claude, Agent::Grok]);
        assert!(!paths.shows(Agent::Grok));
        assert!(paths.shows(Agent::Codex));

        let everything = SettingsInput {
            hidden_agents: Agent::ALL.to_vec(),
            ..SettingsInput::default()
        };
        let paths = resolve_from_settings_env(&everything, &env).unwrap();
        assert!(paths.hidden_agents.is_empty());
        assert!(Agent::ALL.iter().all(|agent| paths.shows(*agent)));
    }

    #[test]
    fn unknown_hidden_agents_do_not_discard_the_other_settings() {
        let settings: SettingsInput = serde_json::from_str(
            r#"{"codexDataDir":"/synthetic/codex","hiddenAgents":["grok","someday"]}"#,
        )
        .unwrap();
        assert_eq!(settings.codex_data_dir, "/synthetic/codex");
        assert_eq!(settings.hidden_agents, vec![Agent::Grok]);
    }
}
