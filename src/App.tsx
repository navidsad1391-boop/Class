import { BrowserRouter, HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { IS_STATIC_MODE } from './utils/api';
import { AuthProvider } from './context/AuthContext';
import { BrandingProvider } from './context/BrandingContext';
import { ToastProvider } from './context/ToastContext';

import { LandingPage } from './pages/LandingPage';
import { ServicesPage } from './pages/ServicesPage';
import { ContactPage } from './pages/ContactPage';
import { AuthPage } from './pages/AuthPage';
import { ClassroomPage } from './pages/ClassroomPage';
import { ShareRecordingPage } from './pages/ShareRecordingPage';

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

export function App() {
  const Router = IS_STATIC_MODE ? HashRouter : BrowserRouter;
  return (
    <Router>
      <BrandingProvider>
        <AuthProvider>
          <ToastProvider>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/services" element={<ServicesPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/auth" element={<AuthPage />} />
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
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </ToastProvider>
        </AuthProvider>
      </BrandingProvider>
    </Router>
  );
}
export default App;
