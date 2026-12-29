import type { ReactNode } from 'react';
import {
  applyTextCase,
  STAMP_VIEWBOX,
  type BorderStyle,
  type StampConfig,
  type StampIcon,
  type StampShape,
  type StampTextLayer,
} from './types';

function polygonPoints(cx: number, cy: number, rx: number, ry: number, sides: number, rotDeg = 0): string {
  const pts: string[] = [];
  for (let i = 0; i < sides; i++) {
    const angle = ((rotDeg + (i * 360) / sides) * Math.PI) / 180;
    pts.push(`${(cx + rx * Math.cos(angle)).toFixed(2)},${(cy + ry * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(' ');
}

function starburstPath(
  cx: number,
  cy: number,
  outerR: number,
  points: number,
  depth: number
): string {
  const total = Math.max(12, Math.min(48, Math.round(points))) * 2;
  const innerR = Math.max(20, outerR - Math.max(2, depth));
  const coords: string[] = [];
  for (let i = 0; i < total; i++) {
    const angle = (-Math.PI / 2) + (i * Math.PI * 2) / total;
    const r = i % 2 === 0 ? outerR : innerR;
    coords.push(`${(cx + r * Math.cos(angle)).toFixed(2)},${(cy + r * Math.sin(angle)).toFixed(2)}`);
  }
  return `M ${coords.join(' L ')} Z`;
}

export function renderStampIcon(icon: StampIcon, x: number, y: number, color: string, size = 18, rotDeg = 0): ReactNode {
  if (icon === 'none') return null;
  const tf = `translate(${x},${y}) rotate(${rotDeg}) scale(${size / 24})`;
  switch (icon) {
    case 'star':
      return (
        <polygon
          transform={tf}
          points="0,-10 2.9,-3.2 10,-3.2 4.2,1.2 6.4,8.2 0,4 -6.4,8.2 -4.2,1.2 -10,-3.2 -2.9,-3.2"
          fill={color}
        />
      );
    case 'check':
      return (
        <path
          transform={tf}
          d="M-8,0 L-2,6 L9,-6"
          fill="none"
          stroke={color}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'shield':
      return (
        <path
          transform={tf}
          d="M0,-10 L8,-6 V1 C8,6 4,9 0,11 C-4,9 -8,6 -8,1 V-6 Z"
          fill="none"
          stroke={color}
          strokeWidth="2.4"
        />
      );
    case 'crown':
      return <path transform={tf} d="M-9,6 L-10,-5 L-4,0 L0,-7 L4,0 L10,-5 L9,6 Z" fill={color} />;
    case 'globe':
      return (
        <g transform={tf} fill="none" stroke={color} strokeWidth="2">
          <circle cx="0" cy="0" r="9" />
          <ellipse cx="0" cy="0" rx="4.2" ry="9" />
          <line x1="-9" y1="0" x2="9" y2="0" />
        </g>
      );
    case 'diamond':
      return <polygon transform={tf} points="0,-10 9,0 0,10 -9,0" fill={color} />;
    case 'award':
      return (
        <g transform={tf} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="0" cy="-3" r="6" />
          <path d="M-4,2 L-6,10 L0,7 L6,10 L4,2" />
        </g>
      );
    case 'leaf':
      return (
        <path
          transform={tf}
          d="M-8,8 C-8,-2 -2,-9 9,-9 C9,2 2,9 -8,8 Z M-7,7 L4,-4"
          fill="none"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
        />
      );
    case 'bolt':
      return <polygon transform={tf} points="2,-10 -8,1 -1,1 -3,10 8,-1 1,-1" fill={color} />;
    default:
      return (
        <g transform={`translate(${x},${y}) rotate(${rotDeg})`} fill={color}>
          <circle cx="-10" cy="0" r="2.6" />
          <circle cx="0" cy="0" r="2.6" />
          <circle cx="10" cy="0" r="2.6" />
        </g>
      );
  }
}

function renderShapeStroke(
  shape: StampShape,
  cx: number,
  cy: number,
  vbW: number,
  vbH: number,
  inset: number,
  cornerRadius: number,
  scallopCount: number,
  scallopDepth: number,
  color: string,
  strokeWidth: number,
  dashArray?: string,
  lineCap: 'butt' | 'round' = 'butt'
): ReactNode {
  const common = {
    fill: 'none',
    stroke: color,
    strokeWidth,
    strokeDasharray: dashArray,
    strokeLinecap: lineCap,
  };

  if (shape === 'circle') {
    const r = Math.max(20, vbW / 2 - 26 - inset);
    return <circle cx={cx} cy={cy} r={r} {...common} />;
  }
  if (shape === 'starburst') {
    if (inset === 0) {
      const r = Math.max(20, vbW / 2 - 22);
      return <path d={starburstPath(cx, cy, r, scallopCount, scallopDepth)} {...common} strokeLinejoin="round" />;
    }
    const r = Math.max(20, vbW / 2 - 22 - scallopDepth - inset);
    return <circle cx={cx} cy={cy} r={r} {...common} />;
  }
  if (shape === 'hexagon') {
    const r = Math.max(20, vbW / 2 - 26 - inset);
    return <polygon points={polygonPoints(cx, cy, r, r, 6, -30)} {...common} strokeLinejoin="round" />;
  }
  if (shape === 'octagon') {
    const r = Math.max(20, vbW / 2 - 26 - inset);
    return <polygon points={polygonPoints(cx, cy, r, r, 8, 22.5)} {...common} strokeLinejoin="round" />;
  }
  if (shape === 'oval') {
    const rx = Math.max(20, vbW / 2 - 24 - inset);
    const ry = Math.max(20, vbH / 2 - 22 - inset);
    return <ellipse cx={cx} cy={cy} rx={rx} ry={ry} {...common} />;
  }
  if (shape === 'badge') {
    const padX = 20 + inset;
    const padY = 20 + inset;
    const w = Math.max(20, vbW - padX * 2);
    const h = Math.max(20, vbH - padY * 2);
    return <rect x={padX} y={padY} width={w} height={h} rx={h / 2} {...common} />;
  }
  // rect or square
  const pad = (shape === 'square' ? 26 : 18) + inset;
  const rx = Math.max(0, cornerRadius - inset * 0.4);
  return <rect x={pad} y={pad} width={Math.max(20, vbW - pad * 2)} height={Math.max(20, vbH - pad * 2)} rx={rx} {...common} />;
}

export function renderStampBorders(cfg: StampConfig, vbW: number, vbH: number): ReactNode {
  const cx = vbW / 2;
  const cy = vbH / 2;
  const color = cfg.inkColor;
  const style: BorderStyle = cfg.borderStyle;
  const t = cfg.borderThickness;
  const innerT = cfg.innerBorderThickness;
  const gap = cfg.innerBorderGap;
  const dash = style === 'dashed' ? `${Math.max(6, t * 2.6)} ${Math.max(4, t * 1.6)}` : style === 'dotted' ? `0.1 ${Math.max(5, t * 2.2)}` : undefined;
  const cap = style === 'dotted' ? 'round' : 'butt';

  const rings: ReactNode[] = [];

  if (style === 'thick-thin') {
    rings.push(renderShapeStroke(cfg.shape, cx, cy, vbW, vbH, 0, cfg.cornerRadius, cfg.scallopCount, cfg.scallopDepth, color, Math.max(2.5, t * 1.25)));
    rings.push(renderShapeStroke(cfg.shape, cx, cy, vbW, vbH, gap, cfg.cornerRadius, cfg.scallopCount, cfg.scallopDepth, color, Math.max(1, innerT * 0.75)));
  } else if (style === 'thin-thick') {
    rings.push(renderShapeStroke(cfg.shape, cx, cy, vbW, vbH, 0, cfg.cornerRadius, cfg.scallopCount, cfg.scallopDepth, color, Math.max(1.2, innerT * 0.85)));
    rings.push(renderShapeStroke(cfg.shape, cx, cy, vbW, vbH, gap, cfg.cornerRadius, cfg.scallopCount, cfg.scallopDepth, color, Math.max(2.5, t * 1.15)));
  } else if (style === 'triple') {
    rings.push(renderShapeStroke(cfg.shape, cx, cy, vbW, vbH, 0, cfg.cornerRadius, cfg.scallopCount, cfg.scallopDepth, color, t));
    rings.push(renderShapeStroke(cfg.shape, cx, cy, vbW, vbH, gap * 0.55, cfg.cornerRadius, cfg.scallopCount, cfg.scallopDepth, color, Math.max(1, innerT * 0.7)));
    rings.push(renderShapeStroke(cfg.shape, cx, cy, vbW, vbH, gap * 1.15, cfg.cornerRadius, cfg.scallopCount, cfg.scallopDepth, color, Math.max(1.2, innerT)));
  } else if (style === 'double') {
    rings.push(renderShapeStroke(cfg.shape, cx, cy, vbW, vbH, 0, cfg.cornerRadius, cfg.scallopCount, cfg.scallopDepth, color, t));
    rings.push(renderShapeStroke(cfg.shape, cx, cy, vbW, vbH, gap, cfg.cornerRadius, cfg.scallopCount, cfg.scallopDepth, color, innerT));
  } else {
    rings.push(renderShapeStroke(cfg.shape, cx, cy, vbW, vbH, 0, cfg.cornerRadius, cfg.scallopCount, cfg.scallopDepth, color, t, dash, cap));
  }

  return (
    <>
      {rings.map((node, i) => (
        <g key={i}>{node}</g>
      ))}
      {cfg.showCenterRing && (
        cfg.shape === 'oval' ? (
          <ellipse
            cx={cx}
            cy={cy}
            rx={Math.max(40, cfg.centerRingRadius * 1.18)}
            ry={Math.max(24, cfg.centerRingRadius * 0.6)}
            fill="none"
            stroke={color}
            strokeWidth={cfg.centerRingThickness}
          />
        ) : (
          <circle
            cx={cx}
            cy={cy}
            r={Math.max(24, cfg.centerRingRadius)}
            fill="none"
            stroke={color}
            strokeWidth={cfg.centerRingThickness}
          />
        )
      )}
    </>
  );
}

export function renderStampDividers(cfg: StampConfig, vbW: number, vbH: number): ReactNode {
  if (!cfg.showDividers || cfg.dividerStyle === 'none') return null;
  const cx = vbW / 2;
  const cy = vbH / 2;
  const halfLen = (vbW * (cfg.dividerWidthPct / 100)) / 2;
  const x1 = cx - halfLen;
  const x2 = cx + halfLen;
  const dash = cfg.dividerStyle === 'dashed' ? `${Math.max(5, cfg.dividerThickness * 2.5)} ${Math.max(3, cfg.dividerThickness * 1.6)}` : undefined;
  const color = cfg.inkColor;

  const drawRule = (yOff: number, key: string) => {
    const y = cy + yOff;
    if (cfg.dividerStyle === 'double') {
      return (
        <g key={key}>
          <line x1={x1} y1={y - 2} x2={x2} y2={y - 2} stroke={color} strokeWidth={Math.max(1, cfg.dividerThickness * 0.65)} />
          <line x1={x1} y1={y + 2} x2={x2} y2={y + 2} stroke={color} strokeWidth={Math.max(1, cfg.dividerThickness * 0.65)} />
        </g>
      );
    }
    return <line key={key} x1={x1} y1={y} x2={x2} y2={y} stroke={color} strokeWidth={cfg.dividerThickness} strokeDasharray={dash} />;
  };

  return (
    <>
      {drawRule(cfg.dividerYTop, 'top-div')}
      {drawRule(cfg.dividerYBottom, 'bot-div')}
    </>
  );
}

function getArcPath(cx: number, cy: number, rx: number, ry: number, flip: boolean): string {
  const safeRx = Math.max(20, rx);
  const safeRy = Math.max(20, ry);
  // Use full circle/ellipse arc starting from bottom (when top) or top (when flipped bottom)
  // so text can rotate smoothly through any arcAngleDeg without clipping at ±90°.
  if (!flip) {
    // Clockwise from bottom -> left -> top -> right -> bottom (50% = top dead center)
    return `M ${cx},${cy + safeRy} A ${safeRx},${safeRy} 0 1,1 ${cx - 0.01},${cy + safeRy}`;
  }
  // Counter-clockwise from top -> left -> bottom -> right -> top (50% = bottom dead center, upright)
  return `M ${cx},${cy - safeRy} A ${safeRx},${safeRy} 0 1,0 ${cx - 0.01},${cy - safeRy}`;
}

export function renderStampFilters(cfg: StampConfig): ReactNode {
  const hexToRgb = (hex: string): [number, number, number] => {
    const clean = hex.replace('#', '');
    if (clean.length !== 6) return [0.12, 0.25, 0.69];
    return [
      parseInt(clean.slice(0, 2), 16) / 255,
      parseInt(clean.slice(2, 4), 16) / 255,
      parseInt(clean.slice(4, 6), 16) / 255,
    ];
  };

  const buildInkTintFilter = (id: string, colorHex: string, removeWhiteBg: boolean) => {
    const [r, g, b] = hexToRgb(colorHex);
    // Maps dark ink pixels to target stamp ink color; optionally turns near-white paper transparent
    const matrix = removeWhiteBg
      ? `0 0 0 0 ${r.toFixed(3)}  0 0 0 0 ${g.toFixed(3)}  0 0 0 0 ${b.toFixed(3)}  -0.45 -0.45 -0.45 1.15 0`
      : `0 0 0 0 ${r.toFixed(3)}  0 0 0 0 ${g.toFixed(3)}  0 0 0 0 ${b.toFixed(3)}  0 0 0 1 0`;
    return (
      <filter id={id} colorInterpolationFilters="sRGB">
        <feColorMatrix type="matrix" values={matrix} />
      </filter>
    );
  };

  const distressScale = (cfg.distressIntensity / 100) * 3.8;
  const logoColor = cfg.logo.color || (cfg.useAccentColor ? cfg.accentColor : cfg.inkColor);
  const signColor = cfg.signature.color || cfg.inkColor;

  return (
    <defs>
      <filter id="lyt-ink-distress" x="-12%" y="-12%" width="124%" height="124%">
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.78"
          numOctaves="2"
          seed={cfg.distressSeed}
          result="noise"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="noise"
          scale={distressScale.toFixed(2)}
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>
      {buildInkTintFilter('lyt-tint-logo', logoColor, cfg.logo.removeWhiteBg)}
      {buildInkTintFilter('lyt-tint-signature', signColor, cfg.signature.removeWhiteBg)}
    </defs>
  );
}

export function renderStampLayer(
  layer: StampTextLayer,
  cfg: StampConfig,
  cx: number,
  cy: number,
  interactiveProps?: {
    onPointerDown?: (e: React.PointerEvent) => void;
    cursor?: string;
  }
): ReactNode {
  if (!layer.visible) return null;
  const content = applyTextCase(layer.text, layer.textCase);
  if (!content.trim()) return null;

  const fill = layer.color || (cfg.useAccentColor && (layer.id === 'center' || layer.id === 'date') ? cfg.accentColor : cfg.inkColor);
  const scaleFactor = layer.scaleX / 100;

  if (layer.curveMode === 'curved') {
    const pathId = `lyt-arc-${layer.id}`;
    const rx = layer.arcRadius;
    const ry = layer.arcRadiusY > 0 ? layer.arcRadiusY : layer.arcRadius;
    const d = getArcPath(cx + layer.x, cy + layer.y, rx, ry, layer.arcFlip);
    const rot = layer.arcAngleDeg + layer.rotation;
    return (
      <g
        key={layer.id}
        transform={rot !== 0 ? `rotate(${rot} ${cx + layer.x} ${cy + layer.y})` : undefined}
        onPointerDown={interactiveProps?.onPointerDown}
        style={interactiveProps?.cursor ? { cursor: interactiveProps.cursor } : undefined}
      >
        <defs>
          <path id={pathId} d={d} fill="none" />
        </defs>
        <text
          fill={fill}
          fontFamily={layer.fontFamily}
          fontSize={layer.fontSize}
          fontWeight={layer.fontWeight}
          fontStyle={layer.italic ? 'italic' : 'normal'}
          letterSpacing={layer.letterSpacing}
          dominantBaseline="central"
        >
          <textPath href={`#${pathId}`} startOffset="50%" textAnchor="middle">
            {content.replace(/\n+/g, ' ')}
          </textPath>
        </text>
      </g>
    );
  }

  // Straight / multi-line text with independent X/Y, rotation, stretch X, and alignment
  const lines = content.split('\n');
  const px = cx + layer.x;
  const py = cy + layer.y;
  const lineStep = layer.fontSize * layer.lineHeight;
  const startY = -((lines.length - 1) * lineStep) / 2;

  return (
    <g
      key={layer.id}
      transform={`translate(${px},${py}) rotate(${layer.rotation}) scale(${scaleFactor},1)`}
      onPointerDown={interactiveProps?.onPointerDown}
      style={interactiveProps?.cursor ? { cursor: interactiveProps.cursor } : undefined}
    >
      <text
        x={0}
        y={0}
        textAnchor={layer.align}
        fill={fill}
        fontFamily={layer.fontFamily}
        fontSize={layer.fontSize}
        fontWeight={layer.fontWeight}
        fontStyle={layer.italic ? 'italic' : 'normal'}
        letterSpacing={layer.letterSpacing}
        dominantBaseline="central"
      >
        {lines.map((line, idx) => (
          <tspan key={idx} x={0} y={startY + idx * lineStep}>
            {line || ' '}
          </tspan>
        ))}
      </text>
    </g>
  );
}

export function renderStampOrnaments(
  cfg: StampConfig,
  cx: number,
  cy: number,
  interactiveProps?: {
    onPointerDown?: (e: React.PointerEvent) => void;
    cursor?: string;
  }
): ReactNode {
  const o = cfg.ornaments;
  if (!o.visible || o.icon === 'none') return null;
  const color = o.color || (cfg.useAccentColor ? cfg.accentColor : cfg.inkColor);
  const bx = cx + o.offsetX;
  const by = cy + o.offsetY;

  return (
    <g
      onPointerDown={interactiveProps?.onPointerDown}
      style={interactiveProps?.cursor ? { cursor: interactiveProps.cursor } : undefined}
    >
      {o.mode === 'single' && renderStampIcon(o.icon, bx, by, color, o.size, o.rotation)}
      {o.mode === 'pair' && (
        <>
          {renderStampIcon(o.icon, bx - o.radiusX, by - o.radiusY, color, o.size, o.rotation)}
          {renderStampIcon(o.icon, bx + o.radiusX, by + o.radiusY, color, o.size, o.rotation)}
        </>
      )}
      {o.mode === 'four' && (
        <>
          {renderStampIcon(o.icon, bx - o.radiusX, by, color, o.size, o.rotation)}
          {renderStampIcon(o.icon, bx + o.radiusX, by, color, o.size, o.rotation)}
          {renderStampIcon(o.icon, bx, by - (o.radiusY || o.radiusX * 0.55), color, o.size, o.rotation)}
          {renderStampIcon(o.icon, bx, by + (o.radiusY || o.radiusX * 0.55), color, o.size, o.rotation)}
        </>
      )}
    </g>
  );
}

export function renderStampArtwork(
  cfg: StampConfig,
  options?: {
    onSelectDrag?: (id: string, e: React.PointerEvent) => void;
    isInteractive?: boolean;
  }
): ReactNode {
  const { w: vbW, h: vbH } = STAMP_VIEWBOX[cfg.shape];
  const cx = vbW / 2;
  const cy = vbH / 2;
  const filterAttr = cfg.inkTexture && cfg.distressIntensity > 0 ? 'url(#lyt-ink-distress)' : undefined;
  const interactive = Boolean(options?.isInteractive && options?.onSelectDrag);

  return (
    <g
      opacity={cfg.inkOpacity}
      transform={cfg.stampRotation !== 0 ? `rotate(${cfg.stampRotation} ${cx} ${cy})` : undefined}
      filter={filterAttr}
    >
      {renderStampBorders(cfg, vbW, vbH)}
      {renderStampDividers(cfg, vbW, vbH)}

      {renderStampOrnaments(
        cfg,
        cx,
        cy,
        interactive
          ? {
              onPointerDown: (e) => options?.onSelectDrag?.('ornaments', e),
              cursor: 'move',
            }
          : undefined
      )}

      {cfg.logo.visible && cfg.logo.url && (
        <g
          transform={`translate(${cx + cfg.logo.x},${cy + cfg.logo.y}) rotate(${cfg.logo.rotation})`}
          onPointerDown={interactive ? (e) => options?.onSelectDrag?.('logo', e) : undefined}
          style={interactive ? { cursor: 'move' } : undefined}
        >
          <image
            href={cfg.logo.url}
            x={-cfg.logo.size / 2}
            y={-cfg.logo.size / 2}
            width={cfg.logo.size}
            height={cfg.logo.size}
            preserveAspectRatio="xMidYMid meet"
            opacity={cfg.logo.opacity}
            filter={cfg.logo.tintWithInk ? 'url(#lyt-tint-logo)' : undefined}
          />
        </g>
      )}

      {cfg.signature.visible && cfg.signature.url && (
        <g
          transform={`translate(${cx + cfg.signature.x},${cy + cfg.signature.y}) rotate(${cfg.signature.rotation})`}
          onPointerDown={interactive ? (e) => options?.onSelectDrag?.('signature', e) : undefined}
          style={interactive ? { cursor: 'move' } : undefined}
        >
          <image
            href={cfg.signature.url}
            x={-cfg.signature.size / 2}
            y={-cfg.signature.size * 0.22}
            width={cfg.signature.size}
            height={cfg.signature.size * 0.44}
            preserveAspectRatio="xMidYMid meet"
            opacity={cfg.signature.opacity}
            filter={cfg.signature.tintWithInk ? 'url(#lyt-tint-signature)' : undefined}
          />
        </g>
      )}

      {cfg.layers.map((layer) =>
        renderStampLayer(
          layer,
          cfg,
          cx,
          cy,
          interactive
            ? {
                onPointerDown: (e) => options?.onSelectDrag?.(layer.id, e),
                cursor: layer.curveMode === 'curved' ? 'grab' : 'move',
              }
            : undefined
        )
      )}
    </g>
  );
}
