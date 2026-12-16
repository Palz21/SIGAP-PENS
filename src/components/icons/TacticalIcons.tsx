import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function BaseSvg({ size = 18, children, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function RadarSignalIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4.5" />
      <line x1="12" y1="12" x2="18.2" y2="5.8" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </BaseSvg>
  );
}

export function ThermometerIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <path d="M10 4h4v10.2a4 4 0 1 1-4 0V4z" />
      <line x1="12" y1="10" x2="12" y2="17" />
    </BaseSvg>
  );
}

export function HumidityDropIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <path d="M12 3L6.5 11.2a6.5 6.5 0 1 0 11 0L12 3z" />
      <line x1="9.5" y1="15.5" x2="14.5" y2="12" />
    </BaseSvg>
  );
}

export function SunLuxIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <circle cx="12" cy="12" r="4" />
      <line x1="12" y1="2" x2="12" y2="5" />
      <line x1="12" y1="19" x2="12" y2="22" />
      <line x1="2" y1="12" x2="5" y2="12" />
      <line x1="19" y1="12" x2="22" y2="12" />
      <line x1="4.9" y1="4.9" x2="7.1" y2="7.1" />
      <line x1="16.9" y1="16.9" x2="19.1" y2="19.1" />
      <line x1="19.1" y1="4.9" x2="16.9" y2="7.1" />
      <line x1="7.1" y1="16.9" x2="4.9" y2="19.1" />
    </BaseSvg>
  );
}

export function RainGaugeIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <path d="M5 14h14a3.5 3.5 0 0 0 .5-6.95A5.5 5.5 0 0 0 8.6 6.2 4 4 0 0 0 5 14z" />
      <line x1="8" y1="17" x2="7" y2="21" />
      <line x1="12.5" y1="17" x2="11.5" y2="21" />
      <line x1="17" y1="17" x2="16" y2="21" />
    </BaseSvg>
  );
}

export function TrafficDensityIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <rect x="3" y="6" width="8" height="5" />
      <rect x="13" y="13" width="8" height="5" />
      <line x1="12" y1="3" x2="12" y2="21" strokeDasharray="3 3" />
    </BaseSvg>
  );
}

export function SpeedGaugeIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <path d="M4 17a8 8 0 1 1 16 0" />
      <line x1="12" y1="17" x2="16.8" y2="11.2" />
      <line x1="4" y1="17" x2="20" y2="17" />
    </BaseSvg>
  );
}

export function BuzzerHornIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <polygon points="4,9 9,9 15,5 15,19 9,15 4,15" />
      <path d="M18.5 8.5a5 5 0 0 1 0 7" />
      <path d="M20.8 6a8.5 8.5 0 0 1 0 12" />
    </BaseSvg>
  );
}

export function CameraLensIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <rect x="2.5" y="6.5" width="14" height="11" />
      <polygon points="16.5,10 21.5,7.5 21.5,16.5 16.5,14" />
      <circle cx="9.5" cy="12" r="2.2" />
    </BaseSvg>
  );
}

export function DownloadDataIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <line x1="12" y1="3" x2="12" y2="15" />
      <polyline points="7,10.5 12,15.5 17,10.5" />
      <polyline points="4,17 4,20 20,20 20,17" />
    </BaseSvg>
  );
}

export function MapCorridorIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <polygon points="3,6 9,3.5 15,6 21,3.5 21,18 15,20.5 9,18 3,20.5" />
      <line x1="9" y1="3.5" x2="9" y2="18" />
      <line x1="15" y1="6" x2="15" y2="20.5" />
    </BaseSvg>
  );
}

export function SlidersControlIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <line x1="4" y1="6" x2="20" y2="6" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <line x1="4" y1="18" x2="20" y2="18" />
      <rect x="7" y="4" width="4" height="4" fill="currentColor" />
      <rect x="13" y="10" width="4" height="4" fill="currentColor" />
      <rect x="8" y="16" width="4" height="4" fill="currentColor" />
    </BaseSvg>
  );
}

export function DaySunIcon(props: IconProps) {
  return <SunLuxIcon {...props} />;
}

export function NightMoonIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z" />
    </BaseSvg>
  );
}

export function PauseStreamIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <rect x="6" y="5" width="4" height="14" />
      <rect x="14" y="5" width="4" height="14" />
    </BaseSvg>
  );
}

export function PlayStreamIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <polygon points="6,4.5 19.5,12 6,19.5" />
    </BaseSvg>
  );
}

export function CheckShieldIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <path d="M12 3l7.5 3v6c0 4.5-3.2 7.8-7.5 9-4.3-1.2-7.5-4.5-7.5-9V6L12 3z" />
      <polyline points="8.5,12 11,14.5 15.8,9.5" />
    </BaseSvg>
  );
}

export function WarningDiamondIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <polygon points="12,3 21,12 12,21 3,12" />
      <line x1="12" y1="8.5" x2="12" y2="12.5" />
      <circle cx="12" cy="15.8" r="0.9" fill="currentColor" stroke="none" />
    </BaseSvg>
  );
}

export function AlertTriangleIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <polygon points="12,3.5 21.5,19.5 2.5,19.5" />
      <line x1="12" y1="9.5" x2="12" y2="14" />
      <circle cx="12" cy="17" r="0.9" fill="currentColor" stroke="none" />
    </BaseSvg>
  );
}

export function CriticalOctagonIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <polygon points="8,3 16,3 21,8 21,16 16,21 8,21 3,16 3,8" />
      <line x1="12" y1="7.5" x2="12" y2="13.5" />
      <circle cx="12" cy="16.8" r="1" fill="currentColor" stroke="none" />
    </BaseSvg>
  );
}

export function NodeHealthIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <polyline points="2.5,12 6.5,12 9,6 13,18 15.5,12 21.5,12" />
    </BaseSvg>
  );
}

export function LogListIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <line x1="8" y1="6" x2="20" y2="6" />
      <line x1="8" y1="12" x2="20" y2="12" />
      <line x1="8" y1="18" x2="20" y2="18" />
      <rect x="3.5" y="5" width="2" height="2" fill="currentColor" />
      <rect x="3.5" y="11" width="2" height="2" fill="currentColor" />
      <rect x="3.5" y="17" width="2" height="2" fill="currentColor" />
    </BaseSvg>
  );
}

export function LockKeyholeIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <rect x="5" y="10.5" width="14" height="10" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
      <circle cx="12" cy="15" r="1.1" fill="currentColor" stroke="none" />
      <line x1="12" y1="16" x2="12" y2="18" />
    </BaseSvg>
  );
}

export function OperatorKeyIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <circle cx="8.5" cy="12" r="4" />
      <line x1="12.5" y1="12" x2="20.5" y2="12" />
      <line x1="17" y1="12" x2="17" y2="15.5" />
      <line x1="20" y1="12" x2="20" y2="16.5" />
    </BaseSvg>
  );
}

export function CompassNorthIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <circle cx="12" cy="12" r="9" />
      <polygon points="12,5 14.8,12 12,11 9.2,12" fill="currentColor" stroke="none" />
      <polygon points="12,19 14.5,12.5 12,13.5 9.5,12.5" />
    </BaseSvg>
  );
}

export function LayersStackIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <polygon points="12,3 21,8 12,13 3,8" />
      <polyline points="3,12.5 12,17.5 21,12.5" />
      <polyline points="3,16.5 12,21.5 21,16.5" />
    </BaseSvg>
  );
}

export function Cube3dIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5" />
      <polyline points="4,7.5 12,12 20,7.5" />
      <line x1="12" y1="12" x2="12" y2="21" />
    </BaseSvg>
  );
}

export function ExpandFrameIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <polyline points="15,4 20,4 20,9" />
      <polyline points="9,20 4,20 4,15" />
      <line x1="20" y1="4" x2="14" y2="10" />
      <line x1="4" y1="20" x2="10" y2="14" />
    </BaseSvg>
  );
}

export function ShrinkFrameIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <polyline points="4,14 10,14 10,20" />
      <polyline points="20,10 14,10 14,4" />
      <line x1="14" y1="10" x2="20" y2="4" />
      <line x1="4" y1="20" x2="10" y2="14" />
    </BaseSvg>
  );
}

export function LocateCrosshairIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <line x1="12" y1="2" x2="12" y2="5.5" />
      <line x1="12" y1="18.5" x2="12" y2="22" />
      <line x1="2" y1="12" x2="5.5" y2="12" />
      <line x1="18.5" y1="12" x2="22" y2="12" />
    </BaseSvg>
  );
}

export function SearchLensIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <line x1="15.5" y1="15.5" x2="21" y2="21" />
    </BaseSvg>
  );
}

export function PlusZoomIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </BaseSvg>
  );
}

export function MinusZoomIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <line x1="5" y1="12" x2="19" y2="12" />
    </BaseSvg>
  );
}

export function CloudSunIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <circle cx="8.5" cy="8.5" r="3" />
      <line x1="8.5" y1="2.5" x2="8.5" y2="4" />
      <line x1="3" y1="8.5" x2="4.5" y2="8.5" />
      <line x1="4.7" y1="4.7" x2="5.8" y2="5.8" />
      <path d="M8 18.5h10.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6-1 3.5 3.5 0 0 0-1.2 8z" />
    </BaseSvg>
  );
}

export function CloudOvercastIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <path d="M5.5 18h13a4 4 0 0 0 .5-7.95A5.5 5.5 0 0 0 8.4 8.5 4.2 4.2 0 0 0 5.5 18z" />
    </BaseSvg>
  );
}

export function FogMistIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <path d="M5.5 12h13a3.5 3.5 0 0 0 .4-6.95A5 5 0 0 0 9.1 4.2 3.8 3.8 0 0 0 5.5 12z" />
      <line x1="4" y1="15.5" x2="20" y2="15.5" />
      <line x1="6" y1="19" x2="18" y2="19" />
    </BaseSvg>
  );
}

export function WindGustIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <path d="M3 9h11.5a2.5 2.5 0 1 0-2.5-2.5" />
      <path d="M3 13h15.5a2.5 2.5 0 1 1-2.5 2.5" />
      <line x1="3" y1="17" x2="10.5" y2="17" />
    </BaseSvg>
  );
}

export function StormBoltIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <path d="M5 13h14a3.5 3.5 0 0 0 .4-6.95A5.2 5.2 0 0 0 8.9 5.3 3.8 3.8 0 0 0 5 13z" />
      <polyline points="12.5,13 9.5,17.5 13,17.5 11,21.5" />
    </BaseSvg>
  );
}

export function RefreshCwIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <path d="M20 11a8 8 0 1 0-2.2 5.5" />
      <polyline points="20,5.5 20,11 14.5,11" />
    </BaseSvg>
  );
}

export function UnknownStatusIcon(props: IconProps) {
  return (
    <BaseSvg {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 0 1 4.8.8c0 1.6-2.3 2-2.3 3.4" />
      <circle cx="12" cy="17" r="0.9" fill="currentColor" stroke="none" />
    </BaseSvg>
  );
}
