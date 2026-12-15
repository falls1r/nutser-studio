import { useEffect, useRef } from "react";
import { useI18n } from "../lib/i18n";

interface OtpInputProps {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
}

export function OtpInput({
  value,
  onChange,
  onComplete,
  disabled = false,
  autoFocus = true,
}: OtpInputProps) {
  const { t } = useI18n();
  const refs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (autoFocus) {
      window.setTimeout(() => refs.current[0]?.focus(), 80);
    }
  }, [autoFocus]);

  const commit = (next: string) => {
    const digits = next.replace(/\D/g, "").slice(0, 6);
    onChange(digits);
    if (digits.length === 6) onComplete?.(digits);
    return digits;
  };

  const handleChange = (index: number, raw: string) => {
    const digit = raw.replace(/\D/g, "").slice(-1);
    if (!digit) return;
    const chars = value.split("");
    chars[index] = digit;
    const next = commit(chars.join("").slice(0, 6));
    if (index < 5) refs.current[Math.min(index + 1, 5)]?.focus();
    if (next.length === 6) refs.current[5]?.blur();
  };

  const handleKeyDown = (index: number, event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace") {
      event.preventDefault();
      const chars = value.split("");
      if (chars[index]) {
        chars[index] = "";
        commit(chars.join(""));
      } else if (index > 0) {
        chars[index - 1] = "";
        commit(chars.join(""));
        refs.current[index - 1]?.focus();
      }
    }
    if (event.key === "ArrowLeft" && index > 0) refs.current[index - 1]?.focus();
    if (event.key === "ArrowRight" && index < 5) refs.current[index + 1]?.focus();
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const next = commit(event.clipboardData.getData("text"));
    refs.current[Math.min(next.length, 5)]?.focus();
  };

  return (
    <div className={`otp-input${disabled ? " disabled" : ""}`}>
      {Array.from({ length: 6 }).map((_, index) => (
        <input
          key={index}
          ref={(element) => {
            refs.current[index] = element;
          }}
          className={value[index] ? "filled" : ""}
          value={value[index] ?? ""}
          onChange={(event) => handleChange(index, event.target.value)}
          onKeyDown={(event) => handleKeyDown(index, event)}
          onPaste={handlePaste}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={1}
          disabled={disabled}
          aria-label={t("Digit {number}", { number: index + 1 })}
        />
      ))}
    </div>
  );
}
