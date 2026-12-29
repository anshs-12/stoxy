import { useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutGrid, Eye, SlidersHorizontal, Briefcase, Search, BarChart3, Mail, BookOpen,
  Activity, HeartPulse, X, Github, Moon, Sun, Lock, PanelLeftClose, PanelLeftOpen,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { Logo } from '../ui/Logo';

type NavItem = { to: string; icon: typeof LayoutGrid; label: string; auth?: boolean };

// Full class strings so Tailwind can see them. Resources hovers in the cookie-banner blue.
const tones = {
  accent: { hover: 'group-hover:text-accent', active: 'bg-accent/10 text-accent', bar: 'bg-accent', icon: 'text-accent' },
  play:   { hover: 'group-hover:text-play',   active: 'bg-play/10 text-play',     bar: 'bg-play',   icon: 'text-play' },
};

const TYPE_MS = 35;

/** On hover the label is "typed" over in colour, one letter at a time, with a caret at the end. */
const TypeText = ({ text, hoverClass, caretClass }: { text: string; hoverClass: string; caretClass: string }) => (
  <>
    <span className="sr-only">{text}</span>
    {text.split('').map((ch, i) => (
      <span key={i} aria-hidden="true" style={{ transitionDelay: `${i * TYPE_MS}ms` }}
            className={`transition-colors duration-0 motion-reduce:!delay-0 ${hoverClass}`}>
        {ch}
      </span>
    ))}
    {hoverClass && (
      <span aria-hidden="true" style={{ transitionDelay: `${text.length * TYPE_MS}ms`, animationDelay: `${text.length * TYPE_MS}ms` }}
            className={`ml-px inline-block h-[1em] w-px align-[-0.1em] opacity-0 transition-opacity duration-0 group-hover:opacity-100 group-hover:animate-pulse motion-reduce:hidden ${caretClass}`} />
    )}
  </>
);

const groups: { title: string; tone: keyof typeof tones; items: NavItem[] }[] = [
  {
    title: 'Markets',
    tone: 'accent',
    items: [
      { to: '/', icon: LayoutGrid, label: 'Dashboard' },
      { to: '/indices', icon: BarChart3, label: 'Indices' },
      { to: '/screener', icon: SlidersHorizontal, label: 'Screener' },
      { to: '/search', icon: Search, label: 'Search' },
    ],
  },
  {
    title: 'Your space',
    tone: 'accent',
    items: [
      { to: '/watchlist', icon: Eye, label: 'Watchlist', auth: true },
      { to: '/portfolio', icon: Briefcase, label: 'Portfolio', auth: true },
    ],
  },
  {
    title: 'Resources',
    tone: 'play',
    items: [
      { to: '/learn', icon: BookOpen, label: 'Learn' },
      { to: '/status', icon: Activity, label: 'Market Status' },
      { to: '/health', icon: HeartPulse, label: 'System Health' },
      { to: '/contact', icon: Mail, label: 'Contact' },
    ],
  },
];

interface SidebarProps {
  /** Mobile drawer open state (below md). */
  isOpen: boolean;
  onClose: () => void;
  /** Desktop icon-rail state (md and up). */
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

export const Sidebar = ({ isOpen, onClose, collapsed, onToggleCollapsed }: SidebarProps) => {
  const { user } = useAuth();
  const { theme, setTheme, isDark } = useTheme();
  const { pathname } = useLocation();

  // Close the drawer whenever the route changes (covers back/forward too).
  useEffect(() => { onClose(); }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  // While the drawer is open: Escape closes it and the page behind doesn't scroll.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [isOpen, onClose]);

  // On desktop the rail hides labels; the mobile drawer always shows them.
  const rail = collapsed ? 'md:hidden' : '';

  return (
    <>
      <div
        aria-hidden
        onClick={onClose}
        className={`fixed inset-0 z-40 bg-black/30 backdrop-blur-sm md:hidden transition-opacity duration-300 ${
          isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />
      <aside
        aria-label="Main navigation"
        className={`fixed md:relative inset-y-0 left-0 z-50 flex flex-col flex-shrink-0 bg-base border-r border-border-light
          w-64 ${collapsed ? 'md:w-16' : 'md:w-56'}
          transition-[transform,width] duration-300 ease-out
          ${isOpen ? 'translate-x-0 shadow-ambient' : '-translate-x-full'} md:translate-x-0 md:shadow-none`}
      >
        {/* Drawer header: mobile only, the top header already carries the brand on desktop. */}
        <div className="md:hidden flex items-center justify-between h-14 px-4 border-b border-border-light">
          <Logo className="text-base" />
          <button onClick={onClose} aria-label="Close menu"
                  className="p-1.5 rounded-md text-muted hover:text-primary hover:bg-neutral transition-colors">
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-4 space-y-5">
          {groups.map((group, gi) => { const tone = tones[group.tone]; return (
            <div key={group.title}>
              <div className={`flex items-center justify-between pl-3 mb-1.5 ${gi === 0 && collapsed ? 'md:justify-center md:pl-0' : ''}`}>
                <p className={`text-[11px] font-mono text-muted tracking-widest uppercase ${rail}`}>{group.title}</p>
                {gi === 0 && (
                  <button
                    onClick={onToggleCollapsed}
                    aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                    title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                    className="hidden md:inline-flex p-1 rounded-md text-muted hover:text-primary hover:bg-neutral transition-colors"
                  >
                    {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
                  </button>
                )}
              </div>
              {collapsed && gi > 0 && <div className="hidden md:block mx-3 mb-2 border-t border-border-light" />}
              <div className="space-y-0.5">
                {group.items.map(({ to, icon: Icon, label, auth }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={to === '/'}
                    title={collapsed ? label : undefined}
                    className={({ isActive }) =>
                      `group relative flex items-center gap-3 rounded-md px-3 py-2.5 text-[14px] font-sans transition-colors ${
                        collapsed ? 'md:justify-center md:px-0' : ''
                      } ${isActive ? `${tone.active} font-medium` : 'text-muted-heavy hover:bg-neutral'}`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && <span className={`absolute left-0 top-1/2 -translate-y-1/2 h-5 w-0.5 rounded-r-full ${tone.bar}`} />}
                        <Icon className={`h-[18px] w-[18px] flex-shrink-0 transition-[color,transform] duration-200 group-hover:scale-110 motion-reduce:group-hover:scale-100 ${isActive ? tone.icon : `text-muted ${tone.hover}`}`} />
                        <span className={`truncate ${rail}`}><TypeText text={label} hoverClass={isActive ? '' : tone.hover} caretClass={tone.bar} /></span>
                        {auth && !user && <Lock className={`ml-auto h-3 w-3 text-muted/60 ${rail}`} />}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ); })}
        </nav>

        <div className="border-t border-border-light px-3 py-3">
          {/* Theme + GitHub live in the header from sm up; here for small phones. */}
          <div className="sm:hidden flex items-center gap-2 px-1 pb-3">
            <button
              onClick={() => setTheme(theme === 'dark' ? 'light' : theme === 'light' ? 'system' : 'dark')}
              className="flex flex-1 items-center gap-2 rounded-md px-2 py-2 text-[12px] text-muted hover:text-primary hover:bg-neutral transition-colors"
            >
              {isDark ? <Sun className="h-4 w-4 text-accent" /> : <Moon className="h-4 w-4" />}
              <span className="capitalize">Theme: {theme}</span>
            </button>
            <a href="https://github.com/anshs-12/stoxy" target="_blank" rel="noopener noreferrer" aria-label="GitHub"
               className="p-2 rounded-md text-muted hover:text-accent hover:bg-neutral transition-colors">
              <Github className="h-4 w-4" />
            </a>
          </div>
          <div className={`flex items-center ${collapsed ? 'md:justify-center' : ''} px-2`}>
            <div className="flex items-center gap-2" title={collapsed ? 'v2.0 · NSE Live' : undefined}>
              <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse" />
              <span className={`text-[9px] font-mono text-muted tracking-wider ${rail}`}>v2.0 · NSE Live</span>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
};
