import { getLocale, translate } from "./i18n";

export function formatDate(timestamp: number | null | undefined): string {
  if (!timestamp) return "—";
  return new Intl.DateTimeFormat(getLocale(), {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(new Date(timestamp * 1000));
}

export function formatShortDate(timestamp: number): string {
  return new Intl.DateTimeFormat(getLocale(), {
    day: "2-digit",
    month: "short",
  }).format(new Date(timestamp * 1000));
}

export function formatTime(timestamp: number): string {
  return new Intl.DateTimeFormat(getLocale(), {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp * 1000));
}

export function formatRelative(timestamp: number): string {
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - timestamp);
  if (diff < 60) return translate("just now");
  if (diff < 3600) return translate("{count} min ago", { count: Math.floor(diff / 60) });
  if (diff < 86400) return translate("{count} h ago", { count: Math.floor(diff / 3600) });
  if (diff < 172800) return translate("yesterday");
  if (diff < 604800) return translate("{count} days ago", { count: Math.floor(diff / 86400) });
  return formatShortDate(timestamp);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return translate("{value} B", { value: bytes });
  if (bytes < 1024 * 1024) return translate("{value} KB", { value: (bytes / 1024).toFixed(1) });
  return translate("{value} MB", { value: (bytes / (1024 * 1024)).toFixed(1) });
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "A";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function basename(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  return normalized.split("/").filter(Boolean).pop() || path;
}

export function dirname(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const parts = normalized.split("/");
  parts.pop();
  return parts.join("\\").replace(/\//g, "\\");
}
