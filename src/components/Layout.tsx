import {
  BarChart3,
  Bell,
  CalendarDays,
  Camera,
  CheckSquare,
  ChevronDown,
  FilePlus2,
  FolderKanban,
  HelpCircle,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Search,
  Settings,
  User,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ActionItem, AppPage, Clarification, DateFormatPreference } from '../types/meeting';
import { formatDisplayDate, toLocalIsoDate } from '../utils/formatters';
import { Button, Tooltip } from './ui/DesignSystem';

interface LayoutProps {
  currentPage: AppPage;
  pageTitle: string;
  dateFormat: DateFormatPreference;
  avatarUrl: string;
  isCustomAvatar: boolean;
  unresolvedClarifications: Clarification[];
  overdueTasks: ActionItem[];
  globalSearchQuery: string;
  onGlobalSearchChange: (q: string) => void;
  onUploadAvatarFile: (file: File) => Promise<void>;
  onResetAvatar: () => void;
  onNavigate: (page: AppPage, options?: { meetingId?: number; tab?: string }) => void;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  id: AppPage;
  label: string;
  icon: typeof LayoutDashboard;
  accentClass: string;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, accentClass: 'text-cyan-400' },
  { id: 'new-meeting', label: 'New Meeting', icon: FilePlus2, accentClass: 'text-violet-400' },
  { id: 'meetings', label: 'All Meetings', icon: FolderKanban, accentClass: 'text-sky-400' },
  { id: 'action-items', label: 'Action Items', icon: CheckSquare, accentClass: 'text-emerald-400' },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays, accentClass: 'text-amber-400' },
  { id: 'analytics', label: 'Analytics', icon: BarChart3, accentClass: 'text-fuchsia-400' },
  { id: 'settings', label: 'Settings', icon: Settings, accentClass: 'text-slate-300' },
];

function MeetMindLogoMark() {
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 drop-shadow-sm"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="meetmind-brand-grad" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4F46E5" />
          <stop offset="55%" stopColor="#7C3AED" />
          <stop offset="100%" stopColor="#06B6D4" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="url(#meetmind-brand-grad)" />
      <rect x="0.5" y="0.5" width="31" height="31" rx="7.5" stroke="white" strokeOpacity="0.2" />
      <path
        d="M8 21.5V10.5L13 16L18 10.5V21.5"
        stroke="white"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M21.5 15L23.5 17L27 12.5"
        stroke="#A5F3FC"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Layout({
  currentPage,
  pageTitle,
  dateFormat,
  avatarUrl,
  isCustomAvatar,
  unresolvedClarifications,
  overdueTasks,
  globalSearchQuery,
  onGlobalSearchChange,
  onUploadAvatarFile,
  onResetAvatar,
  onNavigate,
  children,
}: LayoutProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const todayIso = toLocalIsoDate();
  const notificationCount = unresolvedClarifications.length + overdueTasks.length;

  useEffect(() => {
    setAvatarError(false);
  }, [avatarUrl]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleNavClick = (page: AppPage) => {
    setMobileMenuOpen(false);
    setProfileMenuOpen(false);
    onNavigate(page);
  };

  const renderUserAvatar = (sizeClass = 'h-8 w-8', ringClass = 'ring-indigo-500/40') =>
    !avatarError ? (
      <img
        src={avatarUrl}
        alt="Gowtham C N"
        referrerPolicy="no-referrer"
        onError={() => setAvatarError(true)}
        className={`${sizeClass} rounded-full object-cover object-top ring-2 ${ringClass} shrink-0`}
      />
    ) : (
      <div
        className={`${sizeClass} rounded-full bg-gradient-to-br from-indigo-500 to-cyan-500 text-white text-xs font-semibold flex items-center justify-center shrink-0`}
      >
        GC
      </div>
    );

  return (
    <div className="min-h-screen tech-grid-canvas text-slate-900 flex">
      {/* Midnight Technical Desktop Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 bg-[#0B1120] border-r border-slate-800/90 z-30 transition-all duration-200 ${
          sidebarCollapsed ? 'lg:w-[72px]' : 'lg:w-64'
        }`}
      >
        {/* Subtle Top Spectral Hairline */}
        <div className="h-[3px] w-full spectrum-bar shrink-0" aria-hidden="true" />

        {/* Brand Header */}
        <div
          className={`flex h-[61px] items-center border-b border-slate-800/90 ${
            sidebarCollapsed ? 'justify-center px-3' : 'justify-between px-4'
          }`}
        >
          <button
            type="button"
            onClick={() => handleNavClick('dashboard')}
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            <MeetMindLogoMark />
            {!sidebarCollapsed && (
              <span className="font-display text-[17px] font-bold tracking-tight text-white whitespace-nowrap">
                MeetMind AI
              </span>
            )}
          </button>

          {!sidebarCollapsed && (
            <Tooltip label="Collapse sidebar" side="right">
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
                aria-label="Collapse sidebar"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </Tooltip>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-2.5 py-4 space-y-1 overflow-y-auto" aria-label="Primary navigation">
          {sidebarCollapsed && (
            <div className="mb-2 flex justify-center">
              <Tooltip label="Expand sidebar" side="right">
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed(false)}
                  className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
                  aria-label="Expand sidebar"
                >
                  <PanelLeftOpen className="h-4 w-4" />
                </button>
              </Tooltip>
            </div>
          )}

          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              currentPage === item.id || (currentPage === 'meeting-detail' && item.id === 'meetings');

            const buttonEl = (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center ${
                  sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'
                } gap-3 rounded-lg py-2.5 text-sm transition-all whitespace-nowrap ${
                  active
                    ? 'bg-gradient-to-r from-indigo-500/25 via-violet-500/15 to-cyan-500/10 text-white font-semibold ring-1 ring-inset ring-indigo-400/35 shadow-sm'
                    : 'text-slate-300 font-medium hover:bg-slate-800/75 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`h-4 w-4 shrink-0 transition-colors ${
                      active ? item.accentClass : 'text-slate-400'
                    }`}
                  />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!sidebarCollapsed &&
                  item.id === 'action-items' &&
                  unresolvedClarifications.length > 0 && (
                    <span className="font-mono text-[11px] tabular-nums font-semibold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/30">
                      {unresolvedClarifications.length}
                    </span>
                  )}
              </button>
            );

            return sidebarCollapsed ? (
              <Tooltip key={item.id} label={item.label} side="right">
                {buttonEl}
              </Tooltip>
            ) : (
              buttonEl
            );
          })}
        </nav>

        {/* Bottom User Profile Section */}
        <div className="border-t border-slate-800/90 p-3">
          <button
            type="button"
            onClick={() => handleNavClick('settings')}
            className={`w-full flex items-center ${
              sidebarCollapsed ? 'justify-center' : 'gap-3 px-2.5'
            } rounded-lg py-2 bg-slate-900/80 border border-slate-800 hover:border-indigo-500/40 hover:bg-slate-800/80 transition-colors text-left`}
            aria-label="Open developer profile and settings"
          >
            {renderUserAvatar()}
            {!sidebarCollapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-white truncate">Gowtham C N</p>
                <p className="text-[11px] text-slate-400 truncate">Student Project Developer</p>
              </div>
            )}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[82vw] bg-[#0B1120] h-full flex flex-col border-r border-slate-800 z-10">
            <div className="h-[3px] w-full spectrum-bar shrink-0" aria-hidden="true" />
            <div className="flex h-[61px] items-center justify-between px-4 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <MeetMindLogoMark />
                <span className="font-display text-lg font-bold text-white">MeetMind AI</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active =
                  currentPage === item.id ||
                  (currentPage === 'meeting-detail' && item.id === 'meetings');
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-gradient-to-r from-indigo-500/25 via-violet-500/15 to-transparent text-white font-semibold ring-1 ring-inset ring-indigo-400/35'
                        : 'text-slate-300 font-medium hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${active ? item.accentClass : 'text-slate-400'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-slate-800 p-3">
              <button
                type="button"
                onClick={() => handleNavClick('settings')}
                className="w-full flex items-center gap-3 rounded-lg px-2.5 py-2 bg-slate-900 border border-slate-800 text-left"
              >
                {renderUserAvatar()}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">Gowtham C N</p>
                  <p className="text-[11px] text-slate-400 truncate">Student Project Developer</p>
                </div>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${
          sidebarCollapsed ? 'lg:pl-[72px]' : 'lg:pl-64'
        }`}
      >
        {/* Top Bar */}
        <header className="sticky top-0 z-20 bg-white/90 backdrop-blur-md border-b border-slate-200/90">
          <div className="h-[3px] w-full spectrum-bar" aria-hidden="true" />
          <div className="h-[61px] px-4 sm:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <h1 className="font-display text-base sm:text-lg font-bold text-slate-900 truncate">
                {pageTitle}
              </h1>
            </div>

            <div className="flex items-center gap-3 sm:gap-4 shrink-0">
              {/* Search Box */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (currentPage !== 'meetings' && currentPage !== 'action-items') {
                    onNavigate('meetings');
                  }
                }}
                className="hidden md:flex items-center relative w-60 lg:w-72"
              >
                <Search className="h-4 w-4 text-indigo-500 absolute left-3 pointer-events-none" />
                <input
                  type="search"
                  value={globalSearchQuery}
                  onChange={(e) => onGlobalSearchChange(e.target.value)}
                  placeholder="Search meetings or tasks..."
                  aria-label="Search meetings or tasks"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/90 pl-9 pr-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15 transition-colors"
                />
              </form>

              {/* Current Date */}
              <span className="hidden xl:inline-block rounded-md bg-slate-100 border border-slate-200/80 px-2.5 py-1 text-xs font-mono tabular-nums text-slate-700 whitespace-nowrap">
                {formatDisplayDate(todayIso, dateFormat)}
              </span>

              {/* Notifications */}
              <div className="relative" ref={notifRef}>
                <Tooltip label="Clarifications & Overdue Alerts" side="bottom">
                  <button
                    type="button"
                    onClick={() => setNotifOpen((prev) => !prev)}
                    className="relative rounded-lg border border-slate-200/80 bg-white p-2 text-slate-600 hover:border-indigo-200 hover:bg-indigo-50/50 hover:text-indigo-700 transition-colors"
                    aria-label="View notifications"
                  >
                    <Bell className="h-4 w-4" />
                    {notificationCount > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-gradient-to-r from-rose-500 to-orange-500 px-1 text-[10px] font-mono font-semibold text-white tabular-nums shadow-xs">
                        {notificationCount > 9 ? '9+' : notificationCount}
                      </span>
                    )}
                  </button>
                </Tooltip>

                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden z-40">
                    <div className="h-[3px] w-full spectrum-bar" aria-hidden="true" />
                    <div className="p-4">
                      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                        <h2 className="text-sm font-semibold text-slate-900">Action Alerts</h2>
                        <span className="text-xs font-mono tabular-nums text-indigo-700 font-semibold">
                          {notificationCount} items
                        </span>
                      </div>

                      {notificationCount === 0 ? (
                        <p className="py-6 text-center text-sm text-slate-500">
                          No pending clarifications or overdue tasks.
                        </p>
                      ) : (
                        <div className="mt-2 max-h-80 overflow-y-auto divide-y divide-slate-100">
                          {unresolvedClarifications.slice(0, 5).map((c) => (
                            <button
                              key={`clar-${c.id}`}
                              type="button"
                              onClick={() => {
                                setNotifOpen(false);
                                onNavigate('meeting-detail', {
                                  meetingId: c.meeting_id,
                                  tab: 'clarifications',
                                });
                              }}
                              className="w-full text-left py-2.5 px-2 rounded-lg hover:bg-orange-50/60 transition-colors flex items-start gap-2.5"
                            >
                              <HelpCircle className="h-4 w-4 text-orange-600 shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-slate-900 line-clamp-2">
                                  {c.question}
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                                  Clarification needed · {c.meeting_title || `Meeting #${c.meeting_id}`}
                                </p>
                              </div>
                            </button>
                          ))}
                          {overdueTasks.slice(0, 5).map((t) => (
                            <button
                              key={`task-${t.id}`}
                              type="button"
                              onClick={() => {
                                setNotifOpen(false);
                                onNavigate('action-items');
                              }}
                              className="w-full text-left py-2.5 px-2 rounded-lg hover:bg-rose-50/60 transition-colors flex items-start gap-2.5"
                            >
                              <CheckSquare className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-slate-900 truncate">
                                  {t.title}
                                </p>
                                <p className="mt-0.5 text-[11px] text-rose-600 font-mono tabular-nums">
                                  Overdue · Due {formatDisplayDate(t.due_date, dateFormat)}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Quick CTA in Top Bar */}
              {currentPage !== 'new-meeting' && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onNavigate('new-meeting')}
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">New Meeting</span>
                </Button>
              )}

              {/* Developer Profile Dropdown */}
              <div className="relative" ref={profileRef}>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      onUploadAvatarFile(file);
                    }
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((prev) => !prev)}
                  className="flex items-center gap-2 rounded-full border border-slate-200/90 bg-white pl-1 pr-2 py-1 hover:border-indigo-300 hover:bg-indigo-50/40 transition-colors"
                  aria-label="Open developer profile menu"
                  aria-expanded={profileMenuOpen}
                >
                  {renderUserAvatar('h-7 w-7', 'ring-indigo-500/30')}
                  <span className="hidden xl:inline text-xs font-semibold text-slate-800 max-w-[110px] truncate">
                    Gowtham C N
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400 hidden sm:inline" />
                </button>

                {profileMenuOpen && (
                  <div className="absolute right-0 mt-2 w-72 rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden z-40">
                    <div className="h-[3px] w-full spectrum-bar" aria-hidden="true" />
                    <div className="p-4 border-b border-slate-100 flex items-center gap-3">
                      {renderUserAvatar('h-11 w-11', 'ring-indigo-500/35')}
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 truncate">Gowtham C N</p>
                        <p className="text-xs font-medium text-indigo-700 truncate">
                          Student Project Developer
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          B.E. AIML · 3rd Year · CMRIT Bengaluru
                        </p>
                      </div>
                    </div>

                    {!isCustomAvatar && (
                      <div className="px-4 py-2 bg-slate-50 border-b border-slate-100 text-[11px] text-slate-500">
                        Placeholder portrait shown — upload a photo anytime.
                      </div>
                    )}

                    <div className="p-1.5 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          avatarInputRef.current?.click();
                        }}
                        className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 transition-colors text-left"
                      >
                        <Camera className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                        <span>Change Profile Photo</span>
                      </button>

                      {isCustomAvatar && (
                        <button
                          type="button"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            onResetAvatar();
                          }}
                          className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors text-left"
                        >
                          <RotateCcw className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                          <span>Reset to Default Portrait</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleNavClick('settings')}
                        className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors text-left"
                      >
                        <User className="h-3.5 w-3.5 text-cyan-600 shrink-0" />
                        <span>View Full Profile &amp; Settings</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
