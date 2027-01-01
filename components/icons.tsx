import type { ReactNode, SVGProps } from 'react';

const icon = (children: ReactNode) =>
  function Icon(props: SVGProps<SVGSVGElement>) {
    return (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        {children}
      </svg>
    );
  };

export const MicIcon = icon(<><rect x="9" y="2.5" width="6" height="11.5" rx="3" /><path d="M5 11.5a7 7 0 0 0 14 0M12 18.5v3" /></>);
export const StopIcon = icon(<rect x="6" y="6" width="12" height="12" rx="3" fill="currentColor" stroke="none" />);
export const HangUpIcon = icon(<path d="M3.5 14.6c-.6-.7-.8-1.6-.5-2.5C4.3 8.7 8 7 12 7s7.7 1.7 9 5.1c.3.9.1 1.8-.5 2.5l-1 1.1c-.5.5-1.2.6-1.8.3l-2.6-1.3c-.5-.3-.8-.8-.8-1.4v-1.2a10 10 0 0 0-4.6 0v1.2c0 .6-.3 1.1-.8 1.4l-2.6 1.3c-.6.3-1.3.2-1.8-.3z" fill="currentColor" stroke="none" />);
export const SendIcon = icon(<path d="M12 19V5M6 11l6-6 6 6" />);
export const SettingsIcon = icon(<><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.6" /><circle cx="8" cy="17" r="2.6" /></>);
export const SearchIcon = icon(<><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.3-4.3" /></>);
export const PlusIcon = icon(<path d="M12 5v14M5 12h14" />);
export const CloseIcon = icon(<path d="m6 6 12 12M18 6 6 18" />);
export const CheckIcon = icon(<path d="m5.5 12.5 4.3 4.3L18.5 8" strokeWidth="3" />);
export const TrashIcon = icon(<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10.2 11v5M13.8 11v5" />);
export const TomorrowIcon = icon(<path d="M4 12h12M11.5 7l5 5-5 5M20 5v14" />);
export const TodayIcon = icon(<path d="M20 12H8M12.5 7l-5 5 5 5M4 5v14" />);
export const RepeatIcon = icon(<path d="M4 11V9.5A3.5 3.5 0 0 1 7.5 6H20M17 3l3 3-3 3M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H4M7 21l-3-3 3-3" />);
export const NoteIcon = icon(<path d="M5 6h14M5 11h14M5 16h8" />);
export const ChevronIcon = icon(<path d="m7 10 5 5 5-5" />);
export const DownloadIcon = icon(<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14" />);
