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
  { id: "overview", label: "How it works", icon: Gamepad2 },
  { id: "sql", label: "SQL (admin)", icon: Database },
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
      return `-- PostgreSQL: time is stored as Unix seconds (BIGINT)
SELECT u.id, u.username, u.display_name, u.email_verified
FROM sessions s
JOIN users u ON u.id = s.user_id
WHERE s.token_hash = $1
  AND s.expires_at > $2
LIMIT 1;

-- $1 = sha256(hex) of the token, $2 = current time in seconds`;
    }
    if (database.kind === "mysql") {
      return `-- MySQL / MariaDB: time is stored as Unix seconds (BIGINT)
SELECT u.id, u.username, u.display_name, u.email_verified
FROM sessions s
JOIN users u ON u.id = s.user_id
WHERE s.token_hash = ?
  AND s.expires_at > ?
LIMIT 1;

-- ? = sha256(hex) of the token and current time in seconds`;
    }
    return `-- SQLite: time is stored as Unix seconds (INTEGER)
SELECT u.id, u.username, u.display_name, u.email_verified
FROM sessions s
JOIN users u ON u.id = s.user_id
WHERE s.token_hash = ?
  AND s.expires_at > ?
LIMIT 1;

-- ? = sha256(hex) of the token and current time in seconds`;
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
    // The session is invalid — do not start the game.
    return;
}

using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
var user = doc.RootElement;
long userId = user.GetProperty("id").GetInt64();
string username = user.GetProperty("username").GetString() ?? "";
// Next, load the character/inventory by userId.`;

  const node = `const api = process.env.NUTSER_API_URL;
const key = process.env.NUTSER_API_KEY;
const token = process.env.NUTSER_SESSION;
if (!api || !key || !token) throw new Error("Start the game through the Nutser launcher");

const response = await fetch(\`\${api}/v1/session\`, {
  headers: {
    "X-Nutser-Key": key,
    Authorization: \`Bearer \${token}\`,
  },
});

if (!response.ok) throw new Error("Session is invalid");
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
      // The clipboard may be unavailable in preview mode.
    }
  };

  return (
    <div className="guide-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="guide-modal" onClick={(event) => event.stopPropagation()}>
        <header className="guide-head">
          <div className="guide-title">
            <span className="guide-icon"><ShieldCheck size={19} /></span>
            <div>
              <span className="eyebrow">ACCOUNT INTEGRATION</span>
              <h2>How to connect your game to Nutser accounts</h2>
            </div>
          </div>
          <button className="guide-close" onClick={onClose} aria-label="Close">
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
                The launcher verifies the account and starts the game with a one-time
                token. The game calls the launcher's local API at{" "}
                <code>NUTSER_API_URL</code> — the database connection string is never
                passed to the game. In online mode, accounts and sessions are stored by
                the Nutser Auth server. 2FA and e-mail confirmation are optional; the
                address status is returned in the <code>emailVerified</code> field.
              </p>

              <div className="guide-dbline">
                <Database size={14} />
                <span>Account storage</span>
                <strong>{dbLabel(database.kind)}</strong>
              </div>

              <div className="guide-steps">
                <div>
                  <span>01</span>
                  <p>The game reads <code>NUTSER_API_URL</code>, the key, and the session token.</p>
                </div>
                <div>
                  <span>02</span>
                  <p>It requests <code>GET /v1/session</code> with the key and token headers.</p>
                </div>
                <div>
                  <span>03</span>
                  <p>It receives the player's id, username, display name, and e-mail status from JSON.</p>
                </div>
              </div>

              <div className="guide-env">
                <span className="guide-env-title">Environment variables</span>
                <code>NUTSER_API_URL — local launcher API address</code>
                <code>NUTSER_API_KEY — one-time API access key</code>
                <code>NUTSER_SESSION — current session token</code>
                <code>NUTSER_USER / NUTSER_USER_ID — player username and id</code>
                <code>NUTSER_GAME_SERVER — game server address</code>
                <code>NUTSER_GAME_SERVER_NAME — server name (RU1)</code>
                <code>NUTSER_AUTH_URL — public Auth API (online)</code>
              </div>

              <div className="guide-warning">
                <ShieldCheck size={15} />
                <span>
                  Verify <code>/v1/session</code> at game start and exit on failure.
                  Never pass the database password to the game and never embed the
                  connection string in the client. Use a dedicated database user with
                  minimal privileges for administrative tasks.
                </span>
              </div>
            </div>
          )}

          {tab === "sql" && (
            <div className="guide-code-wrap">
              <div className="guide-code-head">
                <span>Direct SQL · administrator only</span>
                <button onClick={() => void copy()} aria-label="Copy SQL">
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="guide-code"><code>{sql}</code></pre>
              <div className="guide-note">
                <span>Tables are created by the Nutser launcher on first run. Direct SQL is only for administrators — the game works through the local API.</span>
                <span><code>users</code> · <code>sessions</code> · <code>activity</code> · <code>game_profiles</code> · <code>email_verifications</code></span>
              </div>
            </div>
          )}

          {(tab === "csharp" || tab === "node") && (
            <div className="guide-code-wrap">
              <div className="guide-code-head">
                <span>{tab === "csharp" ? "Unity / .NET" : "Node.js"}</span>
                <button onClick={() => void copy()} aria-label="Copy code">
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="guide-code"><code>{activeCode}</code></pre>
              <div className="guide-note">
                <span>
                  {tab === "csharp"
                    ? "The API is available only from this computer. The response contains id, username, displayName, and emailVerified."
                    : "The API runs on 127.0.0.1 and requires the X-Nutser-Key and Authorization headers."}
                </span>
              </div>
            </div>
          )}
        </div>

        <footer className="guide-foot">
          <span>Detailed instructions are also available in the project README.md.</span>
          <button className="btn btn-secondary btn-compact" onClick={onClose}>
            Got it
          </button>
        </footer>
      </div>
    </div>
  );
}
