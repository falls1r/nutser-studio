import { useMemo, useState } from "react";
import {
  Activity as ActivityIcon,
  Database,
  Gamepad2,
  Play,
  Search,
  ShieldCheck,
  User,
} from "lucide-react";
import type { Activity, Dashboard } from "../lib/types";
import { formatRelative, formatTime } from "../lib/format";
import { getLocale, useI18n } from "../lib/i18n";

type Filter = "all" | "game" | "security" | "account";

const filters: Array<{ id: Filter; key: string }> = [
  { id: "all", key: "All" },
  { id: "game", key: "Game" },
  { id: "security", key: "Security" },
  { id: "account", key: "Account" },
];

function itemGroup(kind: string): Filter {
  if (kind === "game" || kind === "game_launch") return "game";
  if (kind === "security" || kind === "login") return "security";
  return "account";
}

function kindIcon(kind: string) {
  if (kind === "game" || kind === "game_launch") return <Play size={16} />;
  if (kind === "security" || kind === "login") return <ShieldCheck size={16} />;
  if (kind === "account") return <User size={16} />;
  return <ActivityIcon size={16} />;
}

export function ActivityPage({ dashboard }: { dashboard: Dashboard }) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const items = useMemo(
    () =>
      dashboard.activity.filter((item) => {
        const group = itemGroup(item.kind);
        const matchesFilter = filter === "all" || filter === group;
        const needle = query.trim().toLowerCase();
        const matchesQuery =
          !needle ||
          item.title.toLowerCase().includes(needle) ||
          item.detail.toLowerCase().includes(needle);
        return matchesFilter && matchesQuery;
      }),
    [dashboard.activity, filter, query],
  );

  return (
    <div className="activity-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow line-eyebrow">{t("ACTIVITY LOG / LIVE")}</span>
          <h1>{t("Activity")}</h1>
        </div>
      </header>

      <div className="activity-layout">
        <section className="glass-card activity-panel">
          <div className="activity-toolbar">
            <div className="filter-chips">
              {filters.map((item) => (
                <button
                  key={item.id}
                  className={filter === item.id ? "active" : ""}
                  onClick={() => setFilter(item.id)}
                >
                  {t(item.key)}
                </button>
              ))}
            </div>
            <label className="search-control">
              <Search size={14} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("Search events")}
              />
            </label>
          </div>

          <div className="activity-list">
            {items.length === 0 && (
              <div className="empty-state">
                <ActivityIcon size={22} />
                <strong>{t("No events found")}</strong>
                <p>{t("Try changing the filter or search query.")}</p>
              </div>
            )}
            {items.map((item) => (
              <ActivityRow item={item} key={item.id} />
            ))}
          </div>
        </section>

        <aside className="activity-summary">
          <div className="glass-card summary-card">
            <span className="card-kicker">{t("SUMMARY")}</span>
            <div className="summary-row">
              <span><Play size={14} /> {t("Launches")}</span>
              <strong>{dashboard.launchCount}</strong>
            </div>
            <div className="summary-row">
              <span><Database size={14} /> {t("Records")}</span>
              <strong>{dashboard.activity.length}</strong>
            </div>
          </div>

          <div className="activity-tip">
            <Gamepad2 size={16} />
            <span>{t("The log helps you track game launches and account sign-ins.")}</span>
          </div>
        </aside>
      </div>
    </div>
  );
}

function ActivityRow({ item }: { item: Activity }) {
  const { t } = useI18n();
  const group = itemGroup(item.kind);
  const date = new Date(item.createdAt * 1000);
  return (
    <div className="activity-row">
      <span className={`activity-icon ${group}`}>{kindIcon(item.kind)}</span>
      <div className="activity-copy">
        <strong>{t(item.title)}</strong>
        <span>{item.detail}</span>
      </div>
      <div className="activity-time">
        <strong>{formatRelative(item.createdAt)}</strong>
        <span>
          {date.toLocaleDateString(getLocale(), { day: "2-digit", month: "short" })} ·{" "}
          {formatTime(item.createdAt)}
        </span>
      </div>
    </div>
  );
}
