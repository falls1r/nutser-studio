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
        "Не удалось открыть папку",
        caught instanceof Error ? caught.message : undefined,
      );
    }
  };

  const download = async () => {
    if (downloading) return;
    if (!game.downloadUrl) {
      toast.push("error", "Скачивание недоступно", "Администратор не указал ссылку на игру.");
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
        // прогресс не критичен
      }
    }
    try {
      await api.downloadGame(token, game.id);
      toast.push("success", "Игра установлена", `${game.name} готова к запуску.`);
      onRefresh();
    } catch (caught) {
      toast.push(
        "error",
        "Не удалось скачать игру",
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
            LIBRARY / {String(games.length).padStart(2, "0")}
          </span>
          <h1>Библиотека игр</h1>
        </div>
        <span className="page-heading-meta">
          <span className={`status-dot${status.running ? " live" : ""}`} />
          {status.running ? "процесс запущен" : "готова к запуску"}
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
              <span className="game-library-state locked">НЕТ ДОСТУПА</span>
            ) : entry.id === selectedGameId && status.running ? (
              <span className="game-library-state live">В ИГРЕ</span>
            ) : entry.id === selectedGameId ? (
              <span className="game-library-state">ВЫБРАНА</span>
            ) : (
              <span className="game-library-state muted">ИГРАТЬ</span>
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
            <span>INSTALLED · VERIFIED</span>
            <strong>{game.name}</strong>
            <small>{basename(game.executable)}</small>
          </div>
          {status.running && (
            <span className="game-live-badge">
              <span className="status-dot live" />
              RUNNING
            </span>
          )}
        </div>

        <div className="game-detail-info">
          <span className="eyebrow">ИГРОВОЙ КЛИЕНТ</span>
          <h2>{game.name}</h2>
          <p>
            {!game.available
              ? "Доступ к этой игре выдаётся администратором. После выдачи игра появится в библиотеке."
              : status.running
                ? "Игра запущена через лаунчер. Сессия защищена, процесс отслеживается."
                : "Исполняемый файл подключён к лаунчеру. Параметры запуска сохранены, игра готова к работе."}
          </p>

          <div className="game-facts">
            <div>
              <span><Gamepad2 size={13} /> СОСТОЯНИЕ</span>
              <strong>{status.running ? "В ИГРЕ" : "ГОТОВА"}</strong>
            </div>
            <div>
              <span><Clock3 size={13} /> ПОСЛЕДНИЙ ЗАПУСК</span>
              <strong>{lastLaunch ? formatRelative(lastLaunch.createdAt) : "ещё не было"}</strong>
            </div>
            <div>
              <span><Server size={13} /> СЕРВЕР</span>
              <strong>{game.serverName || "не указан"}</strong>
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
                ? "Нет доступа"
                : downloading
                  ? progress !== null
                    ? `Скачивание ${Math.round(progress * 100)}%`
                    : "Скачивание..."
                  : !game.installed
                    ? game.downloadUrl
                      ? "Скачать игру"
                      : "Не установлена"
                    : status.running
                      ? "Остановить игру"
                      : "Запустить игру"}
            </button>
            <button className="btn btn-ghost" onClick={() => void openFolder()}>
              <FolderOpen size={16} />
              Папка игры
            </button>
          </div>
          {downloading && progress !== null && (
            <div className="download-progress">
              <span style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
          )}
          {status.running && status.pid && (
            <span className="game-pid">PID {status.pid} · отслеживается лаунчером</span>
          )}
        </div>
      </section>

      {(game.screenshots.length > 0 || game.trailerUrl) && (
        <section className="game-media">
          {game.screenshots.length > 0 && (
            <div className="game-media-block">
              <span className="card-kicker">СКРИНШОТЫ</span>
              <div className="media-grid player-media">
                {game.screenshots.map((shot, index) => (
                  <button
                    key={index}
                    type="button"
                    className="media-thumb"
                    onClick={() => setLightbox(shot)}
                  >
                    <img src={shot} alt={`Скриншот ${index + 1}`} />
                  </button>
                ))}
              </div>
            </div>
          )}
          {game.trailerUrl && (
            <div className="game-media-block">
              <span className="card-kicker">ТРЕЙЛЕР</span>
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
                  Смотреть трейлер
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
          <img src={lightbox} alt="Скриншот игры" />
        </div>
      )}
    </div>
  );
}
