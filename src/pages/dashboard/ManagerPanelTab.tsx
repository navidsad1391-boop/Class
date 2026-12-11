import { useAuth } from '../../context/AuthContext';
import { SchoolsTab } from './SchoolsTab';

/** Manager uses the same tested forms, restricted to their own school. */
export function ManagerPanelTab() {
  const { user } = useAuth();
  if (user?.role !== 'school_manager') return <p>این بخش مخصوص مدیر مدرسه است.</p>;
  return <SchoolsTab />;
}
