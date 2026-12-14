import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Smartphone,
  User,
} from "lucide-react";
import { api } from "../lib/api";
import type {
  RuntimeInfo,
  Session,
} from "../lib/types";
import { OtpInput } from "../components/OtpInput";
import { TitleBar } from "../components/TitleBar";

type AuthView = "login" | "register" | "totp";

interface AuthScreenProps {
  runtime: RuntimeInfo;
  onAuthenticated: (session: Session) => void;
}

function TotpClock() {
  const [remaining, setRemaining] = useState(
    30 - (Math.floor(Date.now() / 1000) % 30),
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setRemaining(30 - (Math.floor(Date.now() / 1000) % 30));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div
      className="totp-clock"
      style={{ "--progress": `${(remaining / 30) * 360}deg` } as React.CSSProperties}
      title="Код обновляется каждые 30 секунд"
    >
      <span>{remaining}</span>
    </div>
  );
}

function passwordScore(password: string) {
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[A-Za-zА-Яа-я]/.test(password) && /\d/.test(password)) score += 1;
  if (password.length >= 12) score += 1;
  if (/[^A-Za-zА-Яа-я0-9]/.test(password)) score += 1;
  return score;
}

function validateRegister(
  username: string,
  email: string,
  password: string,
  confirm: string,
): string | null {
  if (username.trim().length < 3 || username.trim().length > 24) {
    return "Никнейм должен содержать от 3 до 24 символов.";
  }
  if (!/^[A-Za-zА-Яа-яЁё0-9_-]+$/.test(username.trim())) {
    return "В никнейме можно использовать буквы, цифры, «_» и «-».";
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
    return "Введите корректный e-mail.";
  }
  if (password.length < 8) {
    return "Пароль должен содержать минимум 8 символов.";
  }
  if (!/[A-Za-zА-Яа-яЁё]/.test(password) || !/\d/.test(password)) {
    return "Пароль должен содержать хотя бы одну букву и одну цифру.";
  }
  if (password !== confirm) {
    return "Пароли не совпадают.";
  }
  return null;
}

export function AuthScreen({
  runtime,
  onAuthenticated,
}: AuthScreenProps) {
  const launcherName =
    runtime.profile?.launcherName?.trim() ||
    runtime.profile?.gameName ||
    "Лаунчер";
  const gameName = runtime.profile?.gameName || launcherName;

  const [view, setView] = useState<AuthView>("login");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [confirm, setConfirm] = useState("");
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const score = useMemo(() => passwordScore(password), [password]);
  const account = identifier || email || "player";

  const switchView = (next: AuthView) => {
    setError(null);
    setCode("");
    setBusy(false);
    setView(next);
  };

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!identifier.trim() || !password) {
      setError("Введите логин и пароль.");
      return;
    }
    setBusy(true);
    try {
      const response = await api.login({ identifier, password, remember });
      if (response.status === "authenticated") {
        onAuthenticated(response.session);
      } else {
        setChallenge(response.challenge);
        setCode("");
        setView("totp");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось войти.");
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const validation = validateRegister(username, email, password, confirm);
    if (validation) {
      setError(validation);
      return;
    }
    setBusy(true);
    try {
      const session = await api.register({
        username: username.trim(),
        email: email.trim(),
        password,
        remember,
      });
      onAuthenticated(session);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось создать аккаунт.");
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (nextCode = code) => {
    if (busy) return;
    if (nextCode.replace(/\D/g, "").length !== 6) {
      setError("Введите 6-значный код из приложения.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const session = await api.verifyTotp({
        challenge,
        code: nextCode,
        remember,
      });
      onAuthenticated(session);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось проверить код.");
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  const isVerify = view === "totp";

  return (
    <div className="auth-screen">
      <TitleBar
        mode="player"
        gameName={launcherName}
        logo={runtime.profile?.logoDataUrl}
      />

      <div className="auth-layout">
        <section className="auth-story">
          <div className="auth-story-main">
            <span className="eyebrow line-eyebrow">АККАУНТ / БЕЗОПАСНЫЙ ВХОД</span>
            <h1>
              Твой мир.
              <br />
              <em>Один вход.</em>
            </h1>
            <p>
              Единый аккаунт для игры. Вход по паролю, а двухфакторную
              защиту и подтверждение e-mail можно включить в профиле.
            </p>

            <div className="story-game">
              <div className="story-game-art">
                <span />
                <span />
              </div>
              <div className="story-game-copy">
                <small>ТЕКУЩИЙ ЛАУНЧЕР</small>
                <strong>{launcherName}</strong>
              </div>
              <span className="story-game-status">
                <span className="status-dot" />
                готов
              </span>
            </div>
          </div>
        </section>

        <section className="auth-panel-wrap">
          <div className="auth-card">
            <div className="auth-card-head">
              <span className="auth-card-index">
                <ShieldCheck size={15} />
                {isVerify ? "ШАГ 02 / 02" : "БЕЗОПАСНЫЙ ВХОД"}
              </span>
            </div>

            {view === "login" && (
              <>
                <div className="auth-heading">
                  <h2>С возвращением</h2>
                  <p>Войдите, чтобы запустить {gameName}.</p>
                </div>
                <div className="auth-tabs">
                  <button className="active" onClick={() => switchView("login")}>
                    Вход
                  </button>
                  <button onClick={() => switchView("register")}>Создать аккаунт</button>
                </div>
                <form className="auth-form" onSubmit={handleLogin}>
                  <label className="field">
                    <span className="field-label">Логин или e-mail</span>
                    <div className="field-control">
                      <User size={16} />
                      <input
                        value={identifier}
                        onChange={(event) => setIdentifier(event.target.value)}
                        placeholder="nutser или you@example.com"
                        autoComplete="username"
                        spellCheck={false}
                      />
                    </div>
                  </label>
                  <label className="field">
                    <span className="field-label">Пароль</span>
                    <div className="field-control">
                      <LockKeyhole size={16} />
                      <input
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        type={showPassword ? "text" : "password"}
                        placeholder="Ваш пароль"
                        autoComplete="current-password"
                      />
                      <button
                        type="button"
                        className="field-action"
                        onClick={() => setShowPassword((current) => !current)}
                        aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </label>

                  <div className="form-row">
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={remember}
                        onChange={(event) => setRemember(event.target.checked)}
                      />
                      <span />
                      Запомнить на 30 дней
                    </label>
                  </div>

                  {error && <ErrorBanner message={error} />}

                  <button className="btn btn-primary btn-wide" disabled={busy}>
                    {busy ? (
                      <Loader2 size={17} className="spin" />
                    ) : (
                      <ShieldCheck size={17} />
                    )}
                    {busy ? "Проверяем..." : "Войти в лаунчер"}
                    {!busy && <ArrowRight size={17} className="btn-arrow" />}
                  </button>
                </form>

                <p className="auth-footnote">
                  Нет аккаунта?{" "}
                  <button onClick={() => switchView("register")}>Создайте за минуту</button>
                </p>
              </>
            )}

            {view === "register" && (
              <>
                <div className="auth-heading">
                  <h2>Создать аккаунт</h2>
                  <p>Один профиль для игры и всех её запусков.</p>
                </div>
                <div className="auth-tabs">
                  <button onClick={() => switchView("login")}>Вход</button>
                  <button className="active" onClick={() => switchView("register")}>
                    Создать аккаунт
                  </button>
                </div>
                <form className="auth-form compact" onSubmit={handleRegister}>
                  <div className="field-grid">
                    <label className="field">
                      <span className="field-label">Никнейм</span>
                      <div className="field-control">
                        <User size={16} />
                        <input
                          value={username}
                          onChange={(event) => setUsername(event.target.value)}
                          placeholder="nutser"
                          autoComplete="username"
                          spellCheck={false}
                        />
                      </div>
                    </label>
                    <label className="field">
                      <span className="field-label">E-mail</span>
                      <div className="field-control">
                        <Mail size={16} />
                        <input
                          value={email}
                          onChange={(event) => setEmail(event.target.value)}
                          placeholder="you@example.com"
                          autoComplete="email"
                          spellCheck={false}
                        />
                      </div>
                    </label>
                  </div>
                  <label className="field">
                    <span className="field-label">Пароль</span>
                    <div className="field-control">
                      <KeyRound size={16} />
                      <input
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        type={showPassword ? "text" : "password"}
                        placeholder="Минимум 8 символов"
                        autoComplete="new-password"
                      />
                      <button
                        type="button"
                        className="field-action"
                        onClick={() => setShowPassword((current) => !current)}
                        aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                    <span className="strength">
                      {[0, 1, 2, 3].map((index) => (
                        <i key={index} className={index < score ? `filled s${score}` : ""} />
                      ))}
                      <em>
                        {password.length === 0
                          ? "буква + цифра"
                          : score <= 1
                            ? "слабый"
                            : score === 2
                              ? "хороший"
                              : score === 3
                                ? "надёжный"
                                : "отличный"}
                      </em>
                    </span>
                  </label>
                  <label className="field">
                    <span className="field-label">Повторите пароль</span>
                    <div className="field-control">
                      <LockKeyhole size={16} />
                      <input
                        value={confirm}
                        onChange={(event) => setConfirm(event.target.value)}
                        type={showPassword ? "text" : "password"}
                        placeholder="Ещё раз"
                        autoComplete="new-password"
                      />
                    </div>
                  </label>

                  {error && <ErrorBanner message={error} />}

                  <button className="btn btn-primary btn-wide" disabled={busy}>
                    {busy ? <Loader2 size={17} className="spin" /> : <ShieldCheck size={17} />}
                    {busy ? "Создаём..." : "Создать аккаунт"}
                    {!busy && <ArrowRight size={17} className="btn-arrow" />}
                  </button>
                </form>
              </>
            )}

            {view === "totp" && (
              <div className="auth-verify">
                <div className="verify-icon">
                  <Smartphone size={24} />
                  <span className="verify-pulse" />
                </div>
                <span className="eyebrow line-eyebrow">GOOGLE AUTHENTICATOR</span>
                <h2>Подтвердите вход</h2>
                <p>
                  Введите 6-значный код для <strong>{account}</strong>.
                  Он обновляется каждые 30 секунд.
                </p>
                <div className="verify-code-row">
                  <OtpInput
                    value={code}
                    onChange={setCode}
                    onComplete={(value) => void verifyCode(value)}
                    disabled={busy}
                  />
                  <TotpClock />
                </div>
                <label className="check centered">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(event) => setRemember(event.target.checked)}
                  />
                  <span />
                  Запомнить это устройство
                </label>
                {error && <ErrorBanner message={error} />}
                <button
                  className="btn btn-primary btn-wide"
                  disabled={busy || code.length !== 6}
                  onClick={() => void verifyCode()}
                >
                  {busy ? <Loader2 size={17} className="spin" /> : <ShieldCheck size={17} />}
                  {busy ? "Проверяем..." : "Подтвердить и войти"}
                </button>
                <button className="text-back" onClick={() => switchView("login")}>
                  <ArrowLeft size={14} />
                  Вернуться к паролю
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="error-banner" role="alert">
      <AlertCircle size={16} />
      <span>{message}</span>
    </div>
  );
}
