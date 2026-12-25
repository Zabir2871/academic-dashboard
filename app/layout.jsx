import '@fontsource-variable/anek-bangla/wdth.css';
import '@fontsource/hind-siliguri/400.css';
import '@fontsource/hind-siliguri/500.css';
import '@fontsource/hind-siliguri/600.css';
import './globals.css';

export const metadata = {
  title: 'Khata', description: 'Class routine, courses and study plan for the whole semester.',
  appleWebApp: { capable: true, title: 'Khata', statusBarStyle: 'default' }, icons: { icon: '/icon-192.png', apple: '/apple-icon.png' }, formatDetection: { telephone: false }, robots: { index: false },
};
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#1f4a3f' };

export default function Layout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: "try{document.documentElement.dataset.theme=JSON.parse(localStorage.getItem('khata.theme'))||'board'}catch(e){}" }} /></head>
      <body>{children}</body>
    </html>
  );
}
