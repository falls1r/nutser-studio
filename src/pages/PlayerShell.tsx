import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity as ActivityIcon,
  AlertCircle,
  Gamepad2,
  Home,
  Loader2,
  LogOut,
  RefreshCw,
  Settings,
} from "lucide-react";
import { api, NutserError } from "../lib/api";
import type {
  Dashboard,
  GameStatus,
  RuntimeInfo,
  Session,
  User,
} from "../lib/types";
import { initials } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { TitleBar } from "../components/TitleBar";
import { useToast } from "../components/Toast";
import { DashboardPage } from "./DashboardPage";
import { GamePage } from "./GamePage";
import { ActivityPage } from "./ActivityPage";
import { SettingsPage } from "./SettingsPage";

export type PlayerPage = "home" | "game" | "activity" | "settings";

const pageLabelKeys: Record<PlayerPage, string> = {
  home: "Home",
  game: "Library",
  activity: "Activity",
  settings: "Settings",
};

interface PlayerShellProps {
  runtime: RuntimeInfo;
  session: Session;
  onSessionChange: (session: Session) => void;
  onLogout: () => Promise<void>;
}

export function PlayerShell({
  runtime,
  session,
  onSessionChange,
  onLogout,
}: PlayerShellProps) {
  const toast = useToast();
  const { t } = useI18n();
  const [page, setPage] = useState<PlayerPage>("home");
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [selectedGameId, setSelectedGameId] = useState<string | null>(() =>
    localStorage.getItem(`nutser.game.${runtime.profile?.id ?? "player"}`),
  );
  const [loading, setLoading] = useState(true);
  const [gameBusy, setGameBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wasRunning = useRef(false);
  const manualStop = useRef(false);

  const handleError = useCallback(
    (caught: unknown, fallback: string) => {
      if (caught instanceof NutserError && caught.code === "unauthorized") {
        void onLogout();
        return;
      }
      const message = caught instanceof Error ? caught.message : t(fallback);
      setError(message);
      toast.push("error", t("Error"), message);
    },
    [onLogout, t, toast],
  );

  const loadDashboard = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const data = await api.dashboard(session.token);
        setDashboard(data);
        setError(null);
      } catch (caught) {
        handleError(caught, "Could not load launcher data.");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [handleError, session.token],
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const key = `nutser.game.${runtime.profile?.id ?? "player"}`;
    if (selectedGameId) localStorage.setItem(key, selectedGameId);
  }, [runtime.profile?.id, selectedGameId]);

  useEffect(() => {
    if (!dashboard) return;
    if (wasRunning.current && !dashboard.status.running) {
      if (manualStop.current) {
        manualStop.current = false;
      } else {
        toast.push("info", t("Game closed"), t("Process finished. Launcher is ready again."));
      }
    }
    wasRunning.current = dashboard.status.running;
  }, [dashboard?.status.running, t, toast]);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const status = await api.gameStatus(session.token);
        if (cancelled) return;
        setDashboard((current) =>
          current ? { ...current, status } : current,
        );
      } catch (caught) {
        if (
          !cancelled &&
          caught instanceof NutserError &&
          caught.code === "unauthorized"
        ) {
          void onLogout();
        }
      }
    };
    const timer = window.setInterval(() => void poll(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [onLogout, session.token]);

  const toggleGame = async () => {
    if (!dashboard || gameBusy) return;
    const selected =
      dashboard.games.find((game) => game.id === selectedGameId) ??
      dashboard.games[0] ??
      dashboard.game;
    if (!selected.available) {
      toast.push(
        "info",
        t("No access to game"),
        t("This is an extra game. Access is granted by the administrator."),
      );
      return;
    }
    const selectedRunning =
      dashboard.status.running && dashboard.status.gameId === selected.id;
    if (dashboard.status.running && !selectedRunning) {
      toast.push(
        "info",
        t("Another game is already running"),
        t("Stop it on the game page first."),
      );
      return;
    }
    setGameBusy(true);
    try {
      if (selectedRunning) {
        manualStop.current = true;
        const status = await api.stopGame(session.token);
        setDashboard((current) => (current ? { ...current, status } : current));
        toast.push("info", t("Game stopped"), selected.name);
      } else {
        const launched = await api.launchGame(session.token, selected.id);
        setDashboard((current) =>
          current
            ? {
                ...current,
                status: {
                  running: true,
                  pid: launched.pid,
                  startedAt: launched.startedAt,
                  gameId: selected.id,
                },
              }
            : current,
        );
        toast.push(
          "success",
          t("Game is launching"),
          `${selected.name} · PID ${launched.pid}`,
        );
        window.setTimeout(() => void loadDashboard(true), 2400);
      }
    } catch (caught) {
      handleError(caught, "Could not launch the game.");
    } finally {
      setGameBusy(false);
    }
  };

  const updateStatus = (status: GameStatus) => {
    setDashboard((current) => (current ? { ...current, status } : current));
  };

  const handleUserUpdated = (user: User) => {
    setDashboard((current) => (current ? { ...current, user } : current));
    onSessionChange({ ...session, user });
  };

  const pageComponent = () => {
    if (loading && !dashboard) {
      return <PlayerSkeleton />;
    }
    if (error && !dashboard) {
      return (
        <div className="page-error">
          <AlertCircle size={24} />
          <h2>{t("Could not load launcher")}</h2>
          <p>{error}</p>
          <button className="btn btn-primary" onClick={() => void loadDashboard()}>
            <RefreshCw size={16} />
            {t("Try again")}
          </button>
        </div>
      );
    }
    if (!dashboard) return null;

    const selectedGame =
      dashboard.games.find((game) => game.id === selectedGameId) ??
      dashboard.games[0] ??
      dashboard.game;
    const selectedRunning =
      dashboard.status.running && dashboard.status.gameId === selectedGame.id;
    const viewDashboard: Dashboard = {
      ...dashboard,
      game: selectedGame,
      status: {
        ...dashboard.status,
        running: selectedRunning,
      },
    };

    if (page === "home") {
      return (
        <DashboardPage
          dashboard={viewDashboard}
          session={session}
          gameBusy={gameBusy}
          onToggleGame={toggleGame}
          onNavigate={setPage}
          loading={loading}
        />
      );
    }
    if (page === "game") {
      return (
        <GamePage
          dashboard={viewDashboard}
          games={dashboard.games}
          selectedGameId={selectedGame.id}
          onSelectGame={setSelectedGameId}
          token={session.token}
          gameBusy={gameBusy}
          onToggleGame={toggleGame}
          onRefresh={() => void loadDashboard(true)}
        />
      );
    }
    if (page === "activity") {
      return <ActivityPage dashboard={dashboard} />;
    }
    return (
      <SettingsPage
        dashboard={viewDashboard}
        session={session}
        onUserUpdated={handleUserUpdated}
        onLogout={onLogout}
        twoFactorEnabled={runtime.profile?.twoFactor !== false}
        emailConfirmationEnabled={runtime.profile?.emailConfirmation !== false}
      />
    );
  };

  return (
    <div className="player-screen">
      <TitleBar
        mode="player"
        gameName={runtime.profile?.launcherName?.trim() || runtime.profile?.gameName}
        logo={runtime.profile?.logoDataUrl}
      />

      <div className="player-layout">
        <aside className="player-rail">
          <nav className="rail-nav">
            <RailButton
              active={page === "home"}
              icon={<Home size={19} />}
              label={t("Home")}
              onClick={() => setPage("home")}
            />
            <RailButton
              active={page === "game"}
              icon={<Gamepad2 size={19} />}
              label={t("Library")}
              onClick={() => setPage("game")}
            />
            <RailButton
              active={page === "activity"}
              icon={<ActivityIcon size={19} />}
              label={t("Activity")}
              onClick={() => setPage("activity")}
            />
            <RailButton
              active={page === "settings"}
              icon={<Settings size={19} />}
              label={t("Settings")}
              onClick={() => setPage("settings")}
            />
          </nav>

          <div className="rail-bottom">
            <button
              className="rail-user"
              onClick={() => setPage("settings")}
              aria-label={t("Profile")}
            >
              <span className="avatar avatar-sm">
                {initials(dashboard?.user.displayName ?? session.user.displayName)}
              </span>
              <span>{t("Profile")}</span>
            </button>
            <button
              className="rail-logout"
              onClick={() => void onLogout()}
              aria-label={t("Sign out")}
              title={t("Sign out")}
            >
              <LogOut size={16} />
            </button>
          </div>
        </aside>

        <main className="player-main">
          <header className="player-topbar">
            <div className="breadcrumb">
              <strong>{t(pageLabelKeys[page]).toUpperCase()}</strong>
            </div>
          </header>

          <div className={`player-content page-${page}`}>{pageComponent()}</div>
        </main>
      </div>
    </div>
  );
}

function RailButton({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button className={`rail-button${active ? " active" : ""}`} onClick={onClick}>
      <span className="rail-icon">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

function PlayerSkeleton() {
  const { t } = useI18n();
  return (
    <div className="player-skeleton">
      <div className="skeleton-line w-25" />
      <div className="skeleton-line hero" />
      <div className="skeleton-line w-40" />
      <div className="skeleton-grid">
        {[0, 1, 2, 3].map((item) => (
          <div className="skeleton-card" key={item} />
        ))}
      </div>
      <div className="skeleton-loading">
        <Loader2 size={15} className="spin" />
        {t("Loading secure session")}
      </div>
    </div>
  );
}
