import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Database,
  Gamepad2,
  KeyRound,
  Server,
  ShieldCheck,
  X,
} from "lucide-react";
import type { DatabaseConfig } from "../lib/types";

interface IntegrationGuideProps {
  open: boolean;
  database: DatabaseConfig;
  onClose: () => void;
}

type GuideTab = "overview" | "sql" | "csharp" | "node";

const tabs: Array<{ id: GuideTab; label: string; icon: typeof Database }> = [
  { id: "overview", label: "Как это работает", icon: Gamepad2 },
  { id: "sql", label: "SQL (админ)", icon: Database },
  { id: "csharp", label: "C# / Unity", icon: Server },
  { id: "node", label: "Node.js", icon: KeyRound },
];

function dbLabel(kind: DatabaseConfig["kind"]) {
  if (kind === "postgres") return "PostgreSQL";
  if (kind === "mysql") return "MySQL / MariaDB";
  return "SQLite";
}

export function IntegrationGuide({ open, database, onClose }: IntegrationGuideProps) {
  const [tab, setTab] = useState<GuideTab>("overview");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setTab("overview");
      setCopied(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const sql = useMemo(() => {
    if (database.kind === "postgres") {
      return `-- PostgreSQL: время хранится как unix-секунды (BIGINT)
SELECT u.id, u.username, u.display_name, u.email_verified
FROM sessions s
JOIN users u ON u.id = s.user_id
WHERE s.token_hash = $1
  AND s.expires_at > $2
LIMIT 1;

-- $1 = sha256(hex) от токена, $2 = текущее время в секундах`;
    }
    if (database.kind === "mysql") {
      return `-- MySQL / MariaDB: время хранится как unix-секунды (BIGINT)
SELECT u.id, u.username, u.display_name, u.email_verified
FROM sessions s
JOIN users u ON u.id = s.user_id
WHERE s.token_hash = ?
  AND s.expires_at > ?
LIMIT 1;

-- ? = sha256(hex) от токена и текущее время в секундах`;
    }
    return `-- SQLite: время хранится как unix-секунды (INTEGER)
SELECT u.id, u.username, u.display_name, u.email_verified
FROM sessions s
JOIN users u ON u.id = s.user_id
WHERE s.token_hash = ?
  AND s.expires_at > ?
LIMIT 1;

-- ? = sha256(hex) от токена и текущее время в секундах`;
  }, [database.kind]);

  const csharp = `using System.Net.Http;
using System.Text.Json;

string api = Environment.GetEnvironmentVariable("NUTSER_API_URL") ?? "";
string key = Environment.GetEnvironmentVariable("NUTSER_API_KEY") ?? "";
string token = Environment.GetEnvironmentVariable("NUTSER_SESSION") ?? "";
if (api.Length == 0 || key.Length == 0 || token.Length == 0) return;

using var client = new HttpClient { BaseAddress = new Uri(api) };
client.DefaultRequestHeaders.Add("X-Nutser-Key", key);
client.DefaultRequestHeaders.Authorization = new("Bearer", token);

using var response = await client.GetAsync("/v1/session");
if (!response.IsSuccessStatusCode)
{
    // Сессия недействительна — не пускаем в игру.
    return;
}

using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
var user = doc.RootElement;
long userId = user.GetProperty("id").GetInt64();
string username = user.GetProperty("username").GetString() ?? "";
// Дальше загружаем персонажа/инвентарь по userId.`;

  const node = `const api = process.env.NUTSER_API_URL;
const key = process.env.NUTSER_API_KEY;
const token = process.env.NUTSER_SESSION;
if (!api || !key || !token) throw new Error("Запустите игру через лаунчер Nutser");

const response = await fetch(\`\${api}/v1/session\`, {
  headers: {
    "X-Nutser-Key": key,
    Authorization: \`Bearer \${token}\`,
  },
});

if (!response.ok) throw new Error("Сессия недействительна");
const user = await response.json();
// { id, username, displayName, emailVerified, expiresAt, game }`;

  if (!open) return null;

  const activeCode =
    tab === "sql" ? sql : tab === "csharp" ? csharp : tab === "node" ? node : "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Буфер обмена может быть недоступен в предпросмотре.
    }
  };

  return (
    <div className="guide-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="guide-modal" onClick={(event) => event.stopPropagation()}>
        <header className="guide-head">
          <div className="guide-title">
            <span className="guide-icon"><ShieldCheck size={19} /></span>
            <div>
              <span className="eyebrow">ИНТЕГРАЦИЯ АККАУНТОВ</span>
              <h2>Как подключить игру к аккаунтам Nutser</h2>
            </div>
          </div>
          <button className="guide-close" onClick={onClose} aria-label="Закрыть">
            <X size={17} />
          </button>
        </header>

        <div className="guide-tabs" role="tablist">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              className={`guide-tab${tab === id ? " active" : ""}`}
              onClick={() => setTab(id)}
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </div>

        <div className="guide-body">
          {tab === "overview" && (
            <div className="guide-overview">
              <p>
                Лаунчер проверяет аккаунт и запускает игру с одноразовым токеном.
                Игра обращается к локальному API лаунчера по адресу{" "}
                <code>NUTSER_API_URL</code> — строка подключения к базе игре не
                передаётся. В онлайн-режиме аккаунты и сессии хранит сервер
                Nutser Auth. 2FA и подтверждение e-mail необязательны; статус
                адреса возвращается в поле <code>emailVerified</code>.
              </p>

              <div className="guide-dbline">
                <Database size={14} />
                <span>Сервер аккаунтов</span>
                <strong>{dbLabel(database.kind)}</strong>
              </div>

              <div className="guide-steps">
                <div>
                  <span>01</span>
                  <p>Игра читает <code>NUTSER_API_URL</code>, ключ и токен сессии.</p>
                </div>
                <div>
                  <span>02</span>
                  <p>Запрашивает <code>GET /v1/session</code> с заголовками ключа и токена.</p>
                </div>
                <div>
                  <span>03</span>
                  <p>Получает id, ник, имя и статус e-mail игрока из JSON.</p>
                </div>
              </div>

              <div className="guide-env">
                <span className="guide-env-title">Переменные окружения</span>
                <code>NUTSER_API_URL — адрес локального API лаунчера</code>
                <code>NUTSER_API_KEY — одноразовый ключ доступа к API</code>
                <code>NUTSER_SESSION — токен текущей сессии</code>
                <code>NUTSER_USER / NUTSER_USER_ID — ник и id игрока</code>
                <code>NUTSER_GAME_SERVER — адрес сервера игры</code>
                <code>NUTSER_GAME_SERVER_NAME — имя сервера (RU1)</code>
                <code>NUTSER_AUTH_URL — публичный Auth API (онлайн)</code>
              </div>

              <div className="guide-warning">
                <ShieldCheck size={15} />
                <span>
                  Проверяйте <code>/v1/session</code> при старте игры и
                  завершайте работу при ошибке. Не передавайте игре пароль от
                  базы и не вшивайте строку подключения в клиент. Для
                  административных задач используйте отдельного пользователя
                  СУБД с минимальными правами.
                </span>
              </div>
            </div>
          )}

          {tab === "sql" && (
            <div className="guide-code-wrap">
              <div className="guide-code-head">
                <span>Прямой SQL · только для администратора</span>
                <button onClick={() => void copy()} aria-label="Скопировать SQL">
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? "Скопировано" : "Копировать"}
                </button>
              </div>
              <pre className="guide-code"><code>{sql}</code></pre>
              <div className="guide-note">
                <span>Таблицы создаёт лаунчер Nutser при первом запуске. Прямой SQL нужен только администратору — игра работает через локальный API.</span>
                <span><code>users</code> · <code>sessions</code> · <code>activity</code> · <code>game_profiles</code> · <code>email_verifications</code></span>
              </div>
            </div>
          )}

          {(tab === "csharp" || tab === "node") && (
            <div className="guide-code-wrap">
              <div className="guide-code-head">
                <span>{tab === "csharp" ? "Unity / .NET" : "Node.js"}</span>
                <button onClick={() => void copy()} aria-label="Скопировать код">
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? "Скопировано" : "Копировать"}
                </button>
              </div>
              <pre className="guide-code"><code>{activeCode}</code></pre>
              <div className="guide-note">
                <span>
                  {tab === "csharp"
                    ? "API доступен только с этого компьютера. Ответ содержит id, username, displayName и emailVerified."
                    : "API работает на 127.0.0.1 и требует заголовки X-Nutser-Key и Authorization."}
                </span>
              </div>
            </div>
          )}
        </div>

        <footer className="guide-foot">
          <span>Подробная инструкция также лежит в README.md проекта.</span>
          <button className="btn btn-secondary btn-compact" onClick={onClose}>
            Понятно
          </button>
        </footer>
      </div>
    </div>
  );
}
