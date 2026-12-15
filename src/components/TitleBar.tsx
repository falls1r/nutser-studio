import { getCurrentWindow } from "@tauri-apps/api/window";
import { Languages, Maximize2, Minus, Moon, Sun, X } from "lucide-react";
import { useEffect, useState } from "react";
import { isTauri } from "../lib/api";
import { LOCALES, useI18n, type LocaleCode } from "../lib/i18n";
import type { Mode } from "../lib/types";
import { LogoMark } from "./Logo";

interface TitleBarProps {
  mode: Mode;
  gameName?: string;
  logo?: string;
}

export function TitleBar({ mode, gameName, logo }: TitleBarProps) {
  const { locale, setLocale, t } = useI18n();
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    document.documentElement.dataset.theme === "dark" ? "dark" : "light",
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("nutser.theme", theme);
    } catch {
      // localStorage may be unavailable in some environments.
    }
  }, [theme]);

  const windowAction = (action: "minimize" | "maximize" | "close") => {
    if (!isTauri) return;
    const appWindow = getCurrentWindow();
    if (action === "minimize") void appWindow.minimize();
    if (action === "maximize") void appWindow.toggleMaximize();
    if (action === "close") void appWindow.close();
  };

  return (
    <header
      className="titlebar"
      data-tauri-drag-region
      onDoubleClick={() => {
        if (isTauri) void getCurrentWindow().toggleMaximize();
      }}
    >
      <div className="titlebar-brand" data-tauri-drag-region>
        <LogoMark size={19} src={logo} />
        <span>{mode === "studio" ? "Nutser Studio" : gameName || t("Launcher")}</span>
        {mode === "studio" && (
          <>
            <span className="titlebar-divider" data-tauri-drag-region />
            <span className="titlebar-mode" data-tauri-drag-region>
              STUDIO
            </span>
          </>
        )}
        {!isTauri && <span className="preview-pill">PREVIEW</span>}
      </div>

      <div className="titlebar-drag" data-tauri-drag-region>
        {mode === "studio" && (
          <span className="titlebar-caption" data-tauri-drag-region>
            launcher builder
          </span>
        )}
      </div>

      <div className="titlebar-actions">
        {mode === "player" && (
          <label className="titlebar-locale" title={t("Language")}>
            <Languages size={13} />
            <select
              value={locale}
              onChange={(event) => setLocale(event.target.value as LocaleCode)}
              aria-label={t("Language")}
            >
              {LOCALES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          className="titlebar-btn theme-btn"
          onClick={() => setTheme((current) => (current === "light" ? "dark" : "light"))}
          aria-label={theme === "light" ? t("Enable dark theme") : t("Enable light theme")}
          title={theme === "light" ? t("Dark theme") : t("Light theme")}
        >
          {theme === "light" ? <Moon size={13} /> : <Sun size={13} />}
        </button>
        <button
          className="titlebar-btn window-btn"
          onClick={() => windowAction("minimize")}
          aria-label={t("Minimize")}
        >
          <Minus size={14} />
        </button>
        <button
          className="titlebar-btn window-btn"
          onClick={() => windowAction("maximize")}
          aria-label={t("Maximize")}
        >
          <Maximize2 size={12} />
        </button>
        <button
          className="titlebar-btn window-btn close"
          onClick={() => windowAction("close")}
          aria-label={t("Close")}
        >
          <X size={14} />
        </button>
      </div>
    </header>
  );
}
