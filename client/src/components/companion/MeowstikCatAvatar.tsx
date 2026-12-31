/**
 * Meowstik Animated Cat Avatar (#253)
 *
 * Lightweight, scalable 2D vector cat face driven by:
 *   - CompanionMode ("idle" | "listening" | "thinking" | "speaking" | "happy" | "alert")
 *   - Real-time CompanionLipSyncMetrics (mouthOpen 0..1, viseme shape, audio energy)
 *
 * Designed to stay crisp from 48px floating corner bubbles to full side panels
 * and round smartwatch displays with zero external assets.
 */

import { useEffect, useId, useState } from "react";
import {
  type CompanionLipSyncMetrics,
  type CompanionMode,
  SILENT_LIP_SYNC,
} from "@shared/companion-protocol";

export interface MeowstikCatAvatarProps {
  mode: CompanionMode;
  lipSync?: CompanionLipSyncMetrics;
  size?: number;
  className?: string;
}

const MODE_ACCENT: Record<
  CompanionMode,
  { glow: string; iris: string; ring: string; cheek: string }
> = {
  idle: {
    glow: "#38bdf8",
    iris: "#34d399",
    ring: "rgba(56, 189, 248, 0.35)",
    cheek: "#fb7185",
  },
  listening: {
    glow: "#22d3ee",
    iris: "#22d3ee",
    ring: "rgba(34, 211, 238, 0.65)",
    cheek: "#f472b6",
  },
  thinking: {
    glow: "#a78bfa",
    iris: "#c084fc",
    ring: "rgba(167, 139, 250, 0.65)",
    cheek: "#f472b6",
  },
  speaking: {
    glow: "#f59e0b",
    iris: "#34d399",
    ring: "rgba(245, 158, 11, 0.72)",
    cheek: "#fb7185",
  },
  happy: {
    glow: "#4ade80",
    iris: "#4ade80",
    ring: "rgba(74, 222, 128, 0.65)",
    cheek: "#fb7185",
  },
  alert: {
    glow: "#f97316",
    iris: "#fb923c",
    ring: "rgba(249, 115, 22, 0.7)",
    cheek: "#f87171",
  },
};

export function MeowstikCatAvatar({
  mode,
  lipSync = SILENT_LIP_SYNC,
  size = 96,
  className = "",
}: MeowstikCatAvatarProps) {
  const uid = useId().replace(/:/g, "");
  const [isBlinking, setIsBlinking] = useState(false);
  const [earTwitch, setEarTwitch] = useState(0);

  // Periodic natural blinking + subtle ear twitches while awake.
  useEffect(() => {
    let blinkTimeout: ReturnType<typeof setTimeout> | null = null;
    let blinkCloseTimeout: ReturnType<typeof setTimeout> | null = null;

    const scheduleBlink = () => {
      const delay = 2600 + Math.random() * 2800;
      blinkTimeout = setTimeout(() => {
        setIsBlinking(true);
        blinkCloseTimeout = setTimeout(() => {
          setIsBlinking(false);
          scheduleBlink();
        }, 145);
      }, delay);
    };

    scheduleBlink();
    return () => {
      if (blinkTimeout) clearTimeout(blinkTimeout);
      if (blinkCloseTimeout) clearTimeout(blinkCloseTimeout);
    };
  }, []);

  useEffect(() => {
    if (mode === "thinking" || mode === "listening") {
      const id = setInterval(() => {
        setEarTwitch((prev) => (prev === 0 ? 1 : 0));
      }, mode === "listening" ? 1600 : 2100);
      return () => clearInterval(id);
    }
    setEarTwitch(0);
    return undefined;
  }, [mode]);

  const palette = MODE_ACCENT[mode];
  const mouthOpen = mode === "speaking" ? lipSync.mouthOpen : 0;
  const energy = mode === "speaking" ? lipSync.energy : 0;
  const viseme = mode === "speaking" ? lipSync.viseme : "closed";

  // Subtle head tilt and ear angle shifts per state.
  const headRotate =
    mode === "thinking"
      ? -4.5
      : mode === "listening"
        ? 3.2
        : mode === "happy"
          ? 2.5
          : 0;

  const leftEarRotate =
    mode === "listening"
      ? -6 - earTwitch * 4
      : mode === "thinking"
        ? -10 + earTwitch * 5
        : mode === "alert"
          ? -8
          : 0;
  const rightEarRotate =
    mode === "listening"
      ? 6 + earTwitch * 4
      : mode === "thinking"
        ? 4 - earTwitch * 3
        : mode === "alert"
          ? 8
          : 0;

  // Eye gaze offset for thinking / listening expressiveness.
  const pupilDx = mode === "thinking" ? 2.8 : mode === "listening" ? 0 : 0;
  const pupilDy = mode === "thinking" ? -2.2 : mode === "listening" ? -0.8 : 0;
  const pupilScale =
    mode === "listening" ? 1.18 : mode === "alert" ? 0.85 : 1;

  // Whisker spring deflection when speaking or listening.
  const whiskerLift =
    mode === "speaking"
      ? energy * 3.5
      : mode === "listening"
        ? 2.2
        : mode === "happy"
          ? 2.8
          : 0;

  // Mouth geometry derived from real-time viseme + mouthOpen (0..1).
  const mouthRx =
    viseme === "wide"
      ? 11 + mouthOpen * 3
      : viseme === "round"
        ? 6.5 + mouthOpen * 3.5
        : viseme === "open"
          ? 9.5 + mouthOpen * 3.5
          : 6 + mouthOpen * 3;
  const mouthRy =
    viseme === "closed" || mouthOpen < 0.06
      ? 0
      : viseme === "wide"
        ? 2.8 + mouthOpen * 4.2
        : viseme === "round"
          ? 4.5 + mouthOpen * 6.5
          : viseme === "open"
            ? 5.2 + mouthOpen * 7.8
            : 2.2 + mouthOpen * 3.5;

  const auraScale = 1 + energy * 0.09;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label={`Meowstik cat companion (${mode})`}
      className={`select-none overflow-visible ${className}`}
    >
      <defs>
        <radialGradient id={`fur-${uid}`} cx="50%" cy="38%" r="62%">
          <stop offset="0%" stopColor="#334155" />
          <stop offset="68%" stopColor="#1e293b" />
          <stop offset="100%" stopColor="#0f172a" />
        </radialGradient>
        <linearGradient id={`ear-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#fda4af" />
          <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.72" />
        </linearGradient>
        <radialGradient id={`aura-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="55%" stopColor={palette.glow} stopOpacity="0.24" />
          <stop offset="100%" stopColor={palette.glow} stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Ambient state aura */}
      <circle
        cx="60"
        cy="62"
        r="54"
        fill={`url(#aura-${uid})`}
        style={{
          transformOrigin: "60px 62px",
          transform: `scale(${auraScale.toFixed(3)})`,
          transition: "transform 80ms linear",
        }}
      />

      {/* Active state ring */}
      <circle
        cx="60"
        cy="62"
        r="49"
        fill="none"
        stroke={palette.ring}
        strokeWidth={mode === "speaking" ? 2.6 + energy * 2 : 2}
        strokeDasharray={mode === "thinking" ? "10 7" : undefined}
        style={{
          transformOrigin: "60px 62px",
          transition: "stroke 220ms ease, stroke-width 90ms linear",
        }}
      >
        {mode === "thinking" && (
          <animateTransform
            attributeName="transform"
            type="rotate"
            from="0 60 62"
            to="360 60 62"
            dur="6s"
            repeatCount="indefinite"
          />
        )}
      </circle>

      {/* Listening pulse ripple */}
      {mode === "listening" && (
        <circle
          cx="60"
          cy="62"
          r="48"
          fill="none"
          stroke={palette.glow}
          strokeWidth="1.5"
          opacity="0.55"
        >
          <animate
            attributeName="r"
            values="46;57;46"
            dur="1.8s"
            repeatCount="indefinite"
          />
          <animate
            attributeName="opacity"
            values="0.65;0.05;0.65"
            dur="1.8s"
            repeatCount="indefinite"
          />
        </circle>
      )}

      {/* Cat head group */}
      <g
        style={{
          transformOrigin: "60px 66px",
          transform: `rotate(${headRotate}deg)`,
          transition: "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        {/* Left Ear */}
        <g
          style={{
            transformOrigin: "33px 40px",
            transform: `rotate(${leftEarRotate}deg)`,
            transition: "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        >
          <path
            d="M25 50 L20 17 C20 14 24 13 26 15 L48 33 Z"
            fill={`url(#fur-${uid})`}
            stroke="#475569"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path d="M27 44 L24 23 L42 35 Z" fill={`url(#ear-${uid})`} opacity="0.85" />
        </g>

        {/* Right Ear */}
        <g
          style={{
            transformOrigin: "87px 40px",
            transform: `rotate(${rightEarRotate}deg)`,
            transition: "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        >
          <path
            d="M95 50 L100 17 C100 14 96 13 94 15 L72 33 Z"
            fill={`url(#fur-${uid})`}
            stroke="#475569"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path d="M93 44 L96 23 L78 35 Z" fill={`url(#ear-${uid})`} opacity="0.85" />
        </g>

        {/* Main Head Silhouette */}
        <path
          d="M22 65 C22 41 37 28 60 28 C83 28 98 41 98 65 C98 86 83 98 60 98 C37 98 22 86 22 65 Z"
          fill={`url(#fur-${uid})`}
          stroke="#475569"
          strokeWidth="1.8"
        />

        {/* Subtle Forehead Tabby Stripes */}
        <g stroke="#64748b" strokeWidth="2.1" strokeLinecap="round" opacity="0.55">
          <path d="M60 32 L60 40" />
          <path d="M52 34 L54 41" />
          <path d="M68 34 L66 41" />
        </g>

        {/* Soft Cheek Blush */}
        <ellipse
          cx="35"
          cy="73"
          rx="7.2"
          ry="3.8"
          fill={palette.cheek}
          opacity={mode === "happy" || mode === "speaking" ? 0.34 : 0.16}
          style={{ transition: "opacity 220ms ease" }}
        />
        <ellipse
          cx="85"
          cy="73"
          rx="7.2"
          ry="3.8"
          fill={palette.cheek}
          opacity={mode === "happy" || mode === "speaking" ? 0.34 : 0.16}
          style={{ transition: "opacity 220ms ease" }}
        />

        {/* Eyes */}
        {mode === "happy" ? (
          <g stroke={palette.iris} strokeWidth="3.2" strokeLinecap="round" fill="none">
            <path d="M35 60 Q43 51 51 60" />
            <path d="M69 60 Q77 51 85 60" />
          </g>
        ) : isBlinking ? (
          <g stroke="#cbd5e1" strokeWidth="2.8" strokeLinecap="round" fill="none">
            <path d="M35 60 Q43 63 51 60" />
            <path d="M69 60 Q77 63 85 60" />
          </g>
        ) : (
          <g>
            {/* Left Eye */}
            <ellipse cx="43" cy="59" rx="8.6" ry="9.2" fill="#0b1220" />
            <ellipse
              cx={43 + pupilDx * 0.55}
              cy={59 + pupilDy * 0.55}
              rx="6.6"
              ry="7.4"
              fill={palette.iris}
              style={{ transition: "fill 220ms ease" }}
            />
            <ellipse
              cx={43 + pupilDx}
              cy={59 + pupilDy}
              rx={3.1 * pupilScale}
              ry={5.3 * pupilScale}
              fill="#090d16"
            />
            <circle cx={40.4 + pupilDx * 0.4} cy={55.6 + pupilDy * 0.4} r="2.1" fill="#ffffff" />
            <circle cx={45.8 + pupilDx * 0.4} cy={62.2 + pupilDy * 0.4} r="0.9" fill="#ffffff" opacity="0.8" />

            {/* Right Eye */}
            <ellipse cx="77" cy="59" rx="8.6" ry="9.2" fill="#0b1220" />
            <ellipse
              cx={77 + pupilDx * 0.55}
              cy={59 + pupilDy * 0.55}
              rx="6.6"
              ry="7.4"
              fill={palette.iris}
              style={{ transition: "fill 220ms ease" }}
            />
            <ellipse
              cx={77 + pupilDx}
              cy={59 + pupilDy}
              rx={3.1 * pupilScale}
              ry={5.3 * pupilScale}
              fill="#090d16"
            />
            <circle cx={74.4 + pupilDx * 0.4} cy={55.6 + pupilDy * 0.4} r="2.1" fill="#ffffff" />
            <circle cx={79.8 + pupilDx * 0.4} cy={62.2 + pupilDy * 0.4} r="0.9" fill="#ffffff" opacity="0.8" />

            {/* Thoughtful upper eyelids when thinking */}
            {mode === "thinking" && (
              <g fill="#1e293b">
                <path d="M33 50 L53 53 L53 48 L33 48 Z" />
                <path d="M67 53 L87 50 L87 48 L67 48 Z" />
              </g>
            )}
          </g>
        )}

        {/* Nose */}
        <path
          d="M56.2 69.2 C56.2 67.6 63.8 67.6 63.8 69.2 L60 73.6 Z"
          fill="#fda4af"
        />

        {/* Lip-Synced Mouth */}
        {mouthRy > 0.4 ? (
          <g>
            {/* Subtle philtrum line */}
            <line x1="60" y1="73.2" x2="60" y2="75.8" stroke="#cbd5e1" strokeWidth="1.6" strokeLinecap="round" />
            {/* Open mouth cavity */}
            <ellipse
              cx="60"
              cy={77.5 + mouthRy * 0.35}
              rx={mouthRx}
              ry={mouthRy}
              fill="#4c0519"
              stroke="#e2e8f0"
              strokeWidth="1.6"
            />
            {/* Tiny pink tongue peek on wider vowels */}
            {mouthRy > 4.2 && (
              <ellipse
                cx="60"
                cy={79 + mouthRy * 0.72}
                rx={mouthRx * 0.56}
                ry={mouthRy * 0.42}
                fill="#fb7185"
              />
            )}
          </g>
        ) : (
          /* Classic serene ":3" cat smile when silent */
          <path
            d={
              mode === "happy"
                ? "M50 75 Q55 81 60 76 Q65 81 70 75"
                : mode === "alert"
                  ? "M53 79 Q60 76 67 79"
                  : "M51.5 76.5 Q55.8 80.5 60 76.2 Q64.2 80.5 68.5 76.5"
            }
            fill="none"
            stroke="#e2e8f0"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Whiskers */}
        <g
          stroke="#94a3b8"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.82"
        >
          <path d={`M31 69 L12 ${65 - whiskerLift}`} />
          <path d={`M30 74 L10 ${74 - whiskerLift * 0.4}`} />
          <path d={`M32 79 L14 ${83 + whiskerLift * 0.3}`} />

          <path d={`M89 69 L108 ${65 - whiskerLift}`} />
          <path d={`M90 74 L110 ${74 - whiskerLift * 0.4}`} />
          <path d={`M88 79 L106 ${83 + whiskerLift * 0.3}`} />
        </g>

        {/* Collar Bell Tag */}
        <circle
          cx="60"
          cy="99"
          r="4.5"
          fill={palette.glow}
          stroke="#0f172a"
          strokeWidth="1.4"
          style={{ transition: "fill 220ms ease" }}
        />
      </g>
    </svg>
  );
}
