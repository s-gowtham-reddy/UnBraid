const PATHS = {
  play: <path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none" />,
  pause: <path d="M6 5h4.5v14H6zM13.500 5H18v14h-4.500z" fill="currentColor" stroke="none" />,
  restart: <path d="M6 5v14M19 5.500 9 12l10 6.500z" />,
  loop: <path d="M17 3l3 3-3 3M4 11V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 0 1-3 3H4" />,
  save: <path d="M12 3v12m-5-5 5 5 5-5M4 20h16" />,
  close: <path d="M5 5l14 14M19 5 5 19" />,
  sun: <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0-6v2m0 16v2M2 12h2m16 0h2M4.900 4.900l1.400 1.400m11.400 11.400 1.400 1.400m0-14.200-1.400 1.400M6.300 17.700l-1.400 1.400" />,
  moon: <path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z" />,
  help: <path d="M9 9a3 3 0 1 1 4.500 2.600c-.9.500-1.500 1.200-1.500 2.400m0 4v.1M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z" />,
};

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}

export function Mark() {
  return (
    <svg viewBox="0 0 40 32" width="34" height="27" fill="none" strokeWidth="3.400" strokeLinecap="round" aria-hidden="true">
      <path stroke="var(--vocals)" d="M3 5C18 5 20 27 37 27" />
      <path stroke="var(--drums)" d="M3 12.500C18 12.500 20 19.500 37 19.500" />
      <path stroke="var(--bass)" d="M3 19.500C18 19.500 20 12.500 37 12.500" />
      <path stroke="var(--other)" d="M3 27C18 27 20 5 37 5" />
    </svg>
  );
}
