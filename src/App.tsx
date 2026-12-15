import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Image as TauriImage } from "@tauri-apps/api/image";
import { api, isPreviewMode, isTauri } from "./lib/api";
import type { RuntimeInfo, Session } from "./lib/types";
import { Ambient } from "./components/Ambient";
import { LogoMark } from "./components/Logo";
import { ToastProvider } from "./components/Toast";
import { I18nProvider, useI18n } from "./lib/i18n";
import { AuthScreen } from "./pages/AuthScreen";
import { StudioScreen } from "./pages/StudioScreen";
import { PlayerShell } from "./pages/PlayerShell";

function sessionKey(profileId: string | undefined) {
  return `nutser.session.${profileId ?? "studio"}`;
}

export default function App() {
  return (
    <I18nProvider>
      <AppContent />
    </I18nProvider>
  );
}

function AppContent() {
  const { t, setLocale } = useI18n();
  const [runtime, setRuntime] = useState<RuntimeInfo | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);

  useEffect(() => {
    if (runtime?.mode === "studio") setLocale("en", false);
  }, [runtime?.mode, setLocale]);

  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem("nutser.theme");
    } catch {
      saved = null;
    }
    document.documentElement.dataset.theme = saved === "dark" ? "dark" : "light";
  }, []);

  useEffect(() => {
    const src = runtime?.mode === "player" ? runtime.profile?.logoDataUrl : "";
    if (!src || !isTauri) return;
    let cancelled = false;
    const image = new window.Image();
    image.onload = () => {
      void (async () => {
        try {
          const size = 256;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const context = canvas.getContext("2d");
          if (!context) return;
          const scale = Math.min(size / image.width, size / image.height);
          const width = Math.max(1, Math.round(image.width * scale));
          const height = Math.max(1, Math.round(image.height * scale));
          context.drawImage(
            image,
            (size - width) / 2,
            (size - height) / 2,
            width,
            height,
          );
          const pixels = context.getImageData(0, 0, size, size).data;
          if (cancelled) return;
          const icon = await TauriImage.new(
            new Uint8Array(pixels.buffer),
            size,
            size,
          );
          await getCurrentWindow().setIcon(icon);
          await icon.close();
        } catch {
          // The window icon is not critical for the launcher.
        }
      })();
    };
    image.src = src;
    return () => {
      cancelled = true;
    };
  }, [runtime?.mode, runtime?.profile?.logoDataUrl]);

  useEffect(() => {
    if (runtime?.mode !== "player") return;
    const editable = (target: EventTarget | null) =>
      target instanceof Element &&
      Boolean(
        target.closest(
          "input, textarea, select, [contenteditable='true'], .allow-copy",
        ),
      );

    const blockCopy = (event: Event) => {
      if (!editable(event.target)) event.preventDefault();
    };
    const blockDrag = (event: DragEvent) => {
      if (event.target instanceof Element && event.target.closest("img, a")) {
        event.preventDefault();
      }
    };

    document.addEventListener("copy", blockCopy);
    document.addEventListener("cut", blockCopy);
    document.addEventListener("contextmenu", blockCopy);
    document.addEventListener("dragstart", blockDrag);
    return () => {
      document.removeEventListener("copy", blockCopy);
      document.removeEventListener("cut", blockCopy);
      document.removeEventListener("contextmenu", blockCopy);
      document.removeEventListener("dragstart", blockDrag);
    };
  }, [runtime?.mode]);

  useEffect(() => {
    let cancelled = false;
    const boot = async () => {
      try {
        const info = await api.runtime();
        if (cancelled) return;
        setRuntime(info);
        if (info.mode === "player") {
          const key = sessionKey(info.profile?.id);
          const token = localStorage.getItem(key);
          let restored: Session | null = null;
          if (token) {
            try {
              restored = await api.restoreSession(token);
            } catch {
              localStorage.removeItem(key);
            }
          }
          if (
            !restored &&
            isPreviewMode &&
            new URLSearchParams(window.location.search).get("demo") === "1"
          ) {
            restored = await api.demoLogin();
          }
          if (!cancelled) {
            if (restored) {
              localStorage.setItem(key, restored.token);
              setSession(restored);
            }
          }
        }
      } catch (error) {
        if (!cancelled) {
          setBootError(
            error instanceof Error ? error.message : t("Could not start the launcher."),
          );
        }
      } finally {
        if (!cancelled) setBooting(false);
      }
    };
    void boot();
    return () => {
      cancelled = true;
    };
  }, []);

  const key = useMemo(() => sessionKey(runtime?.profile?.id), [runtime?.profile?.id]);

  const handleAuthenticated = (nextSession: Session) => {
    localStorage.setItem(key, nextSession.token);
    setSession(nextSession);
  };

  const handleLogout = async () => {
    if (session) {
      try {
        await api.logout(session.token);
      } catch {
        // The local session is cleared regardless.
      }
    }
    localStorage.removeItem(key);
    setSession(null);
  };

  if (booting) {
    return (
      <div className="boot-screen">
        <Ambient />
        <div className="boot-inner">
          <LogoMark size={66} />
          <div className="boot-loader">
            <span />
          </div>
          <p>{t("Starting launcher")}</p>
        </div>
      </div>
    );
  }

  if (bootError || !runtime) {
    return (
      <div className="boot-screen">
        <Ambient />
        <div className="boot-error">
          <span className="boot-error-icon">
            <AlertCircle size={26} />
          </span>
          <h1>{t("Launcher failed to start")}</h1>
          <p>{bootError ?? t("Could not load application configuration.")}</p>
          <button className="btn btn-primary" onClick={() => window.location.reload()}>
            <RefreshCw size={16} />
            {t("Try again")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <ToastProvider>
      <Ambient />
      {runtime.mode === "studio" ? (
        <StudioScreen runtime={runtime} />
      ) : session ? (
        <PlayerShell
          runtime={runtime}
          session={session}
          onSessionChange={setSession}
          onLogout={handleLogout}
        />
      ) : (
        <AuthScreen runtime={runtime} onAuthenticated={handleAuthenticated} />
      )}
    </ToastProvider>
  );
}
