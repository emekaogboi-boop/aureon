/** The AUREON mark is a pair of rising ribbons, with a cyan crossbar. */
export default function AureonLogo({
  className = "w-8 h-8",
  size = 64,
}: { className?: string; size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="15" fill="#091B2C" />
      <rect x="1" y="1" width="62" height="62" rx="14" stroke="#2A6174" strokeWidth="2" />
      <path d="M11 48 28 13H36L19.5 48H11Z" fill="#E3EBF5" />
      <path d="M30 13H37L53 48H44L30 19V13Z" fill="#00C8E8" />
      <path d="M24 36H39L42.3 43H20.7L24 36Z" fill="#00C8E8" />
    </svg>
  );
}
