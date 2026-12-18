import type { Metadata, Viewport } from 'next';
import { ThemeProvider } from '../components/ThemeProvider';
import './globals.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'KLAttendly — Academic ERP Workspace',
  description:
    'A student-built LTPS attendance workspace with secure ERP access, subject insights, CGPA, exam seating and weekly timetable.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

const themeInitScript = `(function(){try{var m=localStorage.getItem('klattendly.appearance.v1');var r=(m==='dark'||m==='light')?m:(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.dataset.theme=r;document.documentElement.style.colorScheme=r;var p=localStorage.getItem('klattendly.performance.v1');if(p==='high'||p==='battery'||p==='auto'){document.documentElement.dataset.perf=p;}}catch(e){}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
