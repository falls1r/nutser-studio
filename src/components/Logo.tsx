import type { CSSProperties } from "react";

export function LogoMark({
  size = 40,
  style,
  src,
}: {
  size?: number;
  style?: CSSProperties;
  src?: string;
}) {
  return (
    <div
      className={`logo-mark${src ? " custom" : ""}`}
      style={{ width: size, height: size, ...style }}
      aria-hidden="true"
    >
      {src ? (
        <img src={src} alt="" />
      ) : (
        <svg viewBox="0 0 64 64" shapeRendering="crispEdges" fill="none">
          <path
            fill="currentColor"
            d="M22 6h20v4h8v4h4v8h4v20h-4v8h-4v4h-8v4H22v-4h-8v-4H10v-8H6V22h4v-8h4v-4h8V6z"
          />
          <path
            fill="#050505"
            d="M20 20h8v11l8-11h8v24h-8V33l-8 11h-8V20z"
          />
        </svg>
      )}
    </div>
  );
}

export function BrandLockup({
  mode = "player",
  compact = false,
  logo,
  name,
}: {
  mode?: "studio" | "player" | "auth";
  compact?: boolean;
  logo?: string;
  name?: string;
}) {
  const label = mode === "studio" ? "STUDIO" : mode === "auth" ? "ACCOUNT" : "PLAYER";
  const title = name ?? (mode === "studio" ? "NUTSER" : "LAUNCHER");
  return (
    <div className={`brand-lockup${compact ? " compact" : ""}`}>
      <LogoMark size={compact ? 30 : 38} src={logo} />
      <div className="brand-copy">
        <strong>{title}</strong>
        <span>{label}</span>
      </div>
    </div>
  );
}
