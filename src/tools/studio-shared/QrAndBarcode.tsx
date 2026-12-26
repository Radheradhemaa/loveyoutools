import { useEffect, useRef } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import JsBarcode from 'jsbarcode';

export function QrBadge({
  value,
  size = 64,
  fgColor = '#0f172a',
  bgColor = '#ffffff',
}: {
  value: string;
  size?: number;
  fgColor?: string;
  bgColor?: string;
}) {
  const safeVal = value.trim() || 'https://loveyoutools.in';
  return (
    <QRCodeSVG
      value={safeVal}
      size={size}
      level="M"
      fgColor={fgColor}
      bgColor={bgColor}
      includeMargin={false}
    />
  );
}

export function BarcodeBadge({
  value,
  height = 32,
  lineColor = '#0f172a',
  background = '#ffffff',
  displayValue = true,
  fontSize = 10,
  width = 1.4,
}: {
  value: string;
  height?: number;
  lineColor?: string;
  background?: string;
  displayValue?: boolean;
  fontSize?: number;
  width?: number;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const safeVal = value.trim() || 'LYT-2025-001';

  useEffect(() => {
    if (!svgRef.current) return;
    try {
      JsBarcode(svgRef.current, safeVal, {
        format: 'CODE128',
        lineColor,
        background,
        height,
        width,
        displayValue,
        fontSize,
        margin: 2,
      });
    } catch {
      // Ignore invalid barcode characters gracefully
    }
  }, [safeVal, height, lineColor, background, displayValue, fontSize, width]);

  return <svg ref={svgRef} className="max-w-full h-auto" aria-label={`Barcode ${safeVal}`} />;
}
