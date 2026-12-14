import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

document.documentElement.dataset.theme =
  (() => {
    try {
      return localStorage.getItem("nutser.theme") === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  })();

// В готовом лаунчере скрываем инструменты разработчика и контекстное меню:
// это не заменяет серверную защиту, но убирает случайный доступ к внутренностям.
if (!import.meta.env.DEV && "__TAURI_INTERNALS__" in window) {
  window.addEventListener("contextmenu", (event) => event.preventDefault());
  window.addEventListener("dragstart", (event) => event.preventDefault());
  window.addEventListener("keydown", (event) => {
    const key = event.key.toLowerCase();
    const devtools =
      event.key === "F12" ||
      (event.ctrlKey && event.shiftKey && ["i", "j", "c", "k"].includes(key)) ||
      (event.ctrlKey && key === "u");
    if (devtools) {
      event.preventDefault();
      event.stopPropagation();
    }
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
