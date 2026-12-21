export default function AureonLogo({ className = "w-8 h-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" fill="none" xmlns="http://w3.org" className={className} aria-hidden="true">
      <rect width="36" height="36" rx="9" fill="#002868" />
      <rect x="0.75" y="0.75" width="34.5" height="34.5" rx="8.25" stroke="#8AB6FF" strokeOpacity="0.35" strokeWidth="1.5" />
      <path d="M18 7.5L27.5 27.5H23.2L18 16.2L12.8 27.5H8.5L18 7.5Z" fill="#FFFFFF" />
      <path d="M14.2 22.5H21.8L20.3 25.5H15.7L14.2 22.5Z" fill="#BF0A30" />
    </svg>
  );
}
