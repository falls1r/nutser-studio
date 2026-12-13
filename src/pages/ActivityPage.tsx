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

type Filter = "all" | "game" | "security" | "account";

const filters: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "Все" },
  { id: "game", label: "Игра" },
  { id: "security", label: "Безопасность" },
  { id: "account", label: "Аккаунт" },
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
          <span className="eyebrow line-eyebrow">ЖУРНАЛ / LIVE</span>
          <h1>Активность</h1>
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
                  {item.label}
                </button>
              ))}
            </div>
            <label className="search-control">
              <Search size={14} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Поиск события"
              />
            </label>
          </div>

          <div className="activity-list">
            {items.length === 0 && (
              <div className="empty-state">
                <ActivityIcon size={22} />
                <strong>Событий не найдено</strong>
                <p>Попробуйте изменить фильтр или поисковый запрос.</p>
              </div>
            )}
            {items.map((item) => (
              <ActivityRow item={item} key={item.id} />
            ))}
          </div>
        </section>

        <aside className="activity-summary">
          <div className="glass-card summary-card">
            <span className="card-kicker">СВОДКА</span>
            <div className="summary-row">
              <span><Play size={14} /> Запусков</span>
              <strong>{dashboard.launchCount}</strong>
            </div>
            <div className="summary-row">
              <span><Database size={14} /> Записей</span>
              <strong>{dashboard.activity.length}</strong>
            </div>
          </div>

          <div className="activity-tip">
            <Gamepad2 size={16} />
            <span>Журнал помогает отслеживать запуски и входы в аккаунт.</span>
          </div>
        </aside>
      </div>
    </div>
  );
}

function ActivityRow({ item }: { item: Activity }) {
  const group = itemGroup(item.kind);
  const date = new Date(item.createdAt * 1000);
  return (
    <div className="activity-row">
      <span className={`activity-icon ${group}`}>{kindIcon(item.kind)}</span>
      <div className="activity-copy">
        <strong>{item.title}</strong>
        <span>{item.detail}</span>
      </div>
      <div className="activity-time">
        <strong>{formatRelative(item.createdAt)}</strong>
        <span>
          {date.toLocaleDateString("ru-RU", { day: "2-digit", month: "short" })} ·{" "}
          {formatTime(item.createdAt)}
        </span>
      </div>
    </div>
  );
}
