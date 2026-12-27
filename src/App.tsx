import { useCallback, useEffect, useState } from 'react';
import { ActionItemsPage } from './components/ActionItemsPage';
import { AllMeetingsPage } from './components/AllMeetingsPage';
import { AnalyticsPage } from './components/AnalyticsPage';
import { CalendarPage } from './components/CalendarPage';
import { DashboardPage } from './components/DashboardPage';
import { Layout } from './components/Layout';
import { MeetingDetailPage, type MeetingDetailTab } from './components/MeetingDetailPage';
import { NewMeetingPage } from './components/NewMeetingPage';
import { SettingsPage } from './components/SettingsPage';
import { PageTransition } from './components/ui/DesignSystem';
import { ToastProvider, useToast } from './components/ui/ToastProvider';
import { api } from './services/api';
import type { ActionItem, AnalyticsData, AppPage, AppSettings, Clarification } from './types/meeting';
import {
  loadSavedProfileAvatar,
  processUploadedAvatarFile,
  resetProfileAvatar,
  saveCustomProfileAvatar,
  type ProfileAvatarState,
} from './utils/profileAvatar';

const PAGE_TITLES: Record<AppPage, string> = {
  dashboard: 'Dashboard',
  'new-meeting': 'New Meeting',
  meetings: 'All Meetings',
  'meeting-detail': 'Meeting Report',
  'action-items': 'Action Items',
  calendar: 'Calendar',
  analytics: 'Analytics',
  settings: 'Settings',
};

function MeetMindAppShell() {
  const { showToast } = useToast();
  const [currentPage, setCurrentPage] = useState<AppPage>('dashboard');
  const [selectedMeetingId, setSelectedMeetingId] = useState<number | null>(null);
  const [selectedMeetingTab, setSelectedMeetingTab] = useState<MeetingDetailTab>('overview');
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');

  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [unresolvedClarifications, setUnresolvedClarifications] = useState<Clarification[]>([]);
  const [overdueTasks, setOverdueTasks] = useState<ActionItem[]>([]);
  const [avatarState, setAvatarState] = useState<ProfileAvatarState>(() => loadSavedProfileAvatar());

  const handleUploadAvatarFile = useCallback(
    async (file: File) => {
      try {
        const dataUrl = await processUploadedAvatarFile(file);
        const saved = saveCustomProfileAvatar(dataUrl);
        setAvatarState(saved);
        showToast({
          variant: 'success',
          title: 'Profile photo updated',
          description: 'Your profile photograph has been saved.',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to update profile photograph.';
        showToast({
          variant: 'error',
          title: 'Photo upload failed',
          description: msg,
        });
      }
    },
    [showToast]
  );

  const handleResetAvatar = useCallback(() => {
    const fallback = resetProfileAvatar();
    setAvatarState(fallback);
    showToast({
      variant: 'info',
      title: 'Default portrait restored',
      description: 'Restored the default placeholder portrait.',
    });
  }, [showToast]);

  const refreshGlobalState = useCallback(async () => {
    setAnalyticsLoading(true);
    try {
      const [analyticsRes, clarRes, overdueRes, settingsRes] = await Promise.all([
        api.getAnalytics(),
        api.getClarifications({ status: 'Unresolved' }),
        api.getActionItems({ deadline: 'overdue' }),
        api.getSettings(),
      ]);
      setAnalytics(analyticsRes);
      setUnresolvedClarifications(clarRes.items);
      setOverdueTasks(overdueRes.items);
      setSettings(settingsRes);
    } catch {
      // keep UI resilient on transient fetch errors
    } finally {
      setAnalyticsLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshGlobalState();
  }, [refreshGlobalState]);

  const handleNavigate = (
    page: AppPage,
    options?: { meetingId?: number; tab?: string }
  ) => {
    if (options?.meetingId) {
      setSelectedMeetingId(options.meetingId);
    }
    if (options?.tab) {
      setSelectedMeetingTab(options.tab as MeetingDetailTab);
    } else if (page === 'meeting-detail') {
      setSelectedMeetingTab('overview');
    }
    setCurrentPage(page);
  };

  const dateFormat = settings?.date_format ?? 'YYYY-MM-DD';

  return (
    <Layout
      currentPage={currentPage}
      pageTitle={PAGE_TITLES[currentPage]}
      dateFormat={dateFormat}
      avatarUrl={avatarState.src}
      isCustomAvatar={avatarState.isCustom}
      unresolvedClarifications={unresolvedClarifications}
      overdueTasks={overdueTasks}
      globalSearchQuery={globalSearchQuery}
      onGlobalSearchChange={setGlobalSearchQuery}
      onUploadAvatarFile={handleUploadAvatarFile}
      onResetAvatar={handleResetAvatar}
      onNavigate={handleNavigate}
    >
      <PageTransition pageKey={`${currentPage}-${selectedMeetingId ?? 'none'}`}>
        {currentPage === 'dashboard' && (
          <DashboardPage
            analytics={analytics}
            loading={analyticsLoading}
            dateFormat={dateFormat}
            onNavigate={handleNavigate}
          />
        )}

        {currentPage === 'new-meeting' && (
          <NewMeetingPage
            onAnalysisComplete={async (meetingId) => {
              await refreshGlobalState();
              handleNavigate('meeting-detail', { meetingId, tab: 'overview' });
            }}
          />
        )}

        {currentPage === 'meetings' && (
          <AllMeetingsPage
            globalSearchQuery={globalSearchQuery}
            dateFormat={dateFormat}
            onOpenMeeting={(meetingId) =>
              handleNavigate('meeting-detail', { meetingId, tab: 'overview' })
            }
            onNewMeeting={() => handleNavigate('new-meeting')}
            onDataChanged={refreshGlobalState}
          />
        )}

        {currentPage === 'meeting-detail' && selectedMeetingId && (
          <MeetingDetailPage
            meetingId={selectedMeetingId}
            initialTab={selectedMeetingTab}
            dateFormat={dateFormat}
            onBack={() => handleNavigate('meetings')}
            onDataChanged={refreshGlobalState}
          />
        )}

        {currentPage === 'action-items' && (
          <ActionItemsPage
            globalSearchQuery={globalSearchQuery}
            dateFormat={dateFormat}
            onOpenMeeting={(meetingId, tab) =>
              handleNavigate('meeting-detail', { meetingId, tab })
            }
            onDataChanged={refreshGlobalState}
          />
        )}

        {currentPage === 'calendar' && (
          <CalendarPage
            dateFormat={dateFormat}
            onOpenMeeting={(meetingId) =>
              handleNavigate('meeting-detail', { meetingId, tab: 'overview' })
            }
          />
        )}

        {currentPage === 'analytics' && (
          <AnalyticsPage
            analytics={analytics}
            loading={analyticsLoading}
            onNavigate={handleNavigate}
          />
        )}

        {currentPage === 'settings' && (
          <SettingsPage
            settings={settings}
            avatarUrl={avatarState.src}
            isCustomAvatar={avatarState.isCustom}
            onUploadAvatarFile={handleUploadAvatarFile}
            onResetAvatar={handleResetAvatar}
            onSettingsUpdated={(next) => setSettings(next)}
            onDataCleared={async () => {
              await refreshGlobalState();
              handleNavigate('dashboard');
            }}
          />
        )}
      </PageTransition>
    </Layout>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <MeetMindAppShell />
    </ToastProvider>
  );
}
