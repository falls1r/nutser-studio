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
import { useI18n } from "../lib/i18n";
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
  const { t } = useI18n();
  const { game, status, user } = dashboard;
  const cover = game.screenshots[0];
  const longName = game.name.length > 18;

  return (
    <div className="dashboard">
      <section className="dash-hero">
        <div className="dash-hero-copy">
          <span className="eyebrow line-eyebrow">
            {status.running ? t("GAME RUNNING / SESSION ACTIVE") : t("HOME / ONLINE")}
          </span>
          <h1 className={longName ? "long" : ""}>
            <span>{t("Welcome back, {name}.", { name: user.displayName })}</span>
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
                ? t("No access")
                : !game.installed
                  ? game.downloadUrl
                    ? t("Download game")
                    : t("Not installed")
                  : gameBusy
                    ? t("Please wait...")
                    : status.running
                      ? t("Stop game")
                      : t("Start game")}
            </button>
            <button className="btn btn-ghost" onClick={() => onNavigate("game")}>
              <Gamepad2 size={17} />
              {t("Library")}
            </button>
          </div>
        </div>

        <aside className="dash-stats">
          <div className="dash-stat">
            <span>{t("GAMES")}</span>
            <strong>{String(dashboard.games.length).padStart(2, "0")}</strong>
            <small>{t("in library")}</small>
          </div>
          <div className="dash-stat">
            <span>{t("LAUNCHES")}</span>
            <strong>{String(dashboard.launchCount).padStart(2, "0")}</strong>
            <small>{t("all time")}</small>
          </div>
          <div className="dash-stat">
            <span>{t("MEMBER")}</span>
            <strong className="stat-date">{formatDate(dashboard.memberSince)}</strong>
            <small>{t("with us")}</small>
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
              {!game.installed
                ? t("NEW")
                : !game.available
                  ? t("LOCKED")
                  : status.running
                    ? `PID ${status.pid ?? "—"}`
                    : t("READY")}
            </span>
          </div>
          <div className="game-card-body">
            <span className="card-kicker">{t("LIBRARY")}</span>
            <h3>{game.name}</h3>
            <p>
              {!game.available
                ? t("Access to the game is granted by the administrator.")
                : !game.installed
                  ? t("The game has not been downloaded yet. Open the library and install it.")
                  : status.running
                    ? t("The game is running. The launcher is tracking the process.")
                    : t("Ready to launch. All settings are saved.")}
            </p>
            <button
              className="card-link"
              onClick={!game.installed ? () => onNavigate("game") : onToggleGame}
              disabled={gameBusy || !game.available}
            >
              {!game.available
                ? t("No access")
                : !game.installed
                  ? t("Download")
                  : status.running
                    ? t("Stop")
                    : t("Start")}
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
            <span className="card-kicker">{t("SERVER")}</span>
            <span className="mini-status">{t("ONLINE")}</span>
          </div>
          <div className="card-symbol server">
            <Server size={24} />
          </div>
          <h3>{game.serverName || t("Server not specified")}</h3>
          <p>
            {game.available
              ? t("The game server is connected to the launcher.")
              : t("Access to the game and server is granted by the administrator.")}
          </p>
          <div className="card-footer-row">
            <span className={`tiny-pill${game.available ? " success" : ""}`}>
              {game.available ? t("available") : t("closed")}
            </span>
            <ArrowUpRight size={15} />
          </div>
        </article>

        <article className="glass-card" onClick={() => onNavigate("settings")}>
          <div className="card-topline">
            <span className="card-kicker">{t("ACCOUNT")}</span>
            <span className="mini-status">{user.emailVerified ? t("OK") : t("MAIL")}</span>
          </div>
          <div className="card-symbol mail">
            <Mail size={24} />
          </div>
          <h3>{user.emailVerified ? t("E-mail confirmed") : t("Confirm your e-mail")}</h3>
          <p>
            {user.emailVerified
              ? t("The address is linked to the account. You can change it in profile settings.")
              : t("Confirm your address in your profile to secure your account and receive important notifications.")}
          </p>
          <div className="card-footer-row">
            <span className={`tiny-pill${user.emailVerified ? " success" : ""}`}>
              {user.emailVerified ? t("confirmed") : t("waiting")}
            </span>
            <ArrowUpRight size={15} />
          </div>
        </article>

        <article className="glass-card" onClick={() => onNavigate("activity")}>
          <div className="card-topline">
            <span className="card-kicker">{t("RECENT ACTIVITY")}</span>
            <Activity size={15} />
          </div>
          <div className="mini-activity">
            {dashboard.activity.slice(0, 3).map((item) => (
              <div className="mini-activity-row" key={item.id}>
                <span className={`activity-dot ${item.kind}`} />
                <div>
                  <strong>{t(item.title)}</strong>
                  <small>{formatRelative(item.createdAt)}</small>
                </div>
              </div>
            ))}
          </div>
          <div className="card-footer-row">
            <span className="tiny-pill">{t("journal")}</span>
            <ArrowUpRight size={15} />
          </div>
        </article>
      </section>
    </div>
  );
}
