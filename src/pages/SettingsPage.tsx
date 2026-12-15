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
import { useI18n } from "../lib/i18n";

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
  const { t } = useI18n();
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
      toast.push("success", t("Profile saved"), t("Changes applied."));
      window.setTimeout(() => setProfileSaved(false), 2200);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : t("Could not save the profile.");
      setProfileError(message);
    } finally {
      setSavingProfile(false);
    }
  };

  const savePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setPasswordError(null);
    if (newPassword !== confirmPassword) {
      setPasswordError(t("New passwords do not match."));
      return;
    }
    setSavingPassword(true);
    try {
      await api.changePassword(session.token, {
        currentPassword,
        newPassword,
      });
      toast.push("success", t("Password changed"), t("Other sessions have been closed."));
      setPasswordOpen(false);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (caught) {
      setPasswordError(caught instanceof Error ? caught.message : t("Could not change the password."));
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
        caught instanceof Error ? caught.message : t("Could not start 2FA setup."),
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
      toast.push("success", t("2FA enabled"), t("Sign-in now requires a code."));
    } catch (caught) {
      setTotpError(
        caught instanceof Error ? caught.message : t("Could not verify the code."),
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
      toast.push("success", t("Key copied"), t("Paste it into your authenticator app."));
    } catch {
      setTotpError(t("Could not copy the key. Select it manually."));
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
      toast.push("info", t("2FA disabled"), t("Sign-in is now protected by password only."));
    } catch (caught) {
      setDisableError(
        caught instanceof Error ? caught.message : t("Could not disable 2FA."),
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
      setEmailInfo(t("Code sent to {email}. Valid for 10 minutes.", { email: started.email }));
      toast.push("success", t("Email sent"), t("Check your inbox and Spam folder."));
    } catch (caught) {
      setEmailError(
        caught instanceof Error ? caught.message : t("Could not send the email."),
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
      toast.push("success", t("E-mail confirmed"), t("The address is linked to the account."));
    } catch (caught) {
      setEmailError(caught instanceof Error ? caught.message : t("Invalid code."));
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
          <span className="eyebrow line-eyebrow">{t("ACCOUNT")} / {t("Settings").toUpperCase()}</span>
          <h1>{t("Settings")}</h1>
        </div>
      </header>

      <div className="settings-layout single">
        <div className="settings-column">
          <section className="glass-card settings-card profile-card">
            <div className="settings-card-head">
              <div>
                <span className="card-kicker">{t("PROFILE")}</span>
                <h2>{t("Personal details")}</h2>
              </div>
              <span className="avatar avatar-lg">{initials(user.displayName)}</span>
            </div>

            <div className="profile-meta">
              <span>@{user.username}</span>
              <span>{t("Account #{id}", { id: String(user.id).padStart(4, "0") })}</span>
              <span>{t("since {date}", { date: formatDate(user.createdAt) })}</span>
            </div>

            <form className="settings-form" onSubmit={saveProfile}>
              <label className="field">
                <span className="field-label">{t("Display name")}</span>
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
                <span className="field-label">{t("Email")}</span>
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
                    ? t("Changing the address resets e-mail confirmation.")
                    : t("Adding or changing the e-mail is unavailable: email confirmation is not configured in this launcher.")}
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
                {savingProfile ? t("Saving...") : profileSaved ? t("Saved") : t("Save")}
              </button>
            </form>
          </section>

          <section className="glass-card settings-card email-card">
            <div className="settings-card-head">
              <div>
                <span className="card-kicker">{t("MAIL")}</span>
                <h2>{t("E-mail confirmation")}</h2>
              </div>
              <span className={`tiny-pill${user.emailVerified ? " success" : ""}`}>
                {user.emailVerified ? <Check size={12} /> : <Mail size={12} />}
                {user.emailVerified ? t("confirmed") : t("not confirmed")}
              </span>
            </div>

            <div className="settings-info-row">
              <span>{t("Address")}</span>
              <strong>{user.email}</strong>
            </div>

            {user.emailVerified ? (
              <p className="settings-note">
                {t("Address confirmed{date}. It is used for contact and account recovery.", {
                  date: user.emailVerifiedAt ? ` ${formatDate(user.emailVerifiedAt)}` : "",
                })}
              </p>
            ) : !emailConfirmationEnabled ? (
              <p className="settings-note">
                {t("E-mail confirmation is disabled in this launcher. The account works without address confirmation.")}
              </p>
            ) : (
              <>
                <p className="settings-note">
                  {t("Confirmation proves that the address belongs to you. The account server sends the code. If the email did not arrive, check your Spam folder and try again.")}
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
                    {emailBusy ? t("Sending...") : t("Confirm e-mail")}
                  </button>
                ) : (
                  <form className="email-code-form" onSubmit={confirmEmail}>
                    <span className="field-label">{t("Code from the email")}</span>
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
                        {t("Confirm")}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-compact"
                        onClick={() => void requestEmail()}
                        disabled={emailBusy}
                      >
                        {t("Send again")}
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
                <span className="card-kicker">{t("SECURITY")}</span>
                <h2>{t("Account access")}</h2>
              </div>
              <span className={`tiny-pill${user.totpEnabled ? " success" : ""}`}>
                {user.totpEnabled ? <Check size={12} /> : <ShieldOff size={12} />}
                {user.totpEnabled ? t("2FA enabled") : t("2FA disabled")}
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
                    ? t("6 digits · refreshes every 30 seconds")
                    : t("Optional — you can enable it")}
                </span>
              </div>
              <span className={`provider-state${user.totpEnabled ? "" : " muted"}`}>
                {user.totpEnabled ? t("CONNECTED") : t("NOT CONNECTED")}
              </span>
            </div>

            <div className="security-actions">
              {user.totpEnabled ? (
                <button
                  className={`btn btn-compact ${disableOpen ? "btn-ghost" : "btn-secondary"}`}
                  onClick={toggleDisable}
                >
                  <ShieldOff size={14} />
                  {disableOpen ? t("Cancel") : t("Disable 2FA")}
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
                  {totpBusy ? t("Preparing...") : t("Enable 2FA")}
                </button>
              )}
              {!user.totpEnabled && (
                <span className="settings-note">
                  {t("Optional: without 2FA, sign-in works by password.")}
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
                  <span className="field-label">{t("Password to disable 2FA")}</span>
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
                  {t("Confirm your password. You can enable 2FA again at any time.")}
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
                    {t("Disable")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-compact"
                    onClick={toggleDisable}
                  >
                    {t("Cancel")}
                  </button>
                </div>
              </form>
            )}

            {totpOpen && totpSetup && (
              <div className="totp-setup-panel">
                <span className="field-label">{t("Connect Google Authenticator")}</span>
                <div className="setup-grid compact">
                  <div className="qr-frame">
                    <img src={totpSetup.qrDataUrl} alt={t("QR code for 2FA setup")} />
                    <span className="qr-corner tl" />
                    <span className="qr-corner tr" />
                    <span className="qr-corner bl" />
                    <span className="qr-corner br" />
                  </div>
                  <div className="setup-info">
                    <div className="setup-step">
                      <span>01</span>
                      <p>{t("Open the app and choose “Add account”.")}</p>
                    </div>
                    <div className="setup-step">
                      <span>02</span>
                      <p>{t("Point the camera at the QR code or enter the key manually.")}</p>
                    </div>
                    <div className="setup-step">
                      <span>03</span>
                      <p>{t("Enter the 6-digit code below.")}</p>
                    </div>
                  </div>
                </div>

                <div className="secret-row">
                  <span>{t("Manual key")}</span>
                  <code>{totpSetup.secret}</code>
                  <button onClick={() => void copyTotpSecret()} aria-label={t("Copy key")}>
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
                    {t("Enable")}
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
                    {t("Cancel")}
                  </button>
                </div>
              </div>
            )}
              </>
            ) : (
              <p className="settings-note">
                {t("Two-factor authentication is disabled in this launcher. Sign-in is by password.")}
              </p>
            )}

            <div className="settings-divider" />

            <div className="password-head">
              <div>
                <strong>{t("Password")}</strong>
                <span>{t("Change your password if it may have been exposed.")}</span>
              </div>
              <button
                className={`btn btn-compact ${passwordOpen ? "btn-ghost" : "btn-secondary"}`}
                onClick={() => setPasswordOpen((current) => !current)}
              >
                <KeyRound size={14} />
                {passwordOpen ? t("Cancel") : t("Change")}
              </button>
            </div>

            {passwordOpen && (
              <form className="password-form" onSubmit={savePassword}>
                <label className="field">
                  <span className="field-label">{t("Current password")}</span>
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
                    <span className="field-label">{t("New password")}</span>
                    <div className="field-control plain">
                      <KeyRound size={16} />
                      <input
                        type={showPassword ? "text" : "password"}
                        value={newPassword}
                        onChange={(event) => setNewPassword(event.target.value)}
                        autoComplete="new-password"
                        placeholder={t("At least 8 characters")}
                      />
                    </div>
                  </label>
                  <label className="field">
                    <span className="field-label">{t("Repeat")}</span>
                    <div className="field-control plain">
                      <KeyRound size={16} />
                      <input
                        type={showPassword ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(event) => setConfirmPassword(event.target.value)}
                        autoComplete="new-password"
                        placeholder={t("Again")}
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
                  {t("After changing the password, all other sessions will be closed.")}
                </p>
                <button className="btn btn-primary btn-compact" disabled={savingPassword}>
                  {savingPassword ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
                  {t("Update password")}
                </button>
              </form>
            )}

            <div className="settings-divider" />

            <div className="logout-row">
              <div>
                <strong>{t("End session")}</strong>
                <span>{t("Sign out on this device.")}</span>
              </div>
              <button className="btn btn-ghost btn-compact" onClick={() => void onLogout()}>
                <LogOut size={14} />
                {t("Sign out")}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
