import type { Metadata, Viewport } from 'next';
import './globals.css';
import { CmsProvider } from '@/context/CmsContext';

export const metadata: Metadata = {
  title: 'Ashoka CMS — College Management System',
  description: 'Integrated Academic, Examination, Accounts, Faculty, and Student Portal',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-slate-50 text-slate-900">
        <CmsProvider>{children}</CmsProvider>
      </body>
    </html>
  );
}
