import { useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutGrid, Eye, SlidersHorizontal, Briefcase, Search, BarChart3, Mail, BookOpen,
  Activity, X, Github, Moon, Sun, Lock, PanelLeftClose, PanelLeftOpen,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';

type NavItem = { to: string; icon: typeof LayoutGrid; label: string; auth?: boolean };

const groups: { title: string; items: NavItem[] }[] = [
  {
    title: 'Markets',
    items: [
      { to: '/', icon: LayoutGrid, label: 'Dashboard' },
      { to: '/indices', icon: BarChart3, label: 'Indices' },
      { to: '/screener', icon: SlidersHorizontal, label: 'Screener' },
      { to: '/search', icon: Search, label: 'Search' },
    ],
  },
  {
    title: 'Your space',
    items: [
      { to: '/watchlist', icon: Eye, label: 'Watchlist', auth: true },
      { to: '/portfolio', icon: Briefcase, label: 'Portfolio', auth: true },
    ],
  },
  {
    title: 'Resources',
    items: [
      { to: '/learn', icon: BookOpen, label: 'Learn' },
      { to: '/status', icon: Activity, label: 'Market Status' },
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
          <span className="font-heading font-semibold text-base tracking-tight text-primary">
            Stoxy<span className="text-accent">.</span>
          </span>
          <button onClick={onClose} aria-label="Close menu"
                  className="p-1.5 rounded-md text-muted hover:text-primary hover:bg-neutral transition-colors">
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-4 space-y-5">
          {groups.map((group, gi) => (
            <div key={group.title}>
              <div className={`flex items-center justify-between pl-3 mb-1.5 ${gi === 0 && collapsed ? 'md:justify-center md:pl-0' : ''}`}>
                <p className={`text-[9px] font-mono text-muted tracking-widest uppercase ${rail}`}>{group.title}</p>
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
                      `group relative flex items-center gap-3 rounded-md px-3 py-2.5 text-[13px] font-sans transition-colors ${
                        collapsed ? 'md:justify-center md:px-0' : ''
                      } ${isActive ? 'bg-accent/8 text-accent font-medium' : 'text-muted hover:text-primary hover:bg-neutral'}`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-0.5 rounded-r-full bg-accent" />}
                        <Icon className={`h-4 w-4 flex-shrink-0 ${isActive ? 'text-accent' : 'text-muted group-hover:text-muted-heavy'}`} />
                        <span className={`truncate ${rail}`}>{label}</span>
                        {auth && !user && <Lock className={`ml-auto h-3 w-3 text-muted/60 ${rail}`} />}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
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
