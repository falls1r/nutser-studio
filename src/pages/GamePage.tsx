import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  FolderOpen,
  Gamepad2,
  Loader2,
  Play,
  Server,
  Square,
  Clock3,
  ShieldCheck,
  Download,
} from "lucide-react";
import { api, isTauri } from "../lib/api";
import type { Dashboard, GameProfile } from "../lib/types";
import { basename, dirname, formatRelative } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { useToast } from "../components/Toast";
import { Markdown } from "../components/Markdown";

interface GamePageProps {
  dashboard: Dashboard;
  games: GameProfile[];
  selectedGameId: string;
  onSelectGame: (id: string) => void;
  token: string;
  gameBusy: boolean;
  onToggleGame: () => void;
  onRefresh: () => void;
}

export function GamePage({
  dashboard,
  games,
  selectedGameId,
  onSelectGame,
  token,
  gameBusy,
  onToggleGame,
  onRefresh,
}: GamePageProps) {
  const toast = useToast();
  const { t } = useI18n();
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const { game, status } = dashboard;
  const cover = game.screenshots[0];
  const lastLaunch = dashboard.activity.find((item) => item.kind === "game_launch");

  const openFolder = async () => {
    try {
      await api.openPath(dirname(game.executable));
    } catch (caught) {
      toast.push(
        "error",
        t("Could not open the folder"),
        caught instanceof Error ? caught.message : undefined,
      );
    }
  };

  const download = async () => {
    if (downloading) return;
    if (!game.downloadUrl) {
      toast.push(
        "error",
        t("Download unavailable"),
        t("The administrator has not provided a game download link."),
      );
      return;
    }
    setDownloading(true);
    setProgress(0);
    let unlisten: (() => void) | undefined;
    if (isTauri) {
      try {
        unlisten = await listen<{
          gameId: string;
          received: number;
          total: number;
          stage: string;
        }>("game-download", (event) => {
          if (event.payload.gameId !== game.id) return;
          if (event.payload.total > 0) {
            setProgress(
              Math.min(1, event.payload.received / event.payload.total),
            );
          }
        });
      } catch {
        // Progress is optional.
      }
    }
    try {
      await api.downloadGame(token, game.id);
      toast.push("success", t("Game installed"), t("{name} is ready to launch.", { name: game.name }));
      onRefresh();
    } catch (caught) {
      toast.push(
        "error",
        t("Could not download the game"),
        caught instanceof Error ? caught.message : undefined,
      );
    } finally {
      unlisten?.();
      setDownloading(false);
      setProgress(null);
    }
  };

  useEffect(() => {
    setDownloading(false);
    setProgress(null);
  }, [game.id]);

  return (
    <div className="game-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow line-eyebrow">
            {t("LIBRARY")} / {String(games.length).padStart(2, "0")}
          </span>
          <h1>{t("Game library")}</h1>
        </div>
        <span className="page-heading-meta">
          <span className={`status-dot${status.running ? " live" : ""}`} />
          {status.running ? t("process running") : t("ready to launch")}
        </span>
      </header>

      <section className="game-library">
        {games.map((entry, index) => (
          <button
            key={entry.id}
            type="button"
            className={`game-library-card${entry.id === selectedGameId ? " active" : ""}${entry.available ? "" : " locked"}`}
            onClick={() => onSelectGame(entry.id)}
          >
            <span className="game-library-index">
              {String(index + 1).padStart(2, "0")}
            </span>
            <span className="game-library-copy">
              <strong>{entry.name}</strong>
              <small>{basename(entry.executable)}</small>
            </span>
            {!entry.available ? (
              <span className="game-library-state locked">{t("NO ACCESS")}</span>
            ) : entry.id === selectedGameId && status.running ? (
              <span className="game-library-state live">{t("IN GAME")}</span>
            ) : entry.id === selectedGameId ? (
              <span className="game-library-state">{t("SELECTED")}</span>
            ) : (
              <span className="game-library-state muted">{t("PLAY")}</span>
            )}
          </button>
        ))}
      </section>

      <section className="game-detail">
        <div className={`game-detail-art${cover ? " has-cover" : ""}`}>
          {cover && <img className="game-cover" src={cover} alt="" />}
          <span className="game-art-glow" />
          <span className="game-art-ring large" />
          <span className="game-art-line" />
          <div className="game-detail-initials">
            {game.name
              .split(/\s+/)
              .slice(0, 2)
              .map((word) => word[0])
              .join("")
              .toUpperCase()}
          </div>
          <div className="game-detail-art-copy">
            <span>{t("INSTALLED · VERIFIED")}</span>
            <strong>{game.name}</strong>
            <small>{basename(game.executable)}</small>
          </div>
          {status.running && (
            <span className="game-live-badge">
              <span className="status-dot live" />
              {t("RUNNING")}
            </span>
          )}
        </div>

        <div className="game-detail-info">
          <span className="eyebrow">{t("GAME CLIENT")}</span>
          <h2>{game.name}</h2>
          <p>
            {!game.available
              ? t("Access to this game is granted by the administrator. Once granted, the game will appear in the library.")
              : status.running
                ? t("The game was launched through the launcher. The session is secure and the process is tracked.")
                : t("The executable is connected to the launcher. Launch settings are saved and the game is ready.")}
          </p>

          <div className="game-facts">
            <div>
              <span><Gamepad2 size={13} /> {t("STATE")}</span>
              <strong>{status.running ? t("IN GAME") : t("READY")}</strong>
            </div>
            <div>
              <span><Clock3 size={13} /> {t("LAST LAUNCH")}</span>
              <strong>{lastLaunch ? formatRelative(lastLaunch.createdAt) : t("never")}</strong>
            </div>
            <div>
              <span><Server size={13} /> {t("SERVER")}</span>
              <strong>{game.serverName || t("not specified")}</strong>
            </div>
          </div>

          <div className="game-actions">
            <button
              className={`btn ${!game.available || (!game.installed && !game.downloadUrl) ? "btn-ghost" : status.running ? "btn-danger-soft" : "btn-primary"} btn-launch`}
              onClick={
                game.installed
                  ? onToggleGame
                  : () => void download()
              }
              disabled={
                gameBusy ||
                downloading ||
                !game.available ||
                (!game.installed && !game.downloadUrl)
              }
            >
              {downloading || gameBusy ? (
                <Loader2 size={17} className="spin" />
              ) : !game.available ? (
                <ShieldCheck size={16} />
              ) : !game.installed ? (
                <Download size={16} />
              ) : status.running ? (
                <Square size={15} />
              ) : (
                <Play size={17} fill="currentColor" />
              )}
              {!game.available
                ? t("No access")
                : downloading
                  ? progress !== null
                    ? t("Downloading {percent}%", { percent: Math.round(progress * 100) })
                    : t("Downloading...")
                  : !game.installed
                    ? game.downloadUrl
                      ? t("Download game")
                      : t("Not installed")
                    : status.running
                      ? t("Stop game")
                      : t("Start game")}
            </button>
            <button className="btn btn-ghost" onClick={() => void openFolder()}>
              <FolderOpen size={16} />
              {t("Game folder")}
            </button>
          </div>
          {downloading && progress !== null && (
            <div className="download-progress">
              <span style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
          )}
          {status.running && status.pid && (
            <span className="game-pid">
              PID {status.pid} · {t("tracked by the launcher")}
            </span>
          )}
        </div>
      </section>

      {(game.screenshots.length > 0 || game.trailerUrl) && (
        <section className="game-media">
          {game.screenshots.length > 0 && (
            <div className="game-media-block">
              <span className="card-kicker">{t("SCREENSHOTS")}</span>
              <div className="media-grid player-media">
                {game.screenshots.map((shot, index) => (
                  <button
                    key={index}
                    type="button"
                    className="media-thumb"
                    onClick={() => setLightbox(shot)}
                  >
                    <img src={shot} alt={t("Screenshot {number}", { number: index + 1 })} />
                  </button>
                ))}
              </div>
            </div>
          )}
          {game.trailerUrl && (
            <div className="game-media-block">
              <span className="card-kicker">{t("TRAILER")}</span>
              {/\.(mp4|webm)(\?|$)/i.test(game.trailerUrl) ? (
                <video
                  className="game-trailer"
                  src={game.trailerUrl}
                  controls
                  preload="metadata"
                />
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary btn-compact"
                  onClick={() => void api.openUrl(game.trailerUrl)}
                >
                  <Play size={14} fill="currentColor" />
                  {t("Watch trailer")}
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {game.description && (
        <section className="glass-card game-description">
          <Markdown source={game.description} />
        </section>
      )}

      {lightbox && (
        <div className="media-lightbox" onClick={() => setLightbox(null)}>
          <img src={lightbox} alt={t("Game screenshot")} />
        </div>
      )}
    </div>
  );
}
