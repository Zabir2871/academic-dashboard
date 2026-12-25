import '@fontsource-variable/anek-bangla/wdth.css';
import '@fontsource/hind-siliguri/400.css';
import '@fontsource/hind-siliguri/500.css';
import '@fontsource/hind-siliguri/600.css';
import './globals.css';
import { getDb, getSettings } from '../lib/db.js';

export const dynamic = 'force-dynamic';
/** The name comes from App settings, so iPhones suggest the right one when the app is added to the Home Screen. */
export async function generateMetadata() {
  let name = 'Khata';
  try { name = (await getSettings((await getDb()).q)).app_name; } catch {}
  return {
    title: name, description: 'Class routine, courses and study plan for the whole semester.',
    appleWebApp: { capable: true, title: name, statusBarStyle: 'default' }, icons: { icon: '/icon-192.png', apple: '/apple-icon.png' }, formatDetection: { telephone: false }, robots: { index: false },
  };
}
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#1f4a3f' };

export default function Layout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: "try{document.documentElement.dataset.theme=JSON.parse(localStorage.getItem('khata.theme'))||'board'}catch(e){}" }} /></head>
      <body>{children}</body>
    </html>
  );
}
