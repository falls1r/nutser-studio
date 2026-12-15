import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AppWindow,
  ArrowRight,
  Check,
  ChevronRight,
  CircleCheck,
  Code2,
  Database,
  Download,
  FolderOpen,
  Gamepad2,
  HardDrive,
  ImagePlus,
  Loader2,
  LockKeyhole,
  Mail,
  PackageCheck,
  Play,
  PlugZap,
  Plus,
  Rocket,
  Server,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  User,
  Video,
  Wand2,
} from "lucide-react";
import { api, isPreviewMode } from "../lib/api";
import type {
  AuthConfig,
  BuildPlatform,
  BuildResult,
  DatabaseConfig,
  DatabaseInfo,
  DatabaseKind,
  EmailConfig,
  GameEntry,
  RuntimeInfo,
} from "../lib/types";
import { basename, dirname } from "../lib/format";
import { BrandLockup, LogoMark } from "../components/Logo";
import { IntegrationGuide } from "../components/IntegrationGuide";
import { TitleBar } from "../components/TitleBar";
import { useToast } from "../components/Toast";

interface StudioScreenProps {
  runtime: RuntimeInfo;
}

interface StudioForm {
  launcherName: string;
  gameName: string;
  executable: string;
  arguments: string;
  workingDir: string;
  outputDir: string;
}

interface TestState {
  status: "idle" | "loading" | "ok" | "error";
  message: string;
}

const initialForm: StudioForm = {
  launcherName: "",
  gameName: "",
  executable: "",
  arguments: "",
  workingDir: "",
  outputDir: "",
};

function emptyGame(role = "extra"): GameEntry {
  return {
    id: "",
    name: "",
    executable: "",
    arguments: "",
    workingDir: "",
    server: "",
    serverName: "",
    description: "",
    downloadUrl: "",
    screenshots: [],
    trailerUrl: "",
    role,
    serverAccess: false,
  };
}

function gameSlug(name: string) {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "") || "game"
  );
}

const initialDatabase: DatabaseConfig = {
  kind: "sqlite",
  sqlitePath: "",
  url: "",
};

const initialEmail: EmailConfig = {
  smtpHost: "",
  smtpPort: 587,
  smtpUser: "",
  smtpPassword: "",
  fromEmail: "",
  fromName: "Nutser",
  security: "starttls",
};

const initialAuth: AuthConfig = {
  mode: "server",
  serverUrl: "",
};

const databaseKinds: Array<{ id: DatabaseKind; label: string }> = [
  { id: "sqlite", label: "SQLite" },
  { id: "postgres", label: "PostgreSQL" },
  { id: "mysql", label: "MySQL / MariaDB" },
];

const idleTest: TestState = { status: "idle", message: "" };

export function StudioScreen({ runtime }: StudioScreenProps) {
  const toast = useToast();
  const [form, setForm] = useState<StudioForm>(initialForm);
  const [games, setGames] = useState<GameEntry[]>([emptyGame("main")]);
  const [logoDataUrl, setLogoDataUrl] = useState("");
  const [database, setDatabase] = useState<DatabaseConfig>(initialDatabase);
  const [auth, setAuth] = useState<AuthConfig>(initialAuth);
  const [email, setEmail] = useState<EmailConfig>(initialEmail);
  const [emailOpen, setEmailOpen] = useState(false);
  const [twoFactor, setTwoFactor] = useState(true);
  const [emailConfirmation, setEmailConfirmation] = useState(true);
  const [testState, setTestState] = useState<TestState>(idleTest);
  const [apiTestState, setApiTestState] = useState<TestState>(idleTest);
  const [testingApi, setTestingApi] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BuildResult | null>(null);
  const [platforms, setPlatforms] = useState<BuildPlatform[]>([]);
  const [targets, setTargets] = useState<string[]>([]);
  const [platformsBusy, setPlatformsBusy] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void api
      .buildPlatforms()
      .then((list) => {
        if (cancelled) return;
        setPlatforms(list);
        setTargets(list.filter((platform) => platform.available).map((platform) => platform.id));
      })
      .catch(() => {
        // In a dev build of the builder, the platform list may be unavailable.
      })
      .finally(() => {
        if (!cancelled) setPlatformsBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const previewName = form.launcherName.trim() || "Game Launcher";
  const databaseReady =
    database.kind === "sqlite" || database.url.trim().length > 0;
  const serverMode = auth.mode === "server";
  const gamesReady = games.every(
    (game) => game.name.trim().length > 0 && game.executable.trim().length > 0,
  );
  const canBuild = useMemo(
    () =>
      !runtime.devBuild &&
      form.launcherName.trim().length > 0 &&
      gamesReady &&
      form.outputDir.trim().length > 0 &&
      targets.length > 0 &&
      targets.every((id) =>
        platforms.some((platform) => platform.id === id && platform.available),
      ) &&
      (serverMode
        ? auth.serverUrl.trim().length > 0
        : database.kind === "sqlite" || database.url.trim().length > 0),
    [
      runtime.devBuild,
      form.launcherName,
      gamesReady,
      form.outputDir,
      database,
      auth,
      serverMode,
      targets,
      platforms,
    ],
  );

  const update = (field: keyof StudioForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setError(null);
  };

  const updateDatabase = (patch: Partial<DatabaseConfig>) => {
    setDatabase((current) => ({ ...current, ...patch }));
    setTestState(idleTest);
    setError(null);
  };

  const updateAuth = (patch: Partial<AuthConfig>) => {
    setAuth((current) => ({ ...current, ...patch }));
    setApiTestState(idleTest);
    setError(null);
  };

  const updateEmail = (patch: Partial<EmailConfig>) => {
    setEmail((current) => ({ ...current, ...patch }));
    setError(null);
  };

  const toggleEmail = (enabled: boolean) => {
    setEmailOpen(enabled);
    if (!enabled) setEmail(initialEmail);
    setError(null);
  };

  const updateGame = (index: number, patch: Partial<GameEntry>) => {
    setGames((current) =>
      current.map((game, position) =>
        position === index ? { ...game, ...patch } : game,
      ),
    );
    setError(null);
  };

  const addGame = () => {
    setGames((current) => [...current, emptyGame("extra")]);
    setError(null);
  };

  const setMainGame = (index: number) => {
    setGames((current) =>
      current.map((game, position) => ({
        ...game,
        role: position === index ? "main" : "extra",
        serverAccess: position === index ? false : game.serverAccess,
      })),
    );
    setError(null);
  };

  const removeGame = (index: number) => {
    setGames((current) => {
      if (current.length <= 1) return current;
      return current.filter((_, position) => position !== index);
    });
    setError(null);
  };

  const pickLogo = async () => {
    try {
      const picked = await api.pickLogoFile();
      if (picked) {
        setLogoDataUrl(picked);
        setError(null);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not select the logo.");
    }
  };

  const pickScreenshots = async (index: number) => {
    try {
      const picked = await api.pickScreenshots();
      if (!picked.length) return;
      setGames((current) =>
        current.map((game, position) =>
          position === index
            ? {
                ...game,
                screenshots: [...game.screenshots, ...picked].slice(0, 8),
              }
            : game,
        ),
      );
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not select screenshots.",
      );
    }
  };

  const removeScreenshot = (index: number, screenshotIndex: number) => {
    setGames((current) =>
      current.map((game, position) =>
        position === index
          ? {
              ...game,
              screenshots: game.screenshots.filter(
                (_, shot) => shot !== screenshotIndex,
              ),
            }
          : game,
      ),
    );
  };

  const chooseGame = async (index: number) => {    try {
      const picked = await api.pickGameExecutable();
      if (!picked) return;
      setGames((current) =>
        current.map((game, position) => {
          if (position !== index) return game;
          return {
            ...game,
            executable: picked,
            name:
              game.name ||
              basename(picked)
                .replace(/\.[^.]+$/, "")
                .replace(/[-_]+/g, " "),
            workingDir: game.workingDir || dirname(picked),
          };
        }),
      );
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not select the file.");
    }
  };

  const chooseFolder = async (field: "workingDir" | "outputDir", index = 0) => {
    try {
      const picked = await api.pickDirectory(
        field === "outputDir" ? "Where should the launcher be saved?" : "Game working folder",
      );
      if (!picked) return;
      if (field === "outputDir") {
        update("outputDir", picked);
      } else {
        updateGame(index, { workingDir: picked });
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not select the folder.");
    }
  };

  const chooseDatabaseFile = async () => {
    try {
      const picked = await api.pickDatabaseFile();
      if (picked) updateDatabase({ sqlitePath: picked });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not select the database.");
    }
  };

  const testConnection = async () => {
    if (testing) return;
    setTesting(true);
    setTestState({ status: "loading", message: "Checking connection..." });
    try {
      const info: DatabaseInfo = await api.testDatabase(database);
      setTestState({
        status: "ok",
        message: `${info.backend} ${info.engineVersion} · connection established`,
      });
    } catch (caught) {
      setTestState({
        status: "error",
        message: caught instanceof Error ? caught.message : "Could not connect.",
      });
    } finally {
      setTesting(false);
    }
  };

  const testAuth = async () => {
    if (testingApi) return;
    setTestingApi(true);
    setApiTestState({ status: "loading", message: "Checking API..." });
    try {
      const message = await api.testAuthApi(auth.serverUrl.trim());
      setApiTestState({ status: "ok", message });
    } catch (caught) {
      setApiTestState({
        status: "error",
        message: caught instanceof Error ? caught.message : "The server is not responding.",
      });
    } finally {
      setTestingApi(false);
    }
  };

  const build = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (targets.length === 0) {
      setError("Select at least one platform to build.");
      return;
    }
    if (!canBuild || (!serverMode && !databaseReady)) {
      setError(
        serverMode
          ? "Fill in the games, output folder, and server address."
          : "Fill in the games, output folder, and database.",
      );
      return;
    }
    setBusy(true);
    try {
      const first = games[0];
      const built = await api.buildLauncher({
        launcherName: form.launcherName.trim(),
        gameName: first?.name.trim() ?? "",
        executable: first?.executable.trim() ?? "",
        arguments: first?.arguments.trim() ?? "",
        workingDir: first?.workingDir.trim() ?? "",
        outputDir: form.outputDir.trim(),
        database: serverMode ? initialDatabase : database,
        email: serverMode ? initialEmail : emailOpen ? email : initialEmail,
        auth: serverMode
          ? { mode: "server", serverUrl: auth.serverUrl.trim() }
          : { mode: "local", serverUrl: "" },
        games: games.map((game) => ({
          ...game,
          name: game.name.trim(),
          executable: game.executable.trim(),
          arguments: game.arguments.trim(),
          workingDir: game.workingDir.trim(),
          server: game.server.trim(),
          serverName: game.serverName.trim(),
          description: game.description.trim(),
          downloadUrl: game.downloadUrl.trim(),
          trailerUrl: game.trailerUrl.trim(),
        })),
        logoDataUrl,
        twoFactor,
        emailConfirmation,
        targets,
      });
      setResult(built);
      toast.push("success", "Launcher built", `${built.launcherName || built.gameName} is ready to launch.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not build the launcher.");
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setResult(null);
    setError(null);
    setForm((current) => ({
      ...initialForm,
      outputDir: current.outputDir,
    }));
    setAuth(initialAuth);
    setGames([emptyGame("main")]);
    setLogoDataUrl("");
    setTwoFactor(true);
    setEmailConfirmation(true);
    setApiTestState(idleTest);
    setTestState(idleTest);
  };

  const toggleTarget = (platformId: string) => {
    setTargets((current) =>
      current.includes(platformId)
        ? current.filter((id) => id !== platformId)
        : [...current, platformId],
    );
    setError(null);
  };

  const downloadRuntime = async (platformId: string) => {
    try {
      const saved = await api.saveRuntime(platformId);
      if (saved) {
        toast.push("success", "Component saved", saved);
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save the component.",
      );
    }
  };

  const saveAllInstallers = async () => {
    if (!result) return;
    const installers = result.artifacts
      .map((artifact) => artifact.installer)
      .filter(Boolean);
    if (installers.length === 0) return;
    try {
      const saved = await api.saveInstallers(installers);
      if (saved) {
        toast.push("success", "Installers saved", saved);
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save the installers.",
      );
    }
  };

  return (
    <div className="studio-screen">
      <TitleBar mode="studio" />

      <div className="studio-layout">
        <aside className="studio-rail">
          <BrandLockup mode="studio" compact />
          <div className="studio-rail-steps">
            <div className="studio-rail-step active">
              <span>01</span>
              <small>GAME</small>
            </div>
            <i />
            <div className="studio-rail-step">
              <span>02</span>
              <small>ACCOUNTS</small>
            </div>
            <i />
            <div className="studio-rail-step">
              <span>03</span>
              <small>CLIENT</small>
            </div>
          </div>
          <div className="studio-rail-foot">
            <ShieldCheck size={15} />
            <span>LOCAL<br />FIRST</span>
          </div>
        </aside>

        <main className="studio-main">
          <header className="studio-topbar">
            <div className="breadcrumb">
              <span>NUTSER</span>
              <ChevronRight size={12} />
              <strong>STUDIO</strong>
            </div>
            <div className="studio-topbar-right">
              <button className="studio-guide-btn" onClick={() => setGuideOpen(true)}>
                <Code2 size={13} />
                Integration
              </button>
              <span className="system-pill">
                <span className="status-dot" />
                STUDIO ONLINE
              </span>
              <span className="studio-version">v{runtime.appVersion}</span>
            </div>
          </header>

          <div className="studio-content">
            <section className="studio-hero">
              <span className="eyebrow line-eyebrow">LAUNCHER BUILDER / 01</span>
              <h1>
                Build your own
                <br />
                <em>launcher.</em>
              </h1>
              <p className="studio-lead">
                Connect your game once. Nutser creates a dedicated client
                with registration and server-side accounts. 2FA and e-mail
                confirmation can be enabled optionally when building.
              </p>

              <div className="studio-steps">
                <div className="studio-step">
                  <span className="studio-step-num">01</span>
                  <div>
                    <strong>Connect your game</strong>
                    <p>Executable, name, and launch arguments.</p>
                  </div>
                  <Check size={15} />
                </div>
                <div className="studio-step">
                  <span className="studio-step-num">02</span>
                  <div>
                    <strong>Connect the server</strong>
                    <p>Online accounts via the Nutser Auth API.</p>
                  </div>
                  <Check size={15} />
                </div>
                <div className="studio-step">
                  <span className="studio-step-num">03</span>
                  <div>
                    <strong>Share with players</strong>
                    <p>Registration, sign-in, 2FA, and e-mail — all optional.</p>
                  </div>
                  <Sparkles size={15} />
                </div>
              </div>

              <div className="studio-badges">
                <span><ShieldCheck size={14} /> 2FA optional</span>
                <span><Server size={14} /> Server-side accounts</span>
                <span><PackageCheck size={14} /> No local database</span>
              </div>
            </section>

            <section className={`builder-card${result ? " built" : ""}`}>
              {!result ? (
                <>
                  <div className="builder-head">
                    <div>
                      <span className="eyebrow">NEW PROJECT</span>
                      <h2>Game Launcher</h2>
                    </div>
                    <span className="live-badge">
                      <span className="status-dot" />
                      LIVE
                    </span>
                  </div>

                  <div className="builder-preview">
                    <div className="builder-preview-art">
                      <span className="art-glow" />
                      <span className="art-line" />
                      <span className="art-mark"><LogoMark size={26} src={logoDataUrl} /></span>
                    </div>
                    <div className="builder-preview-copy">
                      <small>CLIENT PREVIEW</small>
                      <strong>{previewName}</strong>
                      <span>Registration · 2FA · E-mail</span>
                    </div>
                  </div>

                  <div className="db-picker logo-picker">
                    <div className="db-picker-head">
                      <div className="logo-picker-copy">
                        <span className="field-label">Launcher logo</span>
                        <small>
                          Replaces the default logo in the built client
                        </small>
                      </div>
                      <LogoMark size={44} src={logoDataUrl} />
                    </div>
                    <div className="db-picker-actions">
                      <button
                        type="button"
                        className="db-test-btn"
                        onClick={() => void pickLogo()}
                      >
                        <FolderOpen size={14} />
                        Choose logo
                      </button>
                      {logoDataUrl && (
                        <button
                          type="button"
                          className="db-guide-link"
                          onClick={() => setLogoDataUrl("")}
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>

                  <form className="builder-form" onSubmit={build}>
                    {runtime.devBuild && (
                      <div className="dev-warning">
                        <AlertCircle size={15} />
                        <span>
                          This is a dev version of Studio. Launcher builds are disabled:
                          the built client would try to open localhost and
                          show “can't reach this page”. Run
                          <code>npm run tauri build</code> and open
                          the installed Nutser Studio application.
                        </span>
                      </div>
                    )}
                    <div className="launcher-name-field">
                      <label className="field">
                        <span className="field-label">Launcher name</span>
                        <div className="field-control plain">
                          <AppWindow size={16} />
                          <input
                            value={form.launcherName}
                            onChange={(event) =>
                              update("launcherName", event.target.value)
                            }
                            placeholder="Nutser"
                            maxLength={64}
                            spellCheck={false}
                          />
                          <span className="field-counter">
                            {form.launcherName.length}/64
                          </span>
                        </div>
                        <small className="field-hint">
                          Name of the finished client, folder, and exe. Games are added below.
                        </small>
                      </label>
                    </div>

                    <div className="game-list">
                      {games.map((game, index) => (
                        <div className="db-picker game-picker" key={index}>
                          <div className="db-picker-head">
                            <div>
                              <span className="field-label">
                                Game {index + 1} ·{" "}
                                {game.role === "main"
                                  ? "main"
                                  : "extra"}
                              </span>
                              <small>{game.name.trim() || "Untitled"}</small>
                              <small>
                                ID: {game.id || gameSlug(game.name)}
                              </small>
                            </div>
                            {games.length > 1 && (
                              <button
                                type="button"
                                className="field-icon-btn"
                                onClick={() => removeGame(index)}
                                aria-label={`Remove game ${index + 1}`}
                              >
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>

                          <label className="field">
                            <span className="field-label">Game name</span>
                            <div className="field-control plain">
                              <Gamepad2 size={16} />
                              <input
                                value={game.name}
                                onChange={(event) =>
                                  updateGame(index, { name: event.target.value })
                                }
                                placeholder="Nutser Game's"
                                maxLength={64}
                              />
                              <span className="field-counter">
                                {game.name.length}/64
                              </span>
                            </div>
                          </label>

                          <label className="field">
                            <span className="field-label">Executable</span>
                            <div className="field-control plain">
                              <Terminal size={16} />
                              <input
                                value={game.executable}
                                onChange={(event) =>
                                  updateGame(index, {
                                    executable: event.target.value,
                                  })
                                }
                                placeholder="C:\Games\Game\Game.exe"
                                spellCheck={false}
                              />
                              <button
                                type="button"
                                className="field-browse"
                                onClick={() => void chooseGame(index)}
                              >
                                Browse
                              </button>
                            </div>
                          </label>

                          <div className="field-grid">
                            <label className="field">
                              <span className="field-label">
                                Working folder <em>optional</em>
                              </span>
                              <div className="field-control plain">
                                <FolderOpen size={16} />
                                <input
                                  value={game.workingDir}
                                  onChange={(event) =>
                                    updateGame(index, {
                                      workingDir: event.target.value,
                                    })
                                  }
                                  placeholder="Game folder"
                                  spellCheck={false}
                                />
                                <button
                                  type="button"
                                  className="field-icon-btn"
                                  onClick={() =>
                                    void chooseFolder("workingDir", index)
                                  }
                                  aria-label="Choose working folder"
                                >
                                  <FolderOpen size={15} />
                                </button>
                              </div>
                            </label>
                            <label className="field">
                              <span className="field-label">
                                Arguments <em>optional</em>
                              </span>
                              <div className="field-control plain">
                                <Wand2 size={16} />
                                <input
                                  value={game.arguments}
                                  onChange={(event) =>
                                    updateGame(index, {
                                      arguments: event.target.value,
                                    })
                                  }
                                  placeholder="-dx12 -novid"
                                  spellCheck={false}
                                />
                              </div>
                            </label>
                          </div>

                          <label className="field">
                            <span className="field-label">
                              Server name <em>visible to player</em>
                            </span>
                            <div className="field-control plain">
                              <Server size={16} />
                              <input
                                value={game.serverName}
                                onChange={(event) =>
                                  updateGame(index, {
                                    serverName: event.target.value,
                                  })
                                }
                                placeholder="RU1"
                                spellCheck={false}
                              />
                            </div>
                          </label>

                          <label className="field">
                            <span className="field-label">
                              Server address <em>hidden from player</em>
                            </span>
                            <div className="field-control plain">
                              <Server size={16} />
                              <input
                                value={game.server}
                                onChange={(event) =>
                                  updateGame(index, {
                                    server: event.target.value,
                                  })
                                }
                                placeholder="127.0.0.1:27010"
                                spellCheck={false}
                              />
                            </div>
                            <span className="settings-note">
                              Passed to the game as NUTSER_GAME_SERVER. For Triad
                              Ops, TRIAD_MASTER_ADDR is also set.
                            </span>
                          </label>

                          <label className="field">
                            <span className="field-label">
                              Game description <em>Markdown</em>
                            </span>
                            <textarea
                              className="field-textarea"
                              value={game.description}
                              onChange={(event) =>
                                updateGame(index, {
                                  description: event.target.value,
                                })
                              }
                              rows={5}
                              placeholder={"### Welcome\n\nTell players about the game, modes, and rules.\n\n- Lists are supported\n- **bold** text and `code`"}
                            />
                          </label>

                          <label className="field">
                            <span className="field-label">
                              Trailer <em>video link</em>
                            </span>
                            <div className="field-control plain">
                              <Video size={16} />
                              <input
                                value={game.trailerUrl}
                                onChange={(event) =>
                                  updateGame(index, {
                                    trailerUrl: event.target.value,
                                  })
                                }
                                placeholder="https://cdn.example.com/trailer.mp4"
                                spellCheck={false}
                              />
                            </div>
                            <span className="settings-note">
                              MP4/WebM opens in the launcher; other links open in the browser.
                            </span>
                          </label>

                          <div className="field">
                            <span className="field-label">
                              Screenshots <em>up to 8</em>
                            </span>
                            {game.screenshots.length > 0 && (
                              <div className="media-grid">
                                {game.screenshots.map((screenshot, shotIndex) => (
                                  <div className="media-thumb" key={shotIndex}>
                                    <img src={screenshot} alt="" />
                                    <button
                                      type="button"
                                      onClick={() => removeScreenshot(index, shotIndex)}
                                      aria-label="Remove screenshot"
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                            <button
                              type="button"
                              className="db-test-btn"
                              onClick={() => void pickScreenshots(index)}
                              disabled={game.screenshots.length >= 8}
                            >
                              <ImagePlus size={14} />
                              Add screenshots
                            </button>
                          </div>

                          <label className="field">
                            <span className="field-label">
                              Download link <em>ZIP</em>
                            </span>
                            <div className="field-control plain">
                              <Download size={16} />
                              <input
                                value={game.downloadUrl}
                                onChange={(event) =>
                                  updateGame(index, {
                                    downloadUrl: event.target.value,
                                  })
                                }
                                placeholder="https://cdn.example.com/game.zip"
                                spellCheck={false}
                              />
                            </div>
                            <span className="settings-note">
                              If the game files are missing, the launcher downloads and extracts the archive.
                            </span>
                          </label>

                          <div className="game-access-row">
                            <label className="check">
                              <input
                                type="radio"
                                checked={game.role === "main"}
                                onChange={() => setMainGame(index)}
                              />
                              <span />
                              Main game
                            </label>
                            <label className="check">
                              <input
                                type="checkbox"
                                checked={game.serverAccess}
                                disabled={game.role === "main" || !serverMode}
                                onChange={(event) =>
                                  updateGame(index, {
                                    serverAccess: event.target.checked,
                                  })
                                }
                              />
                              <span />
                              Grant access through the server
                            </label>
                          </div>
                          <p className="db-hint">
                            The main game is available to everyone. Extra games can
                            be unlocked through server access: the launcher checks
                            permission through the Nutser Auth API.
                            {!serverMode
                              ? " Select “Online server” mode first."
                              : ""}
                          </p>
                        </div>
                      ))}

                      <button
                        type="button"
                        className="btn btn-secondary btn-compact game-add"
                        onClick={addGame}
                      >
                        <Plus size={15} />
                        Add game
                      </button>
                    </div>

                    <div className="db-picker">
                      <div className="db-picker-head">
                        <div>
                          <span className="field-label">Player accounts</span>
                          <small>
                            Stored only on the server, never on the player's computer
                          </small>
                        </div>
                        <span className="tiny-pill success">
                          <ShieldCheck size={12} />
                          SERVER
                        </span>
                      </div>

                      <div className="field-control plain">
                        <Server size={16} />
                        <input
                          value={auth.serverUrl}
                          onChange={(event) =>
                            updateAuth({ serverUrl: event.target.value })
                          }
                          placeholder="https://api.example.com"
                          spellCheck={false}
                        />
                      </div>
                      <p className="db-hint">
                        Address of the Nutser Auth API. The launcher stores only this —
                        accounts, passwords, database, and SMTP stay on the server.
                      </p>
                      <div className="db-picker-actions">
                        <button
                          type="button"
                          className="db-test-btn"
                          onClick={() => void testAuth()}
                          disabled={testingApi || !auth.serverUrl.trim()}
                        >
                          {testingApi ? (
                            <Loader2 size={14} className="spin" />
                          ) : (
                            <PlugZap size={14} />
                          )}
                          Test API
                        </button>
                      </div>
                      {apiTestState.status === "ok" && (
                        <div className="db-test-result ok">
                          <CircleCheck size={14} />
                          <span>{apiTestState.message}</span>
                        </div>
                      )}
                      {apiTestState.status === "error" && (
                        <div className="db-test-result error">
                          <AlertCircle size={14} />
                          <span>{apiTestState.message}</span>
                        </div>
                      )}
                      <div className="db-warning">
                        <ShieldCheck size={13} />
                        <span>
                          Accounts never reach the player's computer. The server must
                          run over HTTPS; the database password and SMTP are configured in
                          the server environment.
                        </span>
                      </div>
                    </div>

                    <div className="db-picker">
                      <div className="db-picker-head">
                        <div>
                          <span className="field-label">Launcher features</span>
                          <small>What players will see</small>
                        </div>
                      </div>
                      <div className="game-access-row">
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={twoFactor}
                            onChange={(event) => setTwoFactor(event.target.checked)}
                          />
                          <span />
                          Two-factor authentication
                        </label>
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={emailConfirmation}
                            onChange={(event) =>
                              setEmailConfirmation(event.target.checked)
                            }
                          />
                          <span />
                          E-mail confirmation
                        </label>
                      </div>
                      <p className="db-hint">
                        Disabled features will not appear in the built launcher.
                        Accounts are stored on the server in any case.
                      </p>
                    </div>

                    <div className="db-picker platforms-picker">
                      <div className="db-picker-head">
                        <div>
                          <span className="field-label">Launcher platforms</span>
                          <small>What to build and download</small>
                        </div>
                        <span className="tiny-pill">{targets.length} selected</span>
                      </div>
                      {platformsBusy ? (
                        <div className="db-test-result">
                          <Loader2 size={14} className="spin" />
                          <span>Checking components...</span>
                        </div>
                      ) : (
                        <div className="platform-list">
                          {platforms.map((platform) => (
                            <label
                              className={`platform-row${platform.available ? "" : " unavailable"}`}
                              key={platform.id}
                            >
                              <input
                                type="checkbox"
                                checked={targets.includes(platform.id)}
                                disabled={!platform.available}
                                onChange={() => toggleTarget(platform.id)}
                              />
                              <span className={`platform-dot ${platform.os}`} />
                              <span className="platform-copy">
                                <strong>{platform.label}</strong>
                                <small>
                                  {platform.available
                                    ? platform.kind === "current"
                                      ? "current Studio"
                                      : "component bundled"
                                    : "component not built"}
                                </small>
                              </span>
                              {platform.available && (
                                <button
                                  type="button"
                                  className="db-guide-link platform-download"
                                  onClick={(event) => {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    void downloadRuntime(platform.id);
                                  }}
                                >
                                  <Download size={13} />
                                  Download
                                </button>
                              )}
                            </label>
                          ))}
                        </div>
                      )}
                      <p className="db-hint">
                        Selected platforms receive the same profile and settings.
                        Components can be downloaded separately, and finished installers
                        are shown on the screen after building.
                      </p>
                    </div>

                    {!serverMode && (
                    <div className="db-picker">
                      <div className="db-picker-head">
                        <div>
                          <span className="field-label">Account database</span>
                          <small>For local mode or your own DBMS</small>
                        </div>
                        <div className="db-kind-tabs" role="tablist">
                          {databaseKinds.map((kind) => (
                            <button
                              key={kind.id}
                              type="button"
                              role="tab"
                              aria-selected={database.kind === kind.id}
                              className={`db-kind-tab${database.kind === kind.id ? " active" : ""}`}
                              onClick={() => updateDatabase({ kind: kind.id })}
                            >
                              {kind.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {database.kind === "sqlite" ? (
                        <>
                          <div className="field-control plain">
                            <Database size={16} />
                            <input
                              value={database.sqlitePath}
                              onChange={(event) =>
                                updateDatabase({ sqlitePath: event.target.value })
                              }
                              placeholder="Portable: data\nutser.db"
                              spellCheck={false}
                            />
                            <button
                              type="button"
                              className="field-browse"
                              onClick={() => void chooseDatabaseFile()}
                            >
                              File
                            </button>
                          </div>
                          <p className="db-hint">
                            Leave the path empty — the <code>data\nutser.db</code> database is created
                            next to the launcher. Or specify an existing SQLite file.
                          </p>
                        </>
                      ) : (
                        <>
                          <div className="field-control plain">
                            <Server size={16} />
                            <input
                              value={database.url}
                              onChange={(event) => updateDatabase({ url: event.target.value })}
                              placeholder={
                                database.kind === "postgres"
                                  ? "postgres://nutser:password@localhost:5432/game"
                                  : "mysql://nutser:password@localhost:3306/game"
                              }
                              spellCheck={false}
                            />
                          </div>
                          <p className="db-hint">
                            {database.kind === "postgres"
                              ? "Format: postgres://user:password@host:5432/database"
                              : "Format: mysql://user:password@host:3306/database (MariaDB also works)"}
                          </p>
                        </>
                      )}

                      <div className="db-picker-actions">
                        <button
                          type="button"
                          className="db-test-btn"
                          onClick={() => void testConnection()}
                          disabled={testing}
                        >
                          {testing ? (
                            <Loader2 size={14} className="spin" />
                          ) : (
                            <PlugZap size={14} />
                          )}
                          Test connection
                        </button>
                        <button
                          type="button"
                          className="db-guide-link"
                          onClick={() => setGuideOpen(true)}
                        >
                          <Code2 size={14} />
                          Game integration
                        </button>
                      </div>

                      {testState.status === "ok" && (
                        <div className="db-test-result ok">
                          <CircleCheck size={14} />
                          <span>{testState.message}</span>
                        </div>
                      )}
                      {testState.status === "error" && (
                        <div className="db-test-result error">
                          <AlertCircle size={14} />
                          <span>{testState.message}</span>
                        </div>
                      )}

                      <p className="db-hint">
                        Players never see the database settings. The game receives only the
                        session token and the launcher's local API — never the connection string.
                      </p>

                      <div className="db-warning">
                        <ShieldCheck size={13} />
                        {database.kind === "sqlite" ? (
                          <span>
                            The database file stores player accounts. Keep backups
                            and do not publish it separately from the launcher.
                          </span>
                        ) : (
                          <span>
                            The connection string is stored in the encrypted profile and
                            is not shown to the player. However, the key is inside
                            the launcher — use a dedicated database user with
                            minimal privileges.
                          </span>
                        )}
                      </div>
                    </div>
                    )}

                    {!serverMode && (
                    <div className="db-picker email-picker">
                      <div className="db-picker-head">
                        <div>
                          <span className="field-label">
                            E-mail confirmation <em>optional</em>
                          </span>
                          <small>SMTP for sending codes to players</small>
                        </div>
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={emailOpen}
                            onChange={(event) => toggleEmail(event.target.checked)}
                          />
                          <span />
                          Enable
                        </label>
                      </div>

                      {emailOpen ? (
                        <>
                          <div className="field-grid">
                            <label className="field">
                              <span className="field-label">SMTP host</span>
                              <div className="field-control plain">
                                <Server size={16} />
                                <input
                                  value={email.smtpHost}
                                  onChange={(event) =>
                                    updateEmail({ smtpHost: event.target.value })
                                  }
                                  placeholder="smtp.example.com"
                                  spellCheck={false}
                                />
                              </div>
                            </label>
                            <label className="field">
                              <span className="field-label">Port</span>
                              <div className="field-control plain">
                                <Server size={16} />
                                <input
                                  type="number"
                                  min={1}
                                  max={65535}
                                  value={email.smtpPort || ""}
                                  onChange={(event) =>
                                    updateEmail({
                                      smtpPort: Number(event.target.value) || 0,
                                    })
                                  }
                                  placeholder="587"
                                />
                              </div>
                            </label>
                          </div>

                          <div className="field-grid">
                            <label className="field">
                              <span className="field-label">SMTP username</span>
                              <div className="field-control plain">
                                <User size={16} />
                                <input
                                  value={email.smtpUser}
                                  onChange={(event) =>
                                    updateEmail({ smtpUser: event.target.value })
                                  }
                                  placeholder="no-reply@example.com"
                                  spellCheck={false}
                                />
                              </div>
                            </label>
                            <label className="field">
                              <span className="field-label">SMTP password</span>
                              <div className="field-control plain">
                                <LockKeyhole size={16} />
                                <input
                                  type="password"
                                  value={email.smtpPassword}
                                  onChange={(event) =>
                                    updateEmail({ smtpPassword: event.target.value })
                                  }
                                  placeholder="Password or app password"
                                />
                              </div>
                            </label>
                          </div>

                          <div className="field-grid">
                            <label className="field">
                              <span className="field-label">Sender address</span>
                              <div className="field-control plain">
                                <Mail size={16} />
                                <input
                                  value={email.fromEmail}
                                  onChange={(event) =>
                                    updateEmail({ fromEmail: event.target.value })
                                  }
                                  placeholder="no-reply@example.com"
                                  spellCheck={false}
                                />
                              </div>
                            </label>
                            <label className="field">
                              <span className="field-label">Sender name</span>
                              <div className="field-control plain">
                                <Mail size={16} />
                                <input
                                  value={email.fromName}
                                  onChange={(event) =>
                                    updateEmail({ fromName: event.target.value })
                                  }
                                  placeholder="Nutser"
                                />
                              </div>
                            </label>
                          </div>

                          <div className="field">
                            <span className="field-label">Encryption</span>
                            <div className="db-kind-tabs" role="tablist">
                              {[
                                { id: "starttls", label: "STARTTLS · 587" },
                                { id: "tls", label: "TLS · 465" },
                                { id: "none", label: "No TLS · 25" },
                              ].map((mode) => (
                                <button
                                  key={mode.id}
                                  type="button"
                                  role="tab"
                                  aria-selected={email.security === mode.id}
                                  className={`db-kind-tab${email.security === mode.id ? " active" : ""}`}
                                  onClick={() =>
                                    updateEmail({
                                      security: mode.id,
                                      smtpPort:
                                        mode.id === "tls"
                                          ? 465
                                          : mode.id === "none"
                                            ? 25
                                            : 587,
                                    })
                                  }
                                >
                                  {mode.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <p className="db-hint">
                            Emails are sent directly from the player's computer through
                            your SMTP server. For Gmail, use an “app password”; for
                            a custom domain, use your host's SMTP. The port and encryption
                            must match your provider's settings.
                          </p>
                          <div className="db-warning">
                            <ShieldCheck size={13} />
                            <span>
                              The SMTP password is stored in the encrypted profile and is
                              not shown to the player. Use a dedicated mailbox only
                              for sending codes.
                            </span>
                          </div>
                        </>
                      ) : (
                        <p className="db-hint">
                          If SMTP is not configured, players cannot confirm their
                          e-mail in the profile. Sign-in and the game will work without
                          confirmation.
                        </p>
                      )}
                    </div>
                    )}

                    <label className="field">
                      <span className="field-label">Where to save the launcher</span>
                      <div className="field-control plain">
                        <HardDrive size={16} />
                        <input
                          value={form.outputDir}
                          onChange={(event) => update("outputDir", event.target.value)}
                          placeholder="Choose a folder"
                          spellCheck={false}
                        />
                        <button
                          type="button"
                          className="field-browse"
                          onClick={() => void chooseFolder("outputDir")}
                        >
                          Browse
                        </button>
                      </div>
                    </label>

                    {error && (
                      <div className="error-banner" role="alert">
                        <AlertCircle size={16} />
                        <span>{error}</span>
                      </div>
                    )}

                    <button
                      className="btn btn-primary btn-wide build-button"
                      disabled={busy || !canBuild}
                    >
                      {busy ? <Loader2 size={17} className="spin" /> : <Rocket size={17} />}
                      {busy ? "Building client..." : "Create launcher"}
                      {!busy && <ArrowRight size={17} className="btn-arrow" />}
                    </button>

                    <div className="builder-footnote">
                      <span><ShieldCheck size={12} /> accounts are ready to launch the game</span>
                      <span><ShieldCheck size={12} /> 2FA is enabled in the profile</span>
                    </div>
                  </form>
                  {isPreviewMode && (
                    <div className="preview-note">
                      Preview: the build is simulated and no files are created.
                    </div>
                  )}
                </>
              ) : (
                <div className="build-success">
                  <div className="success-mark">
                    <span className="success-ring" />
                    <CircleCheck size={36} />
                  </div>
                  <span className="eyebrow">BUILD COMPLETE</span>
                  <h2>Installers are ready</h2>
                  <p>
                    Client <strong>{result.launcherName || result.gameName}</strong> built
                    for {result.artifacts.length}{" "}
                    {result.artifacts.length === 1 ? "platform" : "platforms"}.
                    Accounts are stored on the server, not on the player's computer.
                    2FA {twoFactor ? "enabled" : "disabled"}, e-mail confirmation
                    {emailConfirmation ? " enabled" : " disabled"}.
                  </p>

                  <div className="build-artifacts">
                    {result.artifacts.map((artifact) => (
                      <div className="build-artifact" key={artifact.platform}>
                        <div className="build-artifact-head">
                          <strong>{artifact.label}</strong>
                          <span className="tiny-pill">{artifact.platform}</span>
                        </div>
                        <code>{artifact.installer || artifact.executable}</code>
                        <div className="build-artifact-actions">
                          {artifact.installer && (
                            <button
                              className="btn btn-secondary btn-compact"
                              onClick={() => void api.saveInstaller(artifact.installer)}
                            >
                              <Download size={14} />
                              Download
                            </button>
                          )}
                          <button
                            className="btn btn-ghost btn-compact"
                            onClick={() => void api.openPath(artifact.directory)}
                          >
                            <FolderOpen size={14} />
                            Folder
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="build-path">
                    <span>ACCOUNTS</span>
                    <code>{result.auth}</code>
                  </div>
                  <div className="build-path">
                    <span>STORAGE</span>
                    <code>{result.database}</code>
                  </div>

                  {result.devBuild && (
                    <div className="dev-warning">
                      <AlertCircle size={15} />
                      <span>
                        This is a debug build: the copied launcher connects to the
                        dev server. To distribute to players, build a release with
                        <code>npm run tauri build</code>.
                      </span>
                    </div>
                  )}

                  <div className="build-actions">
                    {result.artifacts.some((artifact) => artifact.installer) && (
                      <button
                        className="btn btn-primary"
                        onClick={() => void saveAllInstallers()}
                      >
                        <Download size={16} />
                        Download all
                      </button>
                    )}
                    <button
                      className="btn btn-ghost"
                      onClick={() => void api.openPath(result.directory)}
                    >
                      <FolderOpen size={16} />
                      Open folder
                    </button>
                    <button
                      className="btn btn-ghost"
                      onClick={() => {
                        void api.runLauncher(result.executable);
                        toast.push(
                          "info",
                          "Launching launcher",
                          "If the client did not open, check the release build.",
                        );
                      }}
                    >
                      <Play size={16} />
                      Check
                    </button>
                  </div>

                  <button className="text-back" onClick={() => setGuideOpen(true)}>
                    <Code2 size={14} />
                    Connect accounts in the game
                  </button>

                  <button className="text-back" onClick={reset}>
                    <Sparkles size={14} />
                    Create another launcher
                  </button>
                </div>
              )}
            </section>
          </div>

          <div className="studio-features">
            <div className="studio-feature">
              <span className="feature-icon"><Database size={18} /></span>
              <div>
                <small>ACCOUNTS</small>
                <strong>Server-side only</strong>
                <p>Accounts and passwords are never stored on the player's computer — only on your Auth API.</p>
              </div>
            </div>
            <div className="studio-feature">
              <span className="feature-icon"><ShieldCheck size={18} /></span>
              <div>
                <small>SECURITY</small>
                <strong>2FA optional</strong>
                <p>Argon2id for passwords, two-factor authentication, and e-mail confirmation — all in the profile.</p>
              </div>
            </div>
            <div className="studio-feature">
              <span className="feature-icon"><Code2 size={18} /></span>
              <div>
                <small>INTEGRATION</small>
                <strong>Session token for the game</strong>
                <p>The game reads the shared database and verifies the session by SHA-256.</p>
              </div>
            </div>
          </div>
        </main>
      </div>

      <IntegrationGuide
        open={guideOpen}
        database={database}
        onClose={() => setGuideOpen(false)}
      />
    </div>
  );
}
