/**
 * The app's few utility icons — thin strokes, drawn to sit beside mono labels.
 * Primary nav is labels only by design (docs/UI-THEME.md); icons are for the
 * quiet secondary links and tool buttons.
 */
const PATHS = {
  target: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1",
  swap: "M4 8h15l-4-4M20 16H5l4 4",
  moon: "M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z",
  list: "M4 6h16M4 12h16M4 18h10",
  plus: "M12 5v14M5 12h14",
  left: "M15 6l-6 6 6 6",
  right: "M9 6l6 6-6 6",
  calendar: "M3.5 5h17v15.5h-17zM3.5 10h17M8 3v4M16 3v4",
  dots: "M5 12h.01M12 12h.01M19 12h.01",
  camera: "M14.5 4h-5L7 7H3v13h18V7h-4zM12 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  barcode: "M3 5v14M8 5v14M12 5v14M17 5v14M21 5v14",
  label: "M5 3h14v18H5zM8 7h8M8 11h8M8 15h5",
  bolt: "M13 3L5 13h6l-1 8 8-10h-6z",
  stack: "M4 7h16M4 12h16M4 17h16",
  pen: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  check: "M5 12l5 5 9-10",
  x: "M6 6l12 12M18 6L6 18",
  down: "M6 9l6 6 6-6",
  sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21",
} as const;

export type IconName = keyof typeof PATHS;

export default function Icon({
  name,
  className = "h-4 w-4",
  strokeWidth = 1.6,
}: {
  name: IconName;
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "dots" ? 3 : strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
