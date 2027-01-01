import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'AI Voice Task Manager',
    short_name: 'Voice Tasks',
    description: 'Say it once and it becomes a task with a date, a time and a priority.',
    start_url: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    categories: ['productivity'],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    // Text shared from another app on a phone lands in the text field.
    share_target: { action: '/', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } },
  };
}
