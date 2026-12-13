import {
  Activity,
  ArrowUpRight,
  Download,
  Gamepad2,
  Loader2,
  Mail,
  Play,
  Server,
  ShieldCheck,
  Square,
} from "lucide-react";
import type { Dashboard, Session } from "../lib/types";
import { formatDate, formatRelative } from "../lib/format";
import type { PlayerPage } from "./PlayerShell";

interface DashboardPageProps {
  dashboard: Dashboard;
  session: Session;
  gameBusy: boolean;
  loading: boolean;
  onToggleGame: () => void;
  onNavigate: (page: PlayerPage) => void;
}

export function DashboardPage({
  dashboard,
  session,
  gameBusy,
  loading,
  onToggleGame,
  onNavigate,
}: DashboardPageProps) {
  const { game, status, user } = dashboard;
  const cover = game.screenshots[0];
  const longName = game.name.length > 18;

  return (
    <div className="dashboard">
      <section className="dash-hero">
        <div className="dash-hero-copy">
          <span className="eyebrow line-eyebrow">
            {status.running ? "ИГРА ЗАПУЩЕНА / СЕССИЯ АКТИВНА" : "ГЛАВНАЯ / ONLINE"}
          </span>
          <h1 className={longName ? "long" : ""}>
            <span>С возвращением, {user.displayName}.</span>
            {game.name}
          </h1>

          <div className="dash-actions">
            <button
              className={`btn ${!game.available || !game.installed ? "btn-ghost" : status.running ? "btn-danger-soft" : "btn-primary"} btn-launch`}
              onClick={!game.installed ? () => onNavigate("game") : onToggleGame}
              disabled={gameBusy || !game.available}
            >
              {gameBusy ? (
                <Loader2 size={18} className="spin" />
              ) : !game.available ? (
                <ShieldCheck size={16} />
              ) : !game.installed ? (
                <Download size={17} />
              ) : status.running ? (
                <Square size={16} />
              ) : (
                <Play size={18} fill="currentColor" />
              )}
              {!game.available
                ? "Нет доступа"
                : !game.installed
                  ? game.downloadUrl
                    ? "Скачать игру"
                    : "Не установлена"
                  : gameBusy
                    ? "Подождите..."
                    : status.running
                      ? "Остановить игру"
                      : "Запустить игру"}
            </button>
            <button className="btn btn-ghost" onClick={() => onNavigate("game")}>
              <Gamepad2 size={17} />
              Библиотека
            </button>
          </div>
        </div>

        <aside className="dash-stats">
          <div className="dash-stat">
            <span>ИГР</span>
            <strong>{String(dashboard.games.length).padStart(2, "0")}</strong>
            <small>в библиотеке</small>
          </div>
          <div className="dash-stat">
            <span>ЗАПУСКОВ</span>
            <strong>{String(dashboard.launchCount).padStart(2, "0")}</strong>
            <small>за всё время</small>
          </div>
          <div className="dash-stat">
            <span>УЧАСТНИК</span>
            <strong className="stat-date">{formatDate(dashboard.memberSince)}</strong>
            <small>с нами</small>
          </div>
        </aside>
      </section>

      <section className="dash-cards">
        <article className="glass-card game-card">
          <div className={`game-card-art${cover ? " has-cover" : ""}`}>
            {cover && <img className="game-cover" src={cover} alt="" />}
            <span className="game-art-glow" />
            <span className="game-art-ring" />
            <span className="game-art-line" />
            <div className="game-art-initials">
              {game.name
                .split(/\s+/)
                .slice(0, 2)
                .map((word) => word[0])
                .join("")
                .toUpperCase()}
            </div>
            <span className="game-art-status">
              <span className={`status-dot${status.running ? " live" : ""}`} />
              {!game.installed ? "NEW" : !game.available ? "LOCKED" : status.running ? `PID ${status.pid ?? "—"}` : "READY"}
            </span>
          </div>
          <div className="game-card-body">
            <span className="card-kicker">БИБЛИОТЕКА</span>
            <h3>{game.name}</h3>
            <p>
              {!game.available
                ? "Доступ к игре выдаётся администратором."
                : !game.installed
                  ? "Игра ещё не скачана. Откройте библиотеку и установите её."
                  : status.running
                    ? "Игра работает. Лаунчер отслеживает процесс."
                    : "Готова к запуску. Все параметры сохранены."}
            </p>
            <button
              className="card-link"
              onClick={!game.installed ? () => onNavigate("game") : onToggleGame}
              disabled={gameBusy || !game.available}
            >
              {!game.available
                ? "Нет доступа"
                : !game.installed
                  ? "Скачать"
                  : status.running
                    ? "Остановить"
                    : "Запустить"}
              {gameBusy ? (
                <Loader2 size={14} className="spin" />
              ) : !game.available ? (
                <ShieldCheck size={13} />
              ) : !game.installed ? (
                <Download size={14} />
              ) : status.running ? (
                <Square size={13} />
              ) : (
                <ArrowUpRight size={15} />
              )}
            </button>
          </div>
        </article>

        <article className="glass-card" onClick={() => onNavigate("game")}>
          <div className="card-topline">
            <span className="card-kicker">СЕРВЕР</span>
            <span className="mini-status">ONLINE</span>
          </div>
          <div className="card-symbol server">
            <Server size={24} />
          </div>
          <h3>{game.serverName || "Сервер не указан"}</h3>
          <p>
            {game.available
              ? "Игровой сервер подключён к лаунчеру."
              : "Доступ к игре и серверу выдаёт администратор."}
          </p>
          <div className="card-footer-row">
            <span className={`tiny-pill${game.available ? " success" : ""}`}>
              {game.available ? "доступен" : "закрыт"}
            </span>
            <ArrowUpRight size={15} />
          </div>
        </article>

        <article className="glass-card" onClick={() => onNavigate("settings")}>
          <div className="card-topline">
            <span className="card-kicker">АККАУНТ</span>
            <span className="mini-status">{user.emailVerified ? "OK" : "MAIL"}</span>
          </div>
          <div className="card-symbol mail">
            <Mail size={24} />
          </div>
          <h3>{user.emailVerified ? "E-mail подтверждён" : "Подтвердите e-mail"}</h3>
          <p>
            {user.emailVerified
              ? "Адрес привязан к аккаунту. Его можно изменить в настройках профиля."
              : "Подтвердите адрес в профиле, чтобы защитить аккаунт и получать важные уведомления."}
          </p>
          <div className="card-footer-row">
            <span className={`tiny-pill${user.emailVerified ? " success" : ""}`}>
              {user.emailVerified ? "подтверждён" : "ожидает"}
            </span>
            <ArrowUpRight size={15} />
          </div>
        </article>

        <article className="glass-card" onClick={() => onNavigate("activity")}>
          <div className="card-topline">
            <span className="card-kicker">ПОСЛЕДНИЕ СОБЫТИЯ</span>
            <Activity size={15} />
          </div>
          <div className="mini-activity">
            {dashboard.activity.slice(0, 3).map((item) => (
              <div className="mini-activity-row" key={item.id}>
                <span className={`activity-dot ${item.kind}`} />
                <div>
                  <strong>{item.title}</strong>
                  <small>{formatRelative(item.createdAt)}</small>
                </div>
              </div>
            ))}
          </div>
          <div className="card-footer-row">
            <span className="tiny-pill">журнал</span>
            <ArrowUpRight size={15} />
          </div>
        </article>
      </section>
    </div>
  );
}
