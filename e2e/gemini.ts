// A stand-in for the Gemini API while the end-to-end tests run. It "understands" by keywords.
import { action, answered, fakeGemini } from '../test/fake-gemini.ts';
import { PORTS } from '../playwright.config.ts';

await fakeGemini(({ body }) => {
  const input = JSON.stringify(body.input);
  if (input.includes('"audio"')) {
    // Whoever has a ticket already has nothing more to say.
    if (input.includes('1. Buy a ticket to Prague')) return answered({ transcript: 'No, thank you.', actions: [] });
    return answered({ transcript: 'Buy a ticket to Prague', actions: [action('add', { title: 'Buy a ticket to Prague', date: '2026-09-20' })] });
  }
  if (input.includes('slowly')) return { ...answered({ actions: [action('add', { title: 'Think slowly' })] }), delayMs: 1500 };
  if (input.includes('quota')) return { status: 429, body: { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' } } };
  return { ...answered({ actions: [action('add', { title: 'Book a table for four', date: '2026-09-18', time: '19:30', priority: 'high' })] }), delayMs: 300 };
}, PORTS.gemini);
