import type { ReactNode } from 'react';

const line = (children: ReactNode, fill = 'none') => () => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" fill={fill} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
export const FeedIcon = line(<><rect x="6" y="3" width="12" height="18" rx="2.5" /><path d="m10.5 9 4 3-4 3z" fill="currentColor" /></>);
export const GridIcon = line(<><rect x="4" y="4" width="7" height="9" rx="1.5" /><rect x="13" y="4" width="7" height="5" rx="1.5" /><rect x="4" y="15" width="7" height="5" rx="1.5" /><rect x="13" y="11" width="7" height="9" rx="1.5" /></>);
export const MemoryIcon = line(<><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M8 3v4M16 3v4" /><path d="M12 17.2c-2-1.3-3-2.2-3-3.3a1.5 1.5 0 0 1 3-.4 1.5 1.5 0 0 1 3 .4c0 1.1-1 2-3 3.3z" fill="currentColor" stroke="none" /></>);
export const MoreIcon = line(<><circle cx="5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="19" cy="12" r="1.4" /></>, 'currentColor');
export const HeartIcon = line(<path d="M12 20.5C6 16.4 3 13.2 3 9.4A4.9 4.9 0 0 1 12 6.6a4.9 4.9 0 0 1 9 2.8c0 3.8-3 7-9 11.1z" />, 'currentColor');
export const ShareIcon = line(<path d="M12 15V4m0 0L8 8m4-4 4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />);
export const SoundIcon = line(<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />);
export const MuteIcon = line(<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5m0-5-5 5" />);
export const PlayIcon = line(<path d="M8 5.5v13l11-6.5z" />, 'currentColor');
export const BackIcon = line(<path d="m15 5-7 7 7 7" />);
export const SearchIcon = line(<><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>);
export const LockIcon = line(<><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>);
