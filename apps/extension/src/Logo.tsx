export const Logo = ({ size = 28 }: { size?: number }) => (
  <svg className="logo" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
    <rect width="64" height="64" rx="16" fill="#3b5bff" /><rect x="14" y="14" width="26" height="26" rx="6" fill="#fff" />
    <rect x="26" y="26" width="24" height="24" rx="6" fill="#fff" fillOpacity=".55" />
  </svg>
);
