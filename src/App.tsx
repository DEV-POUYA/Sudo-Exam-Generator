import React from 'react';
import { usePathname } from './lib/router';
import LandingPage from './components/LandingPage';
import ExamPage from './components/ExamPage';
import ReportCardPage from './components/ReportCardPage';
import AdminPage from './components/AdminPage';

export default function App() {
  const pathname = usePathname();

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return <AdminPage />;
  }

  const examMatch = pathname.match(/^\/exam\/([^/]+)$/);
  if (examMatch) {
    return <ExamPage sessionId={decodeURIComponent(examMatch[1])} />;
  }

  const reportMatch = pathname.match(/^\/report\/([^/]+)$/);
  if (reportMatch) {
    return <ReportCardPage sessionId={decodeURIComponent(reportMatch[1])} />;
  }

  return <LandingPage />;
}
