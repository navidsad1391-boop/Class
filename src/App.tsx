import { SupportWidget } from './components/SupportWidget';
import { PlatformTab } from './pages/dashboard/PlatformTab';
import { SupportAccountTab, SupportSessionBanner } from './pages/dashboard/SupportAccountTab';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { BrowserRouter, HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { IS_STATIC_MODE } from './utils/api';
import { isManagerOnlyAndroidApp, isStudentOnlyAndroidApp, isTeacherOnlyAndroidApp } from './utils/screenCapture';
import { AuthProvider } from './context/AuthContext';
import { BrandingProvider } from './context/BrandingContext';
import { ToastProvider } from './context/ToastContext';

import { LandingPage } from './pages/LandingPage';
import { ServicesPage } from './pages/ServicesPage';
import { ContactPage } from './pages/ContactPage';
import { AuthPage } from './pages/AuthPage';
import { ClassroomPage } from './pages/ClassroomPage';
import { ShareRecordingPage } from './pages/ShareRecordingPage';
import { TeacherGatePage } from './pages/TeacherGatePage';
import { StudentGatePage } from './pages/StudentGatePage';
import { ManagerGatePage } from './pages/ManagerGatePage';

import { DashboardLayout } from './pages/dashboard/DashboardLayout';
import { OverviewTab } from './pages/dashboard/OverviewTab';
import { RoomsTab } from './pages/dashboard/RoomsTab';
import { RecordingsTab } from './pages/dashboard/RecordingsTab';
import { ExamsTab } from './pages/dashboard/ExamsTab';
import { CoursesTab } from './pages/dashboard/CoursesTab';
import { FilesTab } from './pages/dashboard/FilesTab';
import { CommunityTab } from './pages/dashboard/CommunityTab';
import { TasksTab } from './pages/dashboard/TasksTab';
import { BillingTab } from './pages/dashboard/BillingTab';
import { EnterpriseTab } from './pages/dashboard/EnterpriseTab';
import { SupportTab } from './pages/dashboard/SupportTab';
import { SchoolsTab } from './pages/dashboard/SchoolsTab';
import { AdminTab } from './pages/dashboard/AdminTab';
import { ManagerPanelTab } from './pages/dashboard/ManagerPanelTab';

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'خطای غیرمنتظره در نمایش صفحه' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[NOVARA UI Error]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#050a14] text-slate-100 flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full p-7 rounded-3xl border border-rose-500/35 bg-[#0b1222] text-center space-y-4 shadow-2xl">
            <h2 className="text-lg font-black text-rose-300">خطا در نمایش صفحه کلاس</h2>
            <p className="text-xs text-slate-300 leading-6">
              یک خطای موقت رخ داد. لطفاً صفحه را مجدداً بارگذاری کنید تا بدون قطع اطلاعات دوباره وارد شوید.
            </p>
            <div dir="ltr" className="text-[10px] font-mono text-slate-400 bg-black/40 rounded-xl p-2.5 break-all border border-white/10">
              {this.state.message}
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold cursor-pointer"
              >
                بارگذاری مجدد
              </button>
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  const home = isTeacherOnlyAndroidApp()
                    ? '/teacher-gate'
                    : isStudentOnlyAndroidApp()
                      ? '/student-gate'
                      : isManagerOnlyAndroidApp()
                        ? '/manager-gate'
                        : '/';
                  window.location.hash = IS_STATIC_MODE ? `#${home}` : '';
                  if (!IS_STATIC_MODE) window.location.href = home;
                }}
                className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold cursor-pointer"
              >
                {isTeacherOnlyAndroidApp() || isStudentOnlyAndroidApp() || isManagerOnlyAndroidApp()
                  ? 'درگاه ورود کلاس'
                  : 'صفحه اصلی'}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const Router = IS_STATIC_MODE ? HashRouter : BrowserRouter;
  const teacherLocked = isTeacherOnlyAndroidApp();
  const studentLocked = isStudentOnlyAndroidApp();
  const managerLocked = isManagerOnlyAndroidApp();
  return (
    <AppErrorBoundary>
      <Router>
      <BrandingProvider>
        <AuthProvider>
          <ToastProvider>
          <SupportSessionBanner />
            {teacherLocked ? (
              /* Locked Teacher Android APK (`ir.novara.teacher`): classroom-only, zero free room creation or dashboard! */
              <Routes>
                <Route path="/teacher-gate" element={<TeacherGatePage />} />
                <Route path="/c/:slug" element={<ClassroomPage />} />
                <Route path="/room/:slug" element={<ClassroomPage />} />
                <Route path="/embed/:slug" element={<ClassroomPage embed />} />
                <Route path="*" element={<Navigate to="/teacher-gate" replace />} />
              </Routes>
            ) : studentLocked ? (
              /* Locked Student Android APK (`ir.novara.student`): classroom-only guest join, share ONLY when teacher grants permission! */
              <Routes>
                <Route path="/student-gate" element={<StudentGatePage />} />
                <Route path="/c/:slug" element={<ClassroomPage />} />
                <Route path="/room/:slug" element={<ClassroomPage />} />
                <Route path="/embed/:slug" element={<ClassroomPage embed />} />
                <Route path="*" element={<Navigate to="/student-gate" replace />} />
              </Routes>
            ) : managerLocked ? (
              /* Locked School Manager Android APK (`ir.novara.manager`): own school dashboard only, zero school creation! */
              <Routes>
                <Route path="/manager-gate" element={<ManagerGatePage />} />
                <Route path="/c/:slug" element={<ClassroomPage />} />
                <Route path="/room/:slug" element={<ClassroomPage />} />
                <Route path="/embed/:slug" element={<ClassroomPage embed />} />
                <Route path="*" element={<Navigate to="/manager-gate" replace />} />
              </Routes>
            ) : (
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/services" element={<ServicesPage />} />
                <Route path="/contact" element={<ContactPage />} />
                <Route path="/auth" element={<AuthPage />} />
                <Route path="/teacher-gate" element={<TeacherGatePage />} />
                <Route path="/student-gate" element={<StudentGatePage />} />
                <Route path="/manager-gate" element={<ManagerGatePage />} />
                <Route path="/c/:slug" element={<ClassroomPage />} />
                <Route path="/room/:slug" element={<ClassroomPage />} />
                <Route path="/embed/:slug" element={<ClassroomPage embed />} />
                <Route path="/r/:token" element={<ShareRecordingPage />} />

                <Route path="/dashboard" element={<DashboardLayout />}>
                  <Route index element={<OverviewTab />} />
                  <Route path="rooms" element={<RoomsTab />} />
                  <Route path="recordings" element={<RecordingsTab />} />
                  <Route path="exams" element={<ExamsTab />} />
                  <Route path="courses" element={<CoursesTab />} />
                  <Route path="files" element={<FilesTab />} />
                  <Route path="community" element={<CommunityTab />} />
                  <Route path="tasks" element={<TasksTab />} />
                  <Route path="billing" element={<BillingTab />} />
                  <Route path="enterprise" element={<EnterpriseTab />} />
                  <Route path="support" element={<SupportTab />} />
                  <Route path="support-account" element={<SupportAccountTab />} />
                  <Route path="platform" element={<PlatformTab />} />
                  <Route path="schools" element={<SchoolsTab />} />
                  <Route path="admin" element={<AdminTab />} />
                  <Route path="manager" element={<ManagerPanelTab />} />
                </Route>

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            )}
          <SupportWidget />
          </ToastProvider>
        </AuthProvider>
      </BrandingProvider>
      </Router>
    </AppErrorBoundary>
  );
}
export default App;
