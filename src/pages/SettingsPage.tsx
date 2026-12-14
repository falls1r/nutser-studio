import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LockKeyhole,
  LogOut,
  Mail,
  Save,
  Send,
  ShieldCheck,
  ShieldOff,
  User,
} from "lucide-react";
import { api } from "../lib/api";
import type {
  Dashboard,
  Session,
  TotpSetup,
  User as UserType,
} from "../lib/types";
import {
  formatDate,
  initials,
} from "../lib/format";
import { OtpInput } from "../components/OtpInput";
import { useToast } from "../components/Toast";

interface SettingsPageProps {
  dashboard: Dashboard;
  session: Session;
  onUserUpdated: (user: UserType) => void;
  onLogout: () => Promise<void>;
  twoFactorEnabled?: boolean;
  emailConfirmationEnabled?: boolean;
}

export function SettingsPage({
  dashboard,
  session,
  onUserUpdated,
  onLogout,
  twoFactorEnabled = true,
  emailConfirmationEnabled = true,
}: SettingsPageProps) {
  const toast = useToast();
  const { user } = dashboard;

  const [displayName, setDisplayName] = useState(user.displayName);
  const [email, setEmail] = useState(user.email);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);

  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [totpOpen, setTotpOpen] = useState(false);
  const [totpChallenge, setTotpChallenge] = useState("");
  const [totpSetup, setTotpSetup] = useState<TotpSetup | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [totpBusy, setTotpBusy] = useState(false);
  const [totpError, setTotpError] = useState<string | null>(null);

  const [disableOpen, setDisableOpen] = useState(false);
  const [disablePassword, setDisablePassword] = useState("");
  const [disableBusy, setDisableBusy] = useState(false);
  const [disableError, setDisableError] = useState<string | null>(null);

  const [emailCode, setEmailCode] = useState("");
  const [emailRequested, setEmailRequested] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailInfo, setEmailInfo] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(user.displayName);
    setEmail(user.email);
  }, [user.displayName, user.email]);

  const saveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    setProfileError(null);
    setProfileSaved(false);
    setSavingProfile(true);
    try {
      const updated = await api.updateProfile(session.token, {
        displayName: displayName.trim(),
        email: email.trim(),
      });
      onUserUpdated(updated);
      setProfileSaved(true);
      toast.push("success", "Профиль сохранён", "Изменения применены.");
      window.setTimeout(() => setProfileSaved(false), 2200);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Не удалось сохранить профиль.";
      setProfileError(message);
    } finally {
      setSavingProfile(false);
    }
  };

  const savePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setPasswordError(null);
    if (newPassword !== confirmPassword) {
      setPasswordError("Новые пароли не совпадают.");
      return;
    }
    setSavingPassword(true);
    try {
      await api.changePassword(session.token, {
        currentPassword,
        newPassword,
      });
      toast.push("success", "Пароль изменён", "Остальные сессии закрыты.");
      setPasswordOpen(false);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (caught) {
      setPasswordError(caught instanceof Error ? caught.message : "Не удалось изменить пароль.");
    } finally {
      setSavingPassword(false);
    }
  };

  const beginTotp = async () => {
    if (totpBusy) return;
    setTotpError(null);
    setTotpBusy(true);
    try {
      const response = await api.startTotpSetup(session.token);
      setTotpChallenge(response.challenge);
      setTotpSetup(response.setup);
      setTotpCode("");
      setTotpOpen(true);
      setDisableOpen(false);
    } catch (caught) {
      setTotpError(
        caught instanceof Error ? caught.message : "Не удалось начать настройку 2FA.",
      );
    } finally {
      setTotpBusy(false);
    }
  };

  const confirmTotp = async () => {
    if (!totpSetup || totpBusy || totpCode.length !== 6) return;
    setTotpError(null);
    setTotpBusy(true);
    try {
      const updated = await api.confirmTotpSetup(session.token, {
        challenge: totpChallenge,
        code: totpCode,
      });
      onUserUpdated(updated);
      setTotpOpen(false);
      setTotpSetup(null);
      setTotpCode("");
      toast.push("success", "2FA подключена", "Теперь вход подтверждается кодом.");
    } catch (caught) {
      setTotpError(
        caught instanceof Error ? caught.message : "Не удалось проверить код.",
      );
      setTotpCode("");
    } finally {
      setTotpBusy(false);
    }
  };

  const copyTotpSecret = async () => {
    if (!totpSetup) return;
    try {
      await navigator.clipboard.writeText(totpSetup.secret);
      toast.push("success", "Ключ скопирован", "Вставьте его в приложение-аутентификатор.");
    } catch {
      setTotpError("Не удалось скопировать ключ. Выделите его вручную.");
    }
  };

  const toggleDisable = () => {
    setDisableOpen((current) => !current);
    setDisablePassword("");
    setDisableError(null);
    setTotpOpen(false);
  };

  const disableTotp = async (event: React.FormEvent) => {
    event.preventDefault();
    setDisableError(null);
    setDisableBusy(true);
    try {
      const updated = await api.disableTotp(session.token, {
        password: disablePassword,
      });
      onUserUpdated(updated);
      setDisableOpen(false);
      setDisablePassword("");
      toast.push("info", "2FA отключена", "Вход теперь защищён только паролем.");
    } catch (caught) {
      setDisableError(
        caught instanceof Error ? caught.message : "Не удалось отключить 2FA.",
      );
    } finally {
      setDisableBusy(false);
    }
  };

  const requestEmail = async () => {
    if (emailBusy) return;
    setEmailError(null);
    setEmailInfo(null);
    setEmailBusy(true);
    try {
      const started = await api.startEmailVerification(session.token);
      setEmailRequested(true);
      setEmailCode("");
      setEmailInfo(`Код отправлен на ${started.email}. Действует 10 минут.`);
      toast.push("success", "Письмо отправлено", "Проверьте входящие и папку «Спам».");
    } catch (caught) {
      setEmailError(
        caught instanceof Error ? caught.message : "Не удалось отправить письмо.",
      );
    } finally {
      setEmailBusy(false);
    }
  };

  const submitEmailCode = async () => {
    if (emailCode.length !== 6 || emailBusy) return;
    setEmailError(null);
    setEmailBusy(true);
    try {
      const updated = await api.confirmEmail(session.token, { code: emailCode });
      onUserUpdated(updated);
      setEmailRequested(false);
      setEmailCode("");
      setEmailInfo(null);
      toast.push("success", "E-mail подтверждён", "Адрес привязан к аккаунту.");
    } catch (caught) {
      setEmailError(caught instanceof Error ? caught.message : "Неверный код.");
      setEmailCode("");
    } finally {
      setEmailBusy(false);
    }
  };

  const confirmEmail = (event: React.FormEvent) => {
    event.preventDefault();
    void submitEmailCode();
  };

  return (
    <div className="settings-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow line-eyebrow">ACCOUNT / SETTINGS</span>
          <h1>Настройки</h1>
        </div>
      </header>

      <div className="settings-layout single">
        <div className="settings-column">
          <section className="glass-card settings-card profile-card">
            <div className="settings-card-head">
              <div>
                <span className="card-kicker">ПРОФИЛЬ</span>
                <h2>Личные данные</h2>
              </div>
              <span className="avatar avatar-lg">{initials(user.displayName)}</span>
            </div>

            <div className="profile-meta">
              <span>@{user.username}</span>
              <span>Аккаунт #{String(user.id).padStart(4, "0")}</span>
              <span>с {formatDate(user.createdAt)}</span>
            </div>

            <form className="settings-form" onSubmit={saveProfile}>
              <label className="field">
                <span className="field-label">Отображаемое имя</span>
                <div className="field-control plain">
                  <User size={16} />
                  <input
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    maxLength={40}
                  />
                </div>
              </label>
              <label className="field">
                <span className="field-label">E-mail</span>
                <div className="field-control plain">
                  <Mail size={16} />
                  <input
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    spellCheck={false}
                    disabled={!emailConfirmationEnabled}
                  />
                </div>
                <span className="settings-note">
                  {emailConfirmationEnabled
                    ? "При изменении адреса подтверждение e-mail сбрасывается."
                    : "Добавление и изменение e-mail недоступно: подтверждение почты не подключено в этом лаунчере."}
                </span>
              </label>

              {profileError && (
                <div className="error-banner">
                  <AlertCircle size={16} />
                  <span>{profileError}</span>
                </div>
              )}

              <button className="btn btn-primary" disabled={savingProfile}>
                {savingProfile ? (
                  <Loader2 size={16} className="spin" />
                ) : profileSaved ? (
                  <Check size={16} />
                ) : (
                  <Save size={16} />
                )}
                {savingProfile ? "Сохраняем..." : profileSaved ? "Сохранено" : "Сохранить"}
              </button>
            </form>
          </section>

          <section className="glass-card settings-card email-card">
            <div className="settings-card-head">
              <div>
                <span className="card-kicker">ПОЧТА</span>
                <h2>Подтверждение e-mail</h2>
              </div>
              <span className={`tiny-pill${user.emailVerified ? " success" : ""}`}>
                {user.emailVerified ? <Check size={12} /> : <Mail size={12} />}
                {user.emailVerified ? "подтверждён" : "не подтверждён"}
              </span>
            </div>

            <div className="settings-info-row">
              <span>Адрес</span>
              <strong>{user.email}</strong>
            </div>

            {user.emailVerified ? (
              <p className="settings-note">
                Адрес подтверждён
                {user.emailVerifiedAt
                  ? ` ${formatDate(user.emailVerifiedAt)}`
                  : ""}
                . Он используется для связи и восстановления доступа.
              </p>
            ) : !emailConfirmationEnabled ? (
              <p className="settings-note">
                Подтверждение e-mail отключено в этом лаунчере. Аккаунт работает
                без подтверждения адреса.
              </p>
            ) : (
              <>
                <p className="settings-note">
                  Подтверждение доказывает, что адрес принадлежит вам. Код
                  отправляет сервер аккаунтов. Если письмо не пришло, проверьте
                  папку «Спам» и повторите отправку.
                </p>

                {!emailRequested ? (
                  <button
                    className="btn btn-secondary btn-compact"
                    onClick={() => void requestEmail()}
                    disabled={emailBusy || savingProfile}
                  >
                    {emailBusy ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <Send size={14} />
                    )}
                    {emailBusy ? "Отправляем..." : "Подтвердить e-mail"}
                  </button>
                ) : (
                  <form className="email-code-form" onSubmit={confirmEmail}>
                    <span className="field-label">Код из письма</span>
                    <OtpInput
                      value={emailCode}
                      onChange={setEmailCode}
                      onComplete={() => void submitEmailCode()}
                      disabled={emailBusy}
                    />
                    <div className="email-code-actions">
                      <button
                        className="btn btn-primary btn-compact"
                        disabled={emailBusy || emailCode.length !== 6}
                      >
                        {emailBusy ? (
                          <Loader2 size={14} className="spin" />
                        ) : (
                          <Check size={14} />
                        )}
                        Подтвердить
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-compact"
                        onClick={() => void requestEmail()}
                        disabled={emailBusy}
                      >
                        Отправить снова
                      </button>
                    </div>
                  </form>
                )}

                {emailInfo && (
                  <div className="db-test-result ok">
                    <Check size={14} />
                    <span>{emailInfo}</span>
                  </div>
                )}
                {emailError && (
                  <div className="error-banner">
                    <AlertCircle size={16} />
                    <span>{emailError}</span>
                  </div>
                )}
              </>
            )}
          </section>

          <section className="glass-card settings-card security-card">
            <div className="settings-card-head">
              <div>
                <span className="card-kicker">БЕЗОПАСНОСТЬ</span>
                <h2>Доступ к аккаунту</h2>
              </div>
              <span className={`tiny-pill${user.totpEnabled ? " success" : ""}`}>
                {user.totpEnabled ? <Check size={12} /> : <ShieldOff size={12} />}
                {user.totpEnabled ? "2FA активна" : "2FA выключена"}
              </span>
            </div>

            {twoFactorEnabled ? (
              <>
                <div className="security-provider">
              <span className={`provider-icon${user.totpEnabled ? "" : " muted"}`}>
                <ShieldCheck size={21} />
              </span>
              <div>
                <strong>Google Authenticator</strong>
                <span>
                  {user.totpEnabled
                    ? "6 цифр · обновление 30 секунд"
                    : "Можно подключить по желанию"}
                </span>
              </div>
              <span className={`provider-state${user.totpEnabled ? "" : " muted"}`}>
                {user.totpEnabled ? "ПОДКЛЮЧЕНО" : "НЕ ПОДКЛЮЧЕНО"}
              </span>
            </div>

            <div className="security-actions">
              {user.totpEnabled ? (
                <button
                  className={`btn btn-compact ${disableOpen ? "btn-ghost" : "btn-secondary"}`}
                  onClick={toggleDisable}
                >
                  <ShieldOff size={14} />
                  {disableOpen ? "Отмена" : "Отключить 2FA"}
                </button>
              ) : (
                <button
                  className="btn btn-secondary btn-compact"
                  onClick={() => void beginTotp()}
                  disabled={totpBusy}
                >
                  {totpBusy ? (
                    <Loader2 size={14} className="spin" />
                  ) : (
                    <ShieldCheck size={14} />
                  )}
                  {totpBusy ? "Готовим..." : "Подключить 2FA"}
                </button>
              )}
              {!user.totpEnabled && (
                <span className="settings-note">
                  Необязательно: без 2FA вход работает по паролю.
                </span>
              )}
            </div>

            {totpError && !totpOpen && (
              <div className="error-banner">
                <AlertCircle size={16} />
                <span>{totpError}</span>
              </div>
            )}

            {disableOpen && (
              <form className="password-form" onSubmit={disableTotp}>
                <label className="field">
                  <span className="field-label">Пароль для отключения 2FA</span>
                  <div className="field-control plain">
                    <LockKeyhole size={16} />
                    <input
                      type={showPassword ? "text" : "password"}
                      value={disablePassword}
                      onChange={(event) => setDisablePassword(event.target.value)}
                      autoComplete="current-password"
                      placeholder="••••••••"
                    />
                    <button
                      type="button"
                      className="field-action"
                      onClick={() => setShowPassword((current) => !current)}
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </label>
                {disableError && (
                  <div className="error-banner">
                    <AlertCircle size={16} />
                    <span>{disableError}</span>
                  </div>
                )}
                <p className="settings-note">
                  Подтвердите пароль. 2FA можно снова включить в любой момент.
                </p>
                <div className="email-code-actions">
                  <button
                    className="btn btn-primary btn-compact"
                    disabled={disableBusy || !disablePassword}
                  >
                    {disableBusy ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <ShieldOff size={14} />
                    )}
                    Отключить
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-compact"
                    onClick={toggleDisable}
                  >
                    Отмена
                  </button>
                </div>
              </form>
            )}

            {totpOpen && totpSetup && (
              <div className="totp-setup-panel">
                <span className="field-label">Подключение Google Authenticator</span>
                <div className="setup-grid compact">
                  <div className="qr-frame">
                    <img src={totpSetup.qrDataUrl} alt="QR-код для подключения 2FA" />
                    <span className="qr-corner tl" />
                    <span className="qr-corner tr" />
                    <span className="qr-corner bl" />
                    <span className="qr-corner br" />
                  </div>
                  <div className="setup-info">
                    <div className="setup-step">
                      <span>01</span>
                      <p>Откройте приложение и выберите «Добавить аккаунт».</p>
                    </div>
                    <div className="setup-step">
                      <span>02</span>
                      <p>Наведите камеру на QR-код или вставьте ключ вручную.</p>
                    </div>
                    <div className="setup-step">
                      <span>03</span>
                      <p>Введите шестизначный код ниже.</p>
                    </div>
                  </div>
                </div>

                <div className="secret-row">
                  <span>Ключ вручную</span>
                  <code>{totpSetup.secret}</code>
                  <button onClick={() => void copyTotpSecret()} aria-label="Скопировать ключ">
                    <Copy size={15} />
                  </button>
                </div>

                <OtpInput
                  value={totpCode}
                  onChange={setTotpCode}
                  onComplete={() => void confirmTotp()}
                  disabled={totpBusy}
                />
                {totpError && (
                  <div className="error-banner">
                    <AlertCircle size={16} />
                    <span>{totpError}</span>
                  </div>
                )}
                <div className="email-code-actions">
                  <button
                    className="btn btn-primary btn-compact"
                    disabled={totpBusy || totpCode.length !== 6}
                    onClick={() => void confirmTotp()}
                  >
                    {totpBusy ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <ShieldCheck size={14} />
                    )}
                    Подключить
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-compact"
                    onClick={() => {
                      setTotpOpen(false);
                      setTotpCode("");
                      setTotpError(null);
                    }}
                  >
                    Отмена
                  </button>
                </div>
              </div>
            )}
              </>
            ) : (
              <p className="settings-note">
                Двухфакторная защита отключена в этом лаунчере. Вход выполняется
                по паролю.
              </p>
            )}

            <div className="settings-divider" />

            <div className="password-head">
              <div>
                <strong>Пароль</strong>
                <span>Измените пароль, если он мог быть раскрыт.</span>
              </div>
              <button
                className={`btn btn-compact ${passwordOpen ? "btn-ghost" : "btn-secondary"}`}
                onClick={() => setPasswordOpen((current) => !current)}
              >
                <KeyRound size={14} />
                {passwordOpen ? "Отмена" : "Изменить"}
              </button>
            </div>

            {passwordOpen && (
              <form className="password-form" onSubmit={savePassword}>
                <label className="field">
                  <span className="field-label">Текущий пароль</span>
                  <div className="field-control plain">
                    <LockKeyhole size={16} />
                    <input
                      type={showPassword ? "text" : "password"}
                      value={currentPassword}
                      onChange={(event) => setCurrentPassword(event.target.value)}
                      autoComplete="current-password"
                      placeholder="••••••••"
                    />
                    <button
                      type="button"
                      className="field-action"
                      onClick={() => setShowPassword((current) => !current)}
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </label>
                <div className="field-grid">
                  <label className="field">
                    <span className="field-label">Новый пароль</span>
                    <div className="field-control plain">
                      <KeyRound size={16} />
                      <input
                        type={showPassword ? "text" : "password"}
                        value={newPassword}
                        onChange={(event) => setNewPassword(event.target.value)}
                        autoComplete="new-password"
                        placeholder="Минимум 8 символов"
                      />
                    </div>
                  </label>
                  <label className="field">
                    <span className="field-label">Повторите</span>
                    <div className="field-control plain">
                      <KeyRound size={16} />
                      <input
                        type={showPassword ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(event) => setConfirmPassword(event.target.value)}
                        autoComplete="new-password"
                        placeholder="Ещё раз"
                      />
                    </div>
                  </label>
                </div>
                {passwordError && (
                  <div className="error-banner">
                    <AlertCircle size={16} />
                    <span>{passwordError}</span>
                  </div>
                )}
                <p className="settings-note">
                  После смены пароля все другие сессии будут закрыты.
                </p>
                <button className="btn btn-primary btn-compact" disabled={savingPassword}>
                  {savingPassword ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
                  Обновить пароль
                </button>
              </form>
            )}

            <div className="settings-divider" />

            <div className="logout-row">
              <div>
                <strong>Завершить сессию</strong>
                <span>Выйти на этом устройстве.</span>
              </div>
              <button className="btn btn-ghost btn-compact" onClick={() => void onLogout()}>
                <LogOut size={14} />
                Выйти
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
