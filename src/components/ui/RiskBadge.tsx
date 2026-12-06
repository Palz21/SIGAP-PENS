"use client";

import { RISK_METADATA } from "@/config/blackspots";
import {
  AlertTriangleIcon,
  CheckShieldIcon,
  CriticalOctagonIcon,
  WarningDiamondIcon,
} from "@/components/icons/TacticalIcons";
import type { RiskLevel } from "@/types/telemetry";

interface RiskBadgeProps {
  level: RiskLevel;
  size?: "sm" | "md" | "lg";
  showIndonesian?: boolean;
}

const RISK_STYLE_VARS: Record<
  RiskLevel,
  { bg: string; ink: string; border: string }
> = {
  Low: {
    bg: "var(--risk-low-bg)",
    ink: "var(--risk-low-ink)",
    border: "var(--risk-low-border)",
  },
  Moderate: {
    bg: "var(--risk-moderate-bg)",
    ink: "var(--risk-moderate-ink)",
    border: "var(--risk-moderate-border)",
  },
  High: {
    bg: "var(--risk-high-bg)",
    ink: "var(--risk-high-ink)",
    border: "var(--risk-high-border)",
  },
  Critical: {
    bg: "var(--risk-critical-bg)",
    ink: "var(--risk-critical-ink)",
    border: "var(--risk-critical-border)",
  },
};

export function RiskIcon({ level, size = 15 }: { level: RiskLevel; size?: number }) {
  switch (level) {
    case "Low":
      return <CheckShieldIcon size={size} />;
    case "Moderate":
      return <WarningDiamondIcon size={size} />;
    case "High":
      return <AlertTriangleIcon size={size} />;
    case "Critical":
      return <CriticalOctagonIcon size={size} />;
  }
}

export function RiskBadge({
  level,
  size = "md",
  showIndonesian = true,
}: RiskBadgeProps) {
  const meta = RISK_METADATA[level];
  const vars = RISK_STYLE_VARS[level];

  const sizeClass =
    size === "sm"
      ? "px-2 py-0.5 text-xs gap-1"
      : size === "lg"
        ? "px-3 py-1.5 text-sm gap-2 font-semibold"
        : "px-2.5 py-1 text-xs gap-1.5 font-semibold";

  return (
    <span
      className={`inline-flex items-center rounded-[4px] border whitespace-nowrap ${sizeClass}`}
      style={{
        backgroundColor: vars.bg,
        color: vars.ink,
        borderColor: vars.border,
      }}
    >
      <RiskIcon level={level} size={size === "lg" ? 16 : 13} />
      <span>
        {level}
        {showIndonesian ? ` (${meta.labelId})` : ""}
      </span>
    </span>
  );
}
