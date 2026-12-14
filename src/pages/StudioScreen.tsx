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
        // Если конструктор запущен в dev-сборке, список может быть недоступен.
      })
      .finally(() => {
        if (!cancelled) setPlatformsBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const previewName = form.launcherName.trim() || "Лаунчер игр";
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
      setError(caught instanceof Error ? caught.message : "Не удалось выбрать логотип.");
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
        caught instanceof Error ? caught.message : "Не удалось выбрать скриншоты.",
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
      setError(caught instanceof Error ? caught.message : "Не удалось выбрать файл.");
    }
  };

  const chooseFolder = async (field: "workingDir" | "outputDir", index = 0) => {
    try {
      const picked = await api.pickDirectory(
        field === "outputDir" ? "Куда сохранить лаунчер?" : "Рабочая папка игры",
      );
      if (!picked) return;
      if (field === "outputDir") {
        update("outputDir", picked);
      } else {
        updateGame(index, { workingDir: picked });
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось выбрать папку.");
    }
  };

  const chooseDatabaseFile = async () => {
    try {
      const picked = await api.pickDatabaseFile();
      if (picked) updateDatabase({ sqlitePath: picked });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось выбрать базу.");
    }
  };

  const testConnection = async () => {
    if (testing) return;
    setTesting(true);
    setTestState({ status: "loading", message: "Проверяем подключение..." });
    try {
      const info: DatabaseInfo = await api.testDatabase(database);
      setTestState({
        status: "ok",
        message: `${info.backend} ${info.engineVersion} · подключение установлено`,
      });
    } catch (caught) {
      setTestState({
        status: "error",
        message: caught instanceof Error ? caught.message : "Не удалось подключиться.",
      });
    } finally {
      setTesting(false);
    }
  };

  const testAuth = async () => {
    if (testingApi) return;
    setTestingApi(true);
    setApiTestState({ status: "loading", message: "Проверяем API..." });
    try {
      const message = await api.testAuthApi(auth.serverUrl.trim());
      setApiTestState({ status: "ok", message });
    } catch (caught) {
      setApiTestState({
        status: "error",
        message: caught instanceof Error ? caught.message : "Сервер не отвечает.",
      });
    } finally {
      setTestingApi(false);
    }
  };

  const build = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (targets.length === 0) {
      setError("Выберите хотя бы одну платформу для сборки.");
      return;
    }
    if (!canBuild || (!serverMode && !databaseReady)) {
      setError(
        serverMode
          ? "Заполните игры, папку сохранения и адрес сервера."
          : "Заполните игры, папку сохранения и базу данных.",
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
      toast.push("success", "Лаунчер собран", `${built.launcherName || built.gameName} готов к запуску.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось собрать лаунчер.");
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
        toast.push("success", "Компонент сохранён", saved);
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Не удалось сохранить компонент.",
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
        toast.push("success", "Установщики сохранены", saved);
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Не удалось сохранить установщики.",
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
              <small>ИГРА</small>
            </div>
            <i />
            <div className="studio-rail-step">
              <span>02</span>
              <small>АККАУНТЫ</small>
            </div>
            <i />
            <div className="studio-rail-step">
              <span>03</span>
              <small>КЛИЕНТ</small>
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
                Интеграция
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
                Собери свой
                <br />
                <em>лаунчер.</em>
              </h1>
              <p className="studio-lead">
                Подключите игру один раз. Nutser создаст отдельный клиент
                с регистрацией и аккаунтами на сервере. 2FA и подтверждение
                e-mail включаются по желанию при сборке.
              </p>

              <div className="studio-steps">
                <div className="studio-step">
                  <span className="studio-step-num">01</span>
                  <div>
                    <strong>Подключите игру</strong>
                    <p>Исполняемый файл, имя и параметры запуска.</p>
                  </div>
                  <Check size={15} />
                </div>
                <div className="studio-step">
                  <span className="studio-step-num">02</span>
                  <div>
                    <strong>Подключите сервер</strong>
                    <p>Онлайн-аккаунты через Nutser Auth API.</p>
                  </div>
                  <Check size={15} />
                </div>
                <div className="studio-step">
                  <span className="studio-step-num">03</span>
                  <div>
                    <strong>Раздайте игрокам</strong>
                    <p>Регистрация, вход, 2FA и e-mail — по желанию.</p>
                  </div>
                  <Sparkles size={15} />
                </div>
              </div>

              <div className="studio-badges">
                <span><ShieldCheck size={14} /> 2FA по желанию</span>
                <span><Server size={14} /> Аккаунты на сервере</span>
                <span><PackageCheck size={14} /> Без базы на ПК</span>
              </div>
            </section>

            <section className={`builder-card${result ? " built" : ""}`}>
              {!result ? (
                <>
                  <div className="builder-head">
                    <div>
                      <span className="eyebrow">НОВЫЙ ПРОЕКТ</span>
                      <h2>Лаунчер игр</h2>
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
                      <small>ПРЕДПРОСМОТР КЛИЕНТА</small>
                      <strong>{previewName}</strong>
                      <span>Регистрация · 2FA · E-mail</span>
                    </div>
                  </div>

                  <div className="db-picker logo-picker">
                    <div className="db-picker-head">
                      <div className="logo-picker-copy">
                        <span className="field-label">Логотип лаунчера</span>
                        <small>
                          Заменяет стандартный логотип в собранном клиенте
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
                        Выбрать логотип
                      </button>
                      {logoDataUrl && (
                        <button
                          type="button"
                          className="db-guide-link"
                          onClick={() => setLogoDataUrl("")}
                        >
                          Сбросить
                        </button>
                      )}
                    </div>
                  </div>

                  <form className="builder-form" onSubmit={build}>
                    {runtime.devBuild && (
                      <div className="dev-warning">
                        <AlertCircle size={15} />
                        <span>
                          Это dev-версия Studio. Сборка лаунчеров отключена:
                          готовый клиент будет пытаться открыть localhost и
                          покажет «can't reach this page». Запустите
                          <code>npm run tauri build</code> и откройте
                          установленное приложение Nutser Studio.
                        </span>
                      </div>
                    )}
                    <div className="launcher-name-field">
                      <label className="field">
                        <span className="field-label">Название лаунчера</span>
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
                          Имя готового клиента, папки и exe. Игры добавляются ниже.
                        </small>
                      </label>
                    </div>

                    <div className="game-list">
                      {games.map((game, index) => (
                        <div className="db-picker game-picker" key={index}>
                          <div className="db-picker-head">
                            <div>
                              <span className="field-label">
                                Игра {index + 1} ·{" "}
                                {game.role === "main"
                                  ? "основная"
                                  : "дополнительная"}
                              </span>
                              <small>{game.name.trim() || "Без названия"}</small>
                              <small>
                                ID: {game.id || gameSlug(game.name)}
                              </small>
                            </div>
                            {games.length > 1 && (
                              <button
                                type="button"
                                className="field-icon-btn"
                                onClick={() => removeGame(index)}
                                aria-label={`Удалить игру ${index + 1}`}
                              >
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>

                          <label className="field">
                            <span className="field-label">Название игры</span>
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
                            <span className="field-label">Исполняемый файл</span>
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
                                Выбрать
                              </button>
                            </div>
                          </label>

                          <div className="field-grid">
                            <label className="field">
                              <span className="field-label">
                                Рабочая папка <em>необязательно</em>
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
                                  placeholder="Папка игры"
                                  spellCheck={false}
                                />
                                <button
                                  type="button"
                                  className="field-icon-btn"
                                  onClick={() =>
                                    void chooseFolder("workingDir", index)
                                  }
                                  aria-label="Выбрать рабочую папку"
                                >
                                  <FolderOpen size={15} />
                                </button>
                              </div>
                            </label>
                            <label className="field">
                              <span className="field-label">
                                Аргументы <em>необязательно</em>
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
                              Название сервера <em>видно игроку</em>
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
                              Адрес сервера <em>скрыт от игрока</em>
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
                              Передаётся игре как NUTSER_GAME_SERVER. Для Triad
                              Ops также подставляется TRIAD_MASTER_ADDR.
                            </span>
                          </label>

                          <label className="field">
                            <span className="field-label">
                              Описание игры <em>Markdown</em>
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
                              placeholder={"### Добро пожаловать\n\nРасскажите об игре, режимах и правилах.\n\n- Поддерживаются списки\n- **жирный** текст и `код`"}
                            />
                          </label>

                          <label className="field">
                            <span className="field-label">
                              Трейлер <em>ссылка на видео</em>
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
                              MP4/WebM откроется в лаунчере, остальные ссылки — в браузере.
                            </span>
                          </label>

                          <div className="field">
                            <span className="field-label">
                              Скриншоты <em>до 8</em>
                            </span>
                            {game.screenshots.length > 0 && (
                              <div className="media-grid">
                                {game.screenshots.map((screenshot, shotIndex) => (
                                  <div className="media-thumb" key={shotIndex}>
                                    <img src={screenshot} alt="" />
                                    <button
                                      type="button"
                                      onClick={() => removeScreenshot(index, shotIndex)}
                                      aria-label="Удалить скриншот"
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
                              Добавить скриншоты
                            </button>
                          </div>

                          <label className="field">
                            <span className="field-label">
                              Ссылка на скачивание <em>ZIP</em>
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
                              Если файла игры нет, лаунчер скачает и распакует архив.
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
                              Основная игра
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
                              Выдавать доступ через сервер
                            </label>
                          </div>
                          <p className="db-hint">
                            Основная игра доступна всем. Дополнительную можно
                            открыть по серверному доступу: лаунчер проверит
                            разрешение через Nutser Auth API.
                            {!serverMode
                              ? " Сначала выберите режим «Онлайн-сервер»."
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
                        Добавить игру
                      </button>
                    </div>

                    <div className="db-picker">
                      <div className="db-picker-head">
                        <div>
                          <span className="field-label">Аккаунты игроков</span>
                          <small>
                            Хранятся только на сервере, не на компьютере игрока
                          </small>
                        </div>
                        <span className="tiny-pill success">
                          <ShieldCheck size={12} />
                          СЕРВЕР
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
                        Адрес Nutser Auth API. Лаунчер хранит только его —
                        аккаунты, пароли, база и SMTP остаются на сервере.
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
                          Проверить API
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
                          Аккаунты не попадают на компьютер игрока. Сервер должен
                          работать по HTTPS; пароль БД и SMTP задаются в окружении
                          сервера.
                        </span>
                      </div>
                    </div>

                    <div className="db-picker">
                      <div className="db-picker-head">
                        <div>
                          <span className="field-label">Функции лаунчера</span>
                          <small>Что будет доступно игрокам</small>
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
                          Двухфакторная защита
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
                          Подтверждение e-mail
                        </label>
                      </div>
                      <p className="db-hint">
                        Отключённые функции не появятся в собранном лаунчере.
                        Аккаунты в любом случае хранятся на сервере.
                      </p>
                    </div>

                    <div className="db-picker platforms-picker">
                      <div className="db-picker-head">
                        <div>
                          <span className="field-label">Платформы лаунчера</span>
                          <small>Что собрать и скачать</small>
                        </div>
                        <span className="tiny-pill">{targets.length} выбрано</span>
                      </div>
                      {platformsBusy ? (
                        <div className="db-test-result">
                          <Loader2 size={14} className="spin" />
                          <span>Проверяем компоненты...</span>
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
                                      ? "текущая Studio"
                                      : "компонент встроен"
                                    : "компонент не собран"}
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
                                  Скачать
                                </button>
                              )}
                            </label>
                          ))}
                        </div>
                      )}
                      <p className="db-hint">
                        Выбранные платформы получат одинаковый профиль и настройки.
                        Компоненты можно скачать отдельно, а готовые установщики —
                        на экране после сборки.
                      </p>
                    </div>

                    {!serverMode && (
                    <div className="db-picker">
                      <div className="db-picker-head">
                        <div>
                          <span className="field-label">База данных аккаунтов</span>
                          <small>Для локального режима или своей СУБД</small>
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
                              placeholder="Портативная: data\nutser.db"
                              spellCheck={false}
                            />
                            <button
                              type="button"
                              className="field-browse"
                              onClick={() => void chooseDatabaseFile()}
                            >
                              Файл
                            </button>
                          </div>
                          <p className="db-hint">
                            Оставьте путь пустым — база <code>data\nutser.db</code> создастся
                            рядом с лаунчером. Или укажите существующий файл SQLite.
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
                                  ? "postgres://nutser:пароль@localhost:5432/game"
                                  : "mysql://nutser:пароль@localhost:3306/game"
                              }
                              spellCheck={false}
                            />
                          </div>
                          <p className="db-hint">
                            {database.kind === "postgres"
                              ? "Формат: postgres://пользователь:пароль@хост:5432/база"
                              : "Формат: mysql://пользователь:пароль@хост:3306/база (MariaDB тоже подходит)"}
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
                          Проверить подключение
                        </button>
                        <button
                          type="button"
                          className="db-guide-link"
                          onClick={() => setGuideOpen(true)}
                        >
                          <Code2 size={14} />
                          Интеграция с игрой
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
                        Игрок не видит параметры базы. Игра получает только токен
                        сессии и локальный API лаунчера — без строки подключения.
                      </p>

                      <div className="db-warning">
                        <ShieldCheck size={13} />
                        {database.kind === "sqlite" ? (
                          <span>
                            Файл базы хранит аккаунты игроков. Делайте резервные
                            копии и не публикуйте его отдельно от лаунчера.
                          </span>
                        ) : (
                          <span>
                            Строка подключения хранится в зашифрованном профиле и
                            не показывается игроку. Но ключ находится внутри
                            лаунчера — используйте отдельного пользователя БД с
                            минимальными правами.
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
                            Подтверждение e-mail <em>необязательно</em>
                          </span>
                          <small>SMTP для отправки кодов игрокам</small>
                        </div>
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={emailOpen}
                            onChange={(event) => toggleEmail(event.target.checked)}
                          />
                          <span />
                          Включить
                        </label>
                      </div>

                      {emailOpen ? (
                        <>
                          <div className="field-grid">
                            <label className="field">
                              <span className="field-label">SMTP-хост</span>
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
                              <span className="field-label">Порт</span>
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
                              <span className="field-label">SMTP-логин</span>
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
                              <span className="field-label">SMTP-пароль</span>
                              <div className="field-control plain">
                                <LockKeyhole size={16} />
                                <input
                                  type="password"
                                  value={email.smtpPassword}
                                  onChange={(event) =>
                                    updateEmail({ smtpPassword: event.target.value })
                                  }
                                  placeholder="Пароль или пароль приложения"
                                />
                              </div>
                            </label>
                          </div>

                          <div className="field-grid">
                            <label className="field">
                              <span className="field-label">Адрес отправителя</span>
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
                              <span className="field-label">Имя отправителя</span>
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
                            <span className="field-label">Шифрование</span>
                            <div className="db-kind-tabs" role="tablist">
                              {[
                                { id: "starttls", label: "STARTTLS · 587" },
                                { id: "tls", label: "TLS · 465" },
                                { id: "none", label: "Без TLS · 25" },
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
                            Письмо отправляется напрямую с компьютера игрока через
                            ваш SMTP. Для Gmail нужен «пароль приложения», для
                            домена — SMTP хостинга. Порт и шифрование должны
                            совпадать с настройками провайдера.
                          </p>
                          <div className="db-warning">
                            <ShieldCheck size={13} />
                            <span>
                              Пароль SMTP хранится в зашифрованном профиле и не
                              показывается игроку. Используйте отдельный ящик только
                              для рассылки кодов.
                            </span>
                          </div>
                        </>
                      ) : (
                        <p className="db-hint">
                          Если SMTP не настроен, игроки не смогут подтвердить
                          e-mail в профиле. Вход и игра будут работать без
                          подтверждения.
                        </p>
                      )}
                    </div>
                    )}

                    <label className="field">
                      <span className="field-label">Куда сохранить лаунчер</span>
                      <div className="field-control plain">
                        <HardDrive size={16} />
                        <input
                          value={form.outputDir}
                          onChange={(event) => update("outputDir", event.target.value)}
                          placeholder="Выберите папку"
                          spellCheck={false}
                        />
                        <button
                          type="button"
                          className="field-browse"
                          onClick={() => void chooseFolder("outputDir")}
                        >
                          Обзор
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
                      {busy ? "Собираем клиент..." : "Создать лаунчер"}
                      {!busy && <ArrowRight size={17} className="btn-arrow" />}
                    </button>

                    <div className="builder-footnote">
                      <span><ShieldCheck size={12} /> аккаунты готовы к запуску игры</span>
                      <span><ShieldCheck size={12} /> 2FA включается в профиле</span>
                    </div>
                  </form>
                  {isPreviewMode && (
                    <div className="preview-note">
                      Предпросмотр: сборка имитируется, файлы не создаются.
                    </div>
                  )}
                </>
              ) : (
                <div className="build-success">
                  <div className="success-mark">
                    <span className="success-ring" />
                    <CircleCheck size={36} />
                  </div>
                  <span className="eyebrow">СБОРКА ЗАВЕРШЕНА</span>
                  <h2>Установщики готовы</h2>
                  <p>
                    Клиент <strong>{result.launcherName || result.gameName}</strong> собран
                    для {result.artifacts.length}{" "}
                    {result.artifacts.length === 1 ? "платформы" : "платформ"}.
                    Аккаунты хранятся на сервере, а не на компьютере игрока.
                    2FA {twoFactor ? "включена" : "отключена"}, подтверждение e-mail
                    {emailConfirmation ? " включено" : " отключено"}.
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
                              Скачать
                            </button>
                          )}
                          <button
                            className="btn btn-ghost btn-compact"
                            onClick={() => void api.openPath(artifact.directory)}
                          >
                            <FolderOpen size={14} />
                            Папка
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="build-path">
                    <span>АККАУНТЫ</span>
                    <code>{result.auth}</code>
                  </div>
                  <div className="build-path">
                    <span>ХРАНИЛИЩЕ</span>
                    <code>{result.database}</code>
                  </div>

                  {result.devBuild && (
                    <div className="dev-warning">
                      <AlertCircle size={15} />
                      <span>
                        Это отладочная сборка: скопированный лаунчер обращается к
                        dev-серверу. Для раздачи игрокам соберите релиз через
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
                        Скачать все
                      </button>
                    )}
                    <button
                      className="btn btn-ghost"
                      onClick={() => void api.openPath(result.directory)}
                    >
                      <FolderOpen size={16} />
                      Открыть папку
                    </button>
                    <button
                      className="btn btn-ghost"
                      onClick={() => {
                        void api.runLauncher(result.executable);
                        toast.push(
                          "info",
                          "Запуск лаунчера",
                          "Если клиент не открылся, проверьте релизную сборку.",
                        );
                      }}
                    >
                      <Play size={16} />
                      Проверить
                    </button>
                  </div>

                  <button className="text-back" onClick={() => setGuideOpen(true)}>
                    <Code2 size={14} />
                    Подключить аккаунты в игре
                  </button>

                  <button className="text-back" onClick={reset}>
                    <Sparkles size={14} />
                    Создать ещё один лаунчер
                  </button>
                </div>
              )}
            </section>
          </div>

          <div className="studio-features">
            <div className="studio-feature">
              <span className="feature-icon"><Database size={18} /></span>
              <div>
                <small>АККАУНТЫ</small>
                <strong>Только на сервере</strong>
                <p>Аккаунты и пароли не хранятся на компьютере игрока — только на вашем Auth API.</p>
              </div>
            </div>
            <div className="studio-feature">
              <span className="feature-icon"><ShieldCheck size={18} /></span>
              <div>
                <small>ЗАЩИТА</small>
                <strong>2FA по желанию</strong>
                <p>Argon2id для пароля, двухфакторная защита и подтверждение e-mail — в профиле.</p>
              </div>
            </div>
            <div className="studio-feature">
              <span className="feature-icon"><Code2 size={18} /></span>
              <div>
                <small>ИНТЕГРАЦИЯ</small>
                <strong>Токен сессии для игры</strong>
                <p>Игра читает общую БД и проверяет сессию по SHA-256.</p>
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
