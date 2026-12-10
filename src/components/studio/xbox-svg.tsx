"use client";

import React from "react";
import type { XboxButton } from "@/lib/schema/ciprix-project";

export interface MappedButtonInfo {
  label: string;
  priority?: number;
}

interface CalloutAnchor {
  bx: number;
  by: number;
  lx: number;
  ly: number;
  align: "start" | "end";
}

const CALLOUTS: Record<XboxButton, CalloutAnchor> = {
  leftTrigger: { bx: 245, by: 50, lx: 145, ly: 44, align: "end" },
  rightTrigger: { bx: 515, by: 50, lx: 615, ly: 44, align: "start" },
  leftBumper: { bx: 222, by: 88, lx: 130, ly: 96, align: "end" },
  rightBumper: { bx: 538, by: 88, lx: 630, ly: 96, align: "start" },
  leftStick: { bx: 256, by: 184, lx: 130, ly: 138, align: "end" },
  rightStick: { bx: 446, by: 254, lx: 630, ly: 340, align: "start" },
  povUp: { bx: 314, by: 230, lx: 130, ly: 176, align: "end" },
  povLeft: { bx: 288, by: 256, lx: 130, ly: 224, align: "end" },
  povRight: { bx: 340, by: 256, lx: 130, ly: 272, align: "end" },
  povDown: { bx: 314, by: 282, lx: 130, ly: 320, align: "end" },
  y: { bx: 502, by: 150, lx: 630, ly: 150, align: "start" },
  b: { bx: 538, by: 186, lx: 630, ly: 196, align: "start" },
  a: { bx: 502, by: 222, lx: 630, ly: 244, align: "start" },
  x: { bx: 466, by: 186, lx: 630, ly: 292, align: "start" },
  back: { bx: 334, by: 182, lx: 275, ly: 404, align: "end" },
  start: { bx: 426, by: 182, lx: 485, ly: 404, align: "start" },
};

const SHELL =
  "M 380 104 C 344 104 318 92 278 92 C 226 92 190 104 172 128 C 150 164 138 240 134 300 C 130 346 140 380 170 386 C 200 390 218 350 240 322 C 256 302 272 296 296 296 C 340 290 420 290 464 296 C 488 296 504 302 520 322 C 542 350 560 390 590 386 C 620 380 630 346 626 300 C 622 240 610 164 588 128 C 570 104 534 92 482 92 C 444 92 416 104 380 104 Z";

const FACE: Record<"a" | "b" | "x" | "y", { cx: number; cy: number; color: string; letter: string }> = {
  y: { cx: 502, cy: 150, color: "#fbbf24", letter: "Y" },
  x: { cx: 466, cy: 186, color: "#60a5fa", letter: "X" },
  b: { cx: 538, cy: 186, color: "#f87171", letter: "B" },
  a: { cx: 502, cy: 222, color: "#4ade80", letter: "A" },
};

const CSS = `
.xb-btn{cursor:pointer;outline:none;transition:filter .2s ease,transform .2s ease;transform-box:fill-box;transform-origin:center}
.xb-btn *{transition:fill .2s ease,stroke .2s ease,stroke-width .2s ease}
.xb-mapped{filter:drop-shadow(0 0 3px var(--color-accent-bright));animation:xbPulse 2.8s ease-in-out infinite}
.xb-hot{filter:drop-shadow(0 0 7px var(--color-accent-bright)) drop-shadow(0 0 14px var(--color-accent-border));animation:none}
.xb-btn:focus-visible{filter:drop-shadow(0 0 6px var(--color-accent-fg))}
.xb-btn:focus-visible .xb-focus{stroke:var(--color-accent-fg);stroke-width:2}
.xb-guide{animation:xbPulse 3.4s ease-in-out infinite}
@keyframes xbPulse{0%,100%{filter:drop-shadow(0 0 1.5px var(--color-accent-bright))}50%{filter:drop-shadow(0 0 6px var(--color-accent-bright))}}
@media (prefers-reduced-motion:reduce){.xb-mapped,.xb-guide{animation:none}}
`;

const BTN_LABELS: Record<XboxButton, string> = {
  leftTrigger: "Left trigger (LT)",
  rightTrigger: "Right trigger (RT)",
  leftBumper: "Left bumper (LB)",
  rightBumper: "Right bumper (RB)",
  leftStick: "Left stick (press)",
  rightStick: "Right stick (press)",
  povUp: "D-pad up",
  povDown: "D-pad down",
  povLeft: "D-pad left",
  povRight: "D-pad right",
  y: "Y button",
  x: "X button",
  b: "B button",
  a: "A button",
  back: "View button",
  start: "Menu button",
};

export function XboxControllerSvg({
  mappedButtons,
  selectedButton,
  hoveredButton,
  onSelectButton,
  onHoverButton,
  svgRef,
}: {
  mappedButtons: Map<XboxButton, MappedButtonInfo>;
  selectedButton: XboxButton;
  hoveredButton: XboxButton | null;
  onSelectButton: (button: XboxButton) => void;
  onHoverButton: (button: XboxButton | null) => void;
  svgRef?: React.RefObject<SVGSVGElement | null>;
}) {
  const vis = (btn: XboxButton, idleStroke = "#555c6b") => {
    const hot = selectedButton === btn || hoveredButton === btn;
    const mapped = mappedButtons.has(btn);
    return {
      fill: hot ? "url(#xb-btnHot)" : mapped ? "url(#xb-btnMapped)" : "url(#xb-btnIdle)",
      stroke: hot
        ? "var(--color-accent-bright)"
        : mapped
          ? "var(--color-accent-border)"
          : idleStroke,
      strokeWidth: selectedButton === btn ? 2 : hot ? 1.8 : 1.3,
    };
  };

  const btnG = (btn: XboxButton, children: React.ReactNode) => {
    const hot = selectedButton === btn || hoveredButton === btn;
    const mapped = mappedButtons.has(btn);
    return (
      <g
        key={btn}
        role="button"
        tabIndex={0}
        aria-label={BTN_LABELS[btn]}
        aria-pressed={selectedButton === btn}
        onClick={() => onSelectButton(btn)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelectButton(btn);
          }
        }}
        onMouseEnter={() => onHoverButton(btn)}
        onMouseLeave={() => onHoverButton(null)}
        onFocus={() => onHoverButton(btn)}
        onBlur={() => onHoverButton(null)}
        className={`xb-btn ${hot ? "xb-hot" : mapped ? "xb-mapped" : ""}`}
      >
        <title>{BTN_LABELS[btn]}</title>
        {children}
      </g>
    );
  };

  const stick = (btn: "leftStick" | "rightStick", cx: number, cy: number, label: string) =>
    btnG(btn, <>
      <circle cx={cx} cy={cy} r="35" fill="url(#xb-well)" stroke="#05080e" strokeWidth="1.5" />
      <circle cx={cx} cy={cy} r="30" fill="url(#xb-stickRing)" stroke="#2a3753" strokeWidth="1" />
      <circle cx={cx} cy={cy} r="27" fill="none" stroke="#000" strokeWidth="6" strokeDasharray="1.3 2" opacity="0.85" />
      <circle cx={cx} cy={cy} r="29.5" fill="none" stroke="#fff" strokeOpacity="0.12" strokeWidth="0.8" />
      <circle cx={cx} cy={cy} r="22" className="xb-focus" {...vis(btn)} />
      <g pointerEvents="none">
        <circle cx={cx} cy={cy} r="16" fill="none" stroke="#000" strokeOpacity="0.35" strokeWidth="1" />
        <circle cx={cx} cy={cy} r="12.5" fill="none" stroke="#fff" strokeOpacity="0.1" strokeWidth="1" strokeDasharray="1 1.6" />
        <circle cx={cx} cy={cy} r="19" fill="none" stroke="#fff" strokeOpacity="0.08" strokeWidth="1" />
        <ellipse cx={cx - 5} cy={cy - 9} rx="10" ry="5" fill="url(#xb-spec)" opacity="1.4" transform={`rotate(-25 ${cx - 5} ${cy - 9})`} />
        <text x={cx} y={cy + 3.5} textAnchor="middle" fill="#cbd5e1" fillOpacity="0.8" fontSize="11" fontWeight="700" fontFamily="system-ui,sans-serif">
          {label}
        </text>
      </g>
    </>);

  const pad = (btn: XboxButton, d: string, tri: string) =>
    btnG(btn, <>
      <path d={d} className="xb-focus" strokeLinejoin="round" {...vis(btn)} />
      <polygon points={tri} fill="#cbd5e1" fillOpacity="0.8" pointerEvents="none" />
    </>);

  return (
    <svg
      ref={svgRef}
      viewBox="-30 20 820 400"
      className="w-full max-w-[860px] select-none"
      role="group"
      aria-label="Xbox controller"
    >
      <style>{CSS}</style>
      <defs>
        <radialGradient id="ambientHalo" cx="50%" cy="48%" r="48%">
          <stop offset="0%" stopColor="#1a3a68" stopOpacity="0.55" />
          <stop offset="60%" stopColor="#142c4f" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#0b0f17" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="xb-shell" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#5a606d" />
          <stop offset="35%" stopColor="#262930" />
          <stop offset="100%" stopColor="#07080a" />
        </linearGradient>
        <linearGradient id="xb-top" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#323640" />
          <stop offset="45%" stopColor="#17191f" />
          <stop offset="100%" stopColor="#0a0b0e" />
        </linearGradient>
        <linearGradient id="xb-edge" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f2f6ff" stopOpacity="0.95" />
          <stop offset="40%" stopColor="#9fb4d8" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#9fb4d8" stopOpacity="0.28" />
        </linearGradient>
        <linearGradient id="xb-bar" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#4b505c" />
          <stop offset="100%" stopColor="#14161b" />
        </linearGradient>
        <linearGradient id="xb-trig" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2b3a5c" />
          <stop offset="100%" stopColor="#0f1727" />
        </linearGradient>
        <linearGradient id="xb-btnIdle" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#434958" />
          <stop offset="100%" stopColor="#14161c" />
        </linearGradient>
        <linearGradient id="xb-btnMapped" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#25477c" />
          <stop offset="100%" stopColor="#10244a" />
        </linearGradient>
        <linearGradient id="xb-btnHot" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3a78d0" />
          <stop offset="100%" stopColor="#173a72" />
        </linearGradient>
        <radialGradient id="xb-well" cx="50%" cy="50%" r="50%">
          <stop offset="70%" stopColor="#03050a" />
          <stop offset="100%" stopColor="#0d1424" />
        </radialGradient>
        <radialGradient id="xb-stickRing" cx="40%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#3a4968" />
          <stop offset="100%" stopColor="#0e1525" />
        </radialGradient>
        <radialGradient id="xb-spec" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.4" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="xb-dish" cx="40%" cy="32%" r="75%">
          <stop offset="0%" stopColor="#1c2740" />
          <stop offset="100%" stopColor="#05080f" />
        </radialGradient>
        <radialGradient id="xb-guideGlass" cx="50%" cy="30%" r="75%">
          <stop offset="0%" stopColor="#4d7cc4" />
          <stop offset="55%" stopColor="#14284a" />
          <stop offset="100%" stopColor="#070d1a" />
        </radialGradient>
        <linearGradient id="xb-gloss" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <pattern id="xb-dots" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <circle cx="2.5" cy="2.5" r="1.2" fill="#000" fillOpacity="0.8" />
          <circle cx="2.5" cy="1.8" r="0.5" fill="#9fb6e0" fillOpacity="0.18" />
        </pattern>
        <linearGradient id="xb-fadeL" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#fff" />
          <stop offset="100%" stopColor="#000" />
        </linearGradient>
        <linearGradient id="xb-fadeR" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#000" />
          <stop offset="100%" stopColor="#fff" />
        </linearGradient>
        <mask id="xb-gripMask">
          <rect x="130" y="210" width="150" height="180" fill="url(#xb-fadeL)" />
          <rect x="480" y="210" width="150" height="180" fill="url(#xb-fadeR)" />
        </mask>
        <clipPath id="xb-shellClip">
          <path d={SHELL} />
        </clipPath>
        <filter id="xb-shadow" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="10" stdDeviation="9" floodColor="#000" floodOpacity="0.65" />
        </filter>
        <filter id="xb-blur2" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
        <linearGradient id="xb-spec2" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.3" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <filter id="xb-blur" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
      </defs>

      <ellipse cx="380" cy="228" rx="300" ry="180" fill="url(#ambientHalo)" />
      <ellipse cx="380" cy="392" rx="230" ry="14" fill="#000" opacity="0.5" filter="url(#xb-blur)" />

      {/* Triggers (behind) */}
      {btnG("leftTrigger", <>
        <path d="M 200 90 C 202 50 238 28 282 34 L 292 90 Z" className="xb-focus" {...vis("leftTrigger")} />
        <g fill="none" stroke="#000" strokeOpacity="0.5" strokeWidth="1.4" pointerEvents="none"><path d="M 214 78 C 218 56 244 44 276 46" /><path d="M 220 84 C 226 64 248 54 278 56" /><path d="M 208 72 C 212 50 240 38 278 38" /></g>
        <text x="252" y="70" textAnchor="middle" fill="#dbeafe" fontSize="12" fontWeight="700" fontFamily="system-ui,sans-serif" pointerEvents="none">LT</text>
      </>)}
      {btnG("rightTrigger", <>
        <path d="M 560 90 C 558 50 522 28 478 34 L 468 90 Z" className="xb-focus" {...vis("rightTrigger")} />
        <g fill="none" stroke="#000" strokeOpacity="0.5" strokeWidth="1.4" pointerEvents="none"><path d="M 546 78 C 542 56 516 44 484 46" /><path d="M 540 84 C 534 64 512 54 482 56" /><path d="M 552 72 C 548 50 520 38 482 38" /></g>
        <text x="508" y="70" textAnchor="middle" fill="#dbeafe" fontSize="12" fontWeight="700" fontFamily="system-ui,sans-serif" pointerEvents="none">RT</text>
      </>)}

      {/* Shell */}
      <g filter="url(#xb-shadow)">
        <path d={SHELL} fill="url(#xb-shell)" stroke="#0a0f1a" strokeWidth="2" />
      </g>
      <g pointerEvents="none">
        <g clipPath="url(#xb-shellClip)">
          <rect x="130" y="210" width="500" height="180" fill="url(#xb-dots)" mask="url(#xb-gripMask)" />
        </g>
        <path
          d={SHELL}
          fill="url(#xb-top)"
          transform="translate(380 238) scale(0.955) translate(-380 -238)"
          opacity="0.92"
        />
        <g clipPath="url(#xb-shellClip)">
          <ellipse cx="380" cy="118" rx="200" ry="40" fill="url(#xb-spec2)" />
          <ellipse cx="256" cy="190" rx="40" ry="40" fill="#000" opacity="0.5" filter="url(#xb-blur2)" />
          <ellipse cx="446" cy="260" rx="40" ry="40" fill="#000" opacity="0.5" filter="url(#xb-blur2)" />
          <ellipse cx="314" cy="260" rx="38" ry="38" fill="#000" opacity="0.5" filter="url(#xb-blur2)" />
          <ellipse cx="502" cy="186" rx="52" ry="52" fill="#000" opacity="0.45" filter="url(#xb-blur2)" />
        </g>
        <path d={SHELL} fill="none" stroke="url(#xb-edge)" strokeWidth="1.8" />
        <path d="M 190 126 C 222 106 254 104 288 104 C 330 104 348 110 380 110 C 412 110 430 104 472 104 C 506 104 538 106 570 126" fill="none" stroke="#fff" strokeOpacity="0.12" strokeWidth="1" />
        <path d="M 166 190 C 154 240 148 300 150 348" fill="none" stroke="#fff" strokeOpacity="0.08" strokeWidth="2" strokeLinecap="round" />
        <path d="M 594 190 C 606 240 612 300 610 348" fill="none" stroke="#fff" strokeOpacity="0.08" strokeWidth="2" strokeLinecap="round" />
      </g>

      {/* Bumpers */}
      {btnG("leftBumper", <>
        <path d="M 172 114 C 186 82 232 68 290 74 L 296 98 C 246 92 204 102 182 124 Z" className="xb-focus" {...vis("leftBumper")} />
        <path d="M 186 104 C 206 86 240 80 282 82" fill="none" stroke="#fff" strokeOpacity="0.22" strokeWidth="1.4" strokeLinecap="round" pointerEvents="none" />
        <text x="236" y="98" textAnchor="middle" fill="#f8fafc" fontSize="12" fontWeight="700" fontFamily="system-ui,sans-serif" pointerEvents="none">LB</text>
      </>)}
      {btnG("rightBumper", <>
        <path d="M 588 114 C 574 82 528 68 470 74 L 464 98 C 514 92 556 102 578 124 Z" className="xb-focus" {...vis("rightBumper")} />
        <path d="M 574 104 C 554 86 520 80 478 82" fill="none" stroke="#fff" strokeOpacity="0.22" strokeWidth="1.4" strokeLinecap="round" pointerEvents="none" />
        <text x="524" y="98" textAnchor="middle" fill="#f8fafc" fontSize="12" fontWeight="700" fontFamily="system-ui,sans-serif" pointerEvents="none">RB</text>
      </>)}

      {/* Guide button */}
      <g pointerEvents="none" className="xb-guide">
        <circle cx="380" cy="140" r="23" fill="#04060a" stroke="#4a505e" strokeWidth="1.2" />
        <circle cx="380" cy="140" r="21" fill="none" stroke="var(--color-accent-bright)" strokeWidth="1.6" strokeOpacity="0.85" />
        <circle cx="380" cy="140" r="17" fill="url(#xb-guideGlass)" />
        <ellipse cx="380" cy="132" rx="12" ry="6.5" fill="url(#xb-gloss)" opacity="0.6" />
        <path d="M 372 132 Q 380 140 388 148 M 388 132 Q 380 140 372 148" fill="none" stroke="#f4f8ff" strokeWidth="3.2" strokeLinecap="round" />
      </g>

      {/* Share */}
      <g pointerEvents="none">
        <rect x="372" y="198" width="16" height="8" rx="4" fill="url(#xb-btnIdle)" stroke="#3a4a68" strokeWidth="1" />
        <path d="M 380 204.5 V 199.5 M 378 201.2 L 380 199 L 382 201.2" fill="none" stroke="#cbd5e1" strokeOpacity="0.8" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
      </g>

      {/* View / Menu */}
      {btnG("back", <>
        <rect x="322" y="174" width="24" height="16" rx="8" className="xb-focus" {...vis("back")} />
        <g pointerEvents="none" fill="none" stroke="#cbd5e1" strokeWidth="1.2">
          <rect x="328.5" y="177" width="7.5" height="6.5" rx="1" />
          <rect x="331.5" y="180" width="7.5" height="6.5" rx="1" fill="#0b111c" />
        </g>
      </>)}
      {btnG("start", <>
        <rect x="414" y="174" width="24" height="16" rx="8" className="xb-focus" {...vis("start")} />
        <g pointerEvents="none" stroke="#cbd5e1" strokeWidth="1.5" strokeLinecap="round">
          <line x1="420.5" y1="178" x2="431.5" y2="178" />
          <line x1="420.5" y1="182" x2="431.5" y2="182" />
          <line x1="420.5" y1="186" x2="431.5" y2="186" />
        </g>
      </>)}

      {/* Sticks */}
      {stick("leftStick", 256, 184, "L")}
      {stick("rightStick", 446, 254, "R")}

      {/* D-pad */}
      <g>
        <path d="M 305 228 H 323 V 247 H 344 V 265 H 323 V 284 H 305 V 265 H 284 V 247 H 305 Z" fill="#030406" stroke="#030406" strokeWidth="7" strokeLinejoin="round" />
        {pad("povUp", "M 305 247 V 234 Q 305 228 311 228 H 317 Q 323 228 323 234 V 247 Z", "314,232 309.5,239 318.5,239")}
        {pad("povDown", "M 305 265 V 278 Q 305 284 311 284 H 317 Q 323 284 323 278 V 265 Z", "314,280 309.5,273 318.5,273")}
        {pad("povLeft", "M 305 247 H 290 Q 284 247 284 253 V 259 Q 284 265 290 265 H 305 Z", "288,256 295,251.5 295,260.5")}
        {pad("povRight", "M 323 247 H 338 Q 344 247 344 253 V 259 Q 344 265 338 265 H 323 Z", "340,256 333,251.5 333,260.5")}
        <g pointerEvents="none">
          <rect x="305" y="247" width="18" height="18" fill="url(#xb-btnIdle)" stroke="#555c6b" strokeWidth="1.2" />
          <circle cx="314" cy="256" r="6.5" fill="url(#xb-dish)" stroke="#000" strokeOpacity="0.7" strokeWidth="1" />
          <path d="M 305 228.5 H 323 M 284.5 247 V 265 M 343.5 247 V 265 M 305 283.5 H 323" stroke="#fff" strokeOpacity="0.18" strokeWidth="1" />
        </g>
      </g>

      {/* Face buttons */}
      {(Object.keys(FACE) as Array<keyof typeof FACE>).map((k) => {
        const f = FACE[k];
        return (
          btnG(k, <>
            <circle cx={f.cx} cy={f.cy} r="22" fill="#030406" stroke="#2a2d35" strokeWidth="1" />
            <circle cx={f.cx} cy={f.cy} r="19" className="xb-focus" {...vis(k, f.color + "aa")} />
            <ellipse cx={f.cx} cy={f.cy - 10} rx="12" ry="6" fill="url(#xb-gloss)" opacity="0.5" pointerEvents="none" />
            <text x={f.cx} y={f.cy + 7.2} textAnchor="middle" fill="#000" fillOpacity="0.7" fontSize="18" fontWeight="800" fontFamily="system-ui,sans-serif" pointerEvents="none">{f.letter}</text>
            <text x={f.cx} y={f.cy + 6} textAnchor="middle" fill={f.color} fontSize="18" fontWeight="800" fontFamily="system-ui,sans-serif" pointerEvents="none">
              {f.letter}
            </text>
          </>)
        );
      })}

      {/* Callouts */}
      {Array.from(mappedButtons.entries()).map(([btn, info]) => {
        const anchor = CALLOUTS[btn];
        const isHighlighted = selectedButton === btn || hoveredButton === btn;
        const midX = anchor.align === "end" ? anchor.lx + 24 : anchor.lx - 24;
        const fullText = info.priority ? `#${info.priority} ${info.label}` : info.label;
        // shortcut: truncate to keep pills inside the viewBox; full text lives in <title>
        const pillText = fullText.length > 16 ? `${fullText.slice(0, 15)}…` : fullText;
        const pillW = Math.max(80, pillText.length * 8 + 20);
        const pillX = anchor.align === "end" ? anchor.lx - pillW : anchor.lx;
        const lineC = isHighlighted ? "var(--color-accent-bright)" : "var(--color-accent-border)";

        return (
          <g
            key={btn}
            onClick={() => onSelectButton(btn)}
            onMouseEnter={() => onHoverButton(btn)}
            onMouseLeave={() => onHoverButton(null)}
            className="cursor-pointer"
            style={{ filter: isHighlighted ? "drop-shadow(0 0 5px var(--color-accent-bright))" : undefined, transition: "filter .2s" }}
          >
            <title>{fullText}</title>
            <path
              d={`M ${anchor.bx} ${anchor.by} L ${midX} ${anchor.ly} L ${anchor.lx} ${anchor.ly}`}
              fill="none"
              stroke={lineC}
              strokeOpacity={isHighlighted ? 1 : 0.7}
              strokeWidth={isHighlighted ? 1.8 : 1.2}
              strokeLinejoin="round"
            />
            <circle cx={anchor.bx} cy={anchor.by} r={isHighlighted ? 4 : 3} fill="var(--color-accent-fg)" stroke="var(--color-void)" strokeWidth="1" />
            <rect
              x={pillX}
              y={anchor.ly - 13}
              width={pillW}
              height={26}
              rx={13}
              fill={isHighlighted ? "var(--color-accent)" : "var(--color-surface)"}
              stroke={lineC}
              strokeWidth={isHighlighted ? 1.6 : 1.1}
              style={{ transition: "fill .2s, stroke .2s" }}
            />
            <text
              x={pillX + pillW / 2}
              y={anchor.ly + 4.5}
              textAnchor="middle"
              fill="var(--color-fg)"
              fontSize="13"
              fontWeight="600"
              fontFamily="monospace"
            >
              {pillText}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
