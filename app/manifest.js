import { getDb, getSettings } from '../lib/db.js';
export const dynamic = 'force-dynamic';
export default async function manifest() {
  let name = 'Khata';
  try { name = (await getSettings((await getDb()).q)).app_name; } catch {}
  return {
    id: '/', name, short_name: name.slice(0, 12), description: 'Class routine, courses and study plan.', start_url: '/', scope: '/', display: 'standalone', background_color: '#f3f6f4', theme_color: '#1f4a3f', categories: ['education', 'productivity'],
    icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
    shortcuts: [{ name: 'Routine', url: '/#/routine' }, { name: 'Study plan', url: '/#/study' }, { name: 'To-do', url: '/#/todos' }],
  };
}
