import { getCurrentWindow } from "@tauri-apps/api/window";
import { Maximize2, Minus, Moon, Sun, X } from "lucide-react";
import { useEffect, useState } from "react";
import { isTauri } from "../lib/api";
import type { Mode } from "../lib/types";
import { LogoMark } from "./Logo";

interface TitleBarProps {
  mode: Mode;
  gameName?: string;
  logo?: string;
}

export function TitleBar({ mode, gameName, logo }: TitleBarProps) {
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    document.documentElement.dataset.theme === "dark" ? "dark" : "light",
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("nutser.theme", theme);
    } catch {
      // localStorage может быть недоступен в некоторых окружениях.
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
        <span>{mode === "studio" ? "Nutser Studio" : gameName || "Launcher"}</span>
        {mode === "studio" && (
          <>
            <span className="titlebar-divider" data-tauri-drag-region />
            <span className="titlebar-mode" data-tauri-drag-region>
              STUDIO
            </span>
          </>
        )}
        {!isTauri && <span className="preview-pill">ПРЕВЬЮ</span>}
      </div>

      <div className="titlebar-drag" data-tauri-drag-region>
        {mode === "studio" && (
          <span className="titlebar-caption" data-tauri-drag-region>
            конструктор лаунчеров
          </span>
        )}
      </div>

      <div className="titlebar-actions">
        <button
          className="titlebar-btn theme-btn"
          onClick={() => setTheme((current) => (current === "light" ? "dark" : "light"))}
          aria-label={theme === "light" ? "Включить тёмную тему" : "Включить светлую тему"}
          title={theme === "light" ? "Тёмная тема" : "Светлая тема"}
        >
          {theme === "light" ? <Moon size={13} /> : <Sun size={13} />}
        </button>
        <button
          className="titlebar-btn window-btn"
          onClick={() => windowAction("minimize")}
          aria-label="Свернуть"
        >
          <Minus size={14} />
        </button>
        <button
          className="titlebar-btn window-btn"
          onClick={() => windowAction("maximize")}
          aria-label="Развернуть"
        >
          <Maximize2 size={12} />
        </button>
        <button
          className="titlebar-btn window-btn close"
          onClick={() => windowAction("close")}
          aria-label="Закрыть"
        >
          <X size={14} />
        </button>
      </div>
    </header>
  );
}
