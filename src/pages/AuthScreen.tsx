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
import type { RuntimeInfo, Session } from "../lib/types";
import { OtpInput } from "../components/OtpInput";
import { TitleBar } from "../components/TitleBar";
import { useI18n } from "../lib/i18n";

type AuthView = "login" | "register" | "totp";

interface AuthScreenProps {
  runtime: RuntimeInfo;
  onAuthenticated: (session: Session) => void;
}

function TotpClock() {
  const { t } = useI18n();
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
      title={t("The code refreshes every 30 seconds")}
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
    return "Username must be 3 to 24 characters.";
  }
  if (!/^[A-Za-zА-Яа-яЁё0-9_-]+$/.test(username.trim())) {
    return "Username may contain letters, digits, _ and -.";
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
    return "Enter a valid email address.";
  }
  if (password.length < 8) {
    return "Password must be at least 8 characters.";
  }
  if (!/[A-Za-zА-Яа-яЁё]/.test(password) || !/\d/.test(password)) {
    return "Password must contain at least one letter and one digit.";
  }
  if (password !== confirm) {
    return "Passwords do not match.";
  }
  return null;
}

export function AuthScreen({ runtime, onAuthenticated }: AuthScreenProps) {
  const { t } = useI18n();
  const launcherName =
    runtime.profile?.launcherName?.trim() ||
    runtime.profile?.gameName ||
    "Launcher";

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
      setError(t("Enter your username and password."));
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
      setError(caught instanceof Error ? caught.message : t("Could not sign in."));
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const validation = validateRegister(username, email, password, confirm);
    if (validation) {
      setError(t(validation));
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
      setError(caught instanceof Error ? caught.message : t("Could not create the account."));
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (nextCode = code) => {
    if (busy) return;
    if (nextCode.replace(/\D/g, "").length !== 6) {
      setError(t("Enter the 6-digit code from the app."));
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
      setError(caught instanceof Error ? caught.message : t("Could not verify the code."));
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  const isVerify = view === "totp";

  return (
    <div className="auth-screen">
      <TitleBar mode="player" gameName={launcherName} logo={runtime.profile?.logoDataUrl} />

      <div className="auth-layout">
        <section className="auth-story">
          <div className="auth-story-main">
            <span className="eyebrow line-eyebrow">{t("ACCOUNT / SECURE SIGN-IN")}</span>
            <h1>
              {t("Your world.")}
              <br />
              <em>{t("One sign in.")}</em>
            </h1>
            <p>
              {t("One account for the launcher. Sign in with your password; two-factor authentication and email confirmation can be enabled in your profile.")}
            </p>
          </div>
        </section>

        <section className="auth-panel-wrap">
          <div className="auth-card">
            <div className="auth-card-head">
              <span className="auth-card-index">
                <ShieldCheck size={15} />
                {isVerify ? t("STEP 02 / 02") : t("SECURE SIGN-IN")}
              </span>
            </div>

            {view === "login" && (
              <>
                <div className="auth-heading">
                  <h2>{t("Welcome back")}</h2>
                  <p>{t("Sign in to continue to the launcher.")}</p>
                </div>
                <div className="auth-tabs">
                  <button className="active" onClick={() => switchView("login")}>
                    {t("Sign in")}
                  </button>
                  <button onClick={() => switchView("register")}>{t("Create account")}</button>
                </div>
                <form className="auth-form" onSubmit={handleLogin}>
                  <label className="field">
                    <span className="field-label">{t("Username or email")}</span>
                    <div className="field-control">
                      <User size={16} />
                      <input
                        value={identifier}
                        onChange={(event) => setIdentifier(event.target.value)}
                        placeholder={t("nutser or you@example.com")}
                        autoComplete="username"
                        spellCheck={false}
                      />
                    </div>
                  </label>
                  <label className="field">
                    <span className="field-label">{t("Password")}</span>
                    <div className="field-control">
                      <LockKeyhole size={16} />
                      <input
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        type={showPassword ? "text" : "password"}
                        placeholder={t("Your password")}
                        autoComplete="current-password"
                      />
                      <button
                        type="button"
                        className="field-action"
                        onClick={() => setShowPassword((current) => !current)}
                        aria-label={showPassword ? t("Hide password") : t("Show password")}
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
                      {t("Remember for 30 days")}
                    </label>
                  </div>

                  {error && <ErrorBanner message={error} />}

                  <button className="btn btn-primary btn-wide" disabled={busy}>
                    {busy ? (
                      <Loader2 size={17} className="spin" />
                    ) : (
                      <ShieldCheck size={17} />
                    )}
                    {busy ? t("Signing in...") : t("Sign in to launcher")}
                    {!busy && <ArrowRight size={17} className="btn-arrow" />}
                  </button>
                </form>

                <p className="auth-footnote">
                  {t("No account?")}{" "}
                  <button onClick={() => switchView("register")}>{t("Create one in a minute")}</button>
                </p>
              </>
            )}

            {view === "register" && (
              <>
                <div className="auth-heading">
                  <h2>{t("Create account")}</h2>
                  <p>{t("One profile for the launcher and all its games.")}</p>
                </div>
                <div className="auth-tabs">
                  <button onClick={() => switchView("login")}>{t("Sign in")}</button>
                  <button className="active" onClick={() => switchView("register")}>
                    {t("Create account")}
                  </button>
                </div>
                <form className="auth-form compact" onSubmit={handleRegister}>
                  <div className="field-grid">
                    <label className="field">
                      <span className="field-label">{t("Username")}</span>
                      <div className="field-control">
                        <User size={16} />
                        <input
                          value={username}
                          onChange={(event) => setUsername(event.target.value)}
                          placeholder={t("nutser")}
                          autoComplete="username"
                          spellCheck={false}
                        />
                      </div>
                    </label>
                    <label className="field">
                      <span className="field-label">{t("Email")}</span>
                      <div className="field-control">
                        <Mail size={16} />
                        <input
                          value={email}
                          onChange={(event) => setEmail(event.target.value)}
                          placeholder={t("you@example.com")}
                          autoComplete="email"
                          spellCheck={false}
                        />
                      </div>
                    </label>
                  </div>
                  <label className="field">
                    <span className="field-label">{t("Password")}</span>
                    <div className="field-control">
                      <KeyRound size={16} />
                      <input
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        type={showPassword ? "text" : "password"}
                        placeholder={t("At least 8 characters")}
                        autoComplete="new-password"
                      />
                      <button
                        type="button"
                        className="field-action"
                        onClick={() => setShowPassword((current) => !current)}
                        aria-label={showPassword ? t("Hide password") : t("Show password")}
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
                          ? t("letter + digit")
                          : score <= 1
                            ? t("weak")
                            : score === 2
                              ? t("good")
                              : score === 3
                                ? t("strong")
                                : t("excellent")}
                      </em>
                    </span>
                  </label>
                  <label className="field">
                    <span className="field-label">{t("Repeat password")}</span>
                    <div className="field-control">
                      <LockKeyhole size={16} />
                      <input
                        value={confirm}
                        onChange={(event) => setConfirm(event.target.value)}
                        type={showPassword ? "text" : "password"}
                        placeholder={t("Again")}
                        autoComplete="new-password"
                      />
                    </div>
                  </label>

                  {error && <ErrorBanner message={error} />}

                  <button className="btn btn-primary btn-wide" disabled={busy}>
                    {busy ? <Loader2 size={17} className="spin" /> : <ShieldCheck size={17} />}
                    {busy ? t("Creating...") : t("Create account")}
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
                <span className="eyebrow line-eyebrow">{t("GOOGLE AUTHENTICATOR")}</span>
                <h2>{t("Confirm sign-in")}</h2>
                <p>
                  {t("Enter the 6-digit code for {account}. It refreshes every 30 seconds.", {
                    account,
                  })}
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
                  {t("Remember this device")}
                </label>
                {error && <ErrorBanner message={error} />}
                <button
                  className="btn btn-primary btn-wide"
                  disabled={busy || code.length !== 6}
                  onClick={() => void verifyCode()}
                >
                  {busy ? <Loader2 size={17} className="spin" /> : <ShieldCheck size={17} />}
                  {busy ? t("Checking...") : t("Confirm and sign in")}
                </button>
                <button className="text-back" onClick={() => switchView("login")}>
                  <ArrowLeft size={14} />
                  {t("Back to password")}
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
