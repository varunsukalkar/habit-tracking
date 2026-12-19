// Optional browser smoke test. Needs: node scripts/dev-supabase.mjs and the Vite dev server (see README), plus Chrome.
//   node tests/e2e/smoke.mjs   -> writes screenshots to ./shots
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE_URL || 'http://localhost:5173';
const API = process.env.API_URL || 'http://localhost:54321';
mkdirSync('shots', { recursive: true });

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));

const shot = (name) => page.screenshot({ path: `shots/${name}.png`, fullPage: true });
const email = `user${Date.now()}@example.com`;
const step = (s) => console.log('•', s);

// 1. auth gate + sign up
await page.goto(BASE);
await page.waitForURL('**/login');
await shot('01-login');
await page.getByRole('button', { name: 'New here? Create an account' }).click();
await page.getByLabel('Email').fill(email);
await page.getByLabel('Password').fill('correct-horse-1');
await page.getByRole('button', { name: 'Create account' }).click();
await page.waitForURL('**/onboarding');
step('signed up, sent to onboarding');
await page.getByText('Your activities').waitFor();
await shot('02-onboarding-empty');

// 2. onboarding: suggestions + custom activity
for (const n of ['Focused study', 'Gym', 'Meditation', 'Social media', 'Reading']) {
  await page.getByRole('button', { name: n, exact: true }).click();
}
await page.getByRole('button', { name: 'Add 5 selected' }).click();
await page.getByText('Added 5 activities').waitFor();
await page.getByRole('button', { name: 'Create my own activity' }).click();
await page.getByLabel('Activity name').fill('DSA problems');
await page.getByRole('radio', { name: /^Count/ }).check();
await page.getByLabel('Unit').fill('problems');
await page.getByText('Targets, appearance and notes').click();
await page.getByLabel(/Daily target/).fill('3');
await page.getByLabel('Allow notes on entries').check();
await shot('03-create-activity');
await page.getByRole('button', { name: 'Create activity' }).click();
await page.getByText('"DSA problems" created').waitFor();
step('created suggestions + custom activity');
await shot('04-onboarding-done');
await page.getByRole('button', { name: 'Go to my dashboard' }).click();
await page.waitForURL(BASE + '/');
await page.getByRole('heading', { name: 'Highlights' }).waitFor();
await shot('05-dashboard-no-entries');
step('dashboard with no entries rendered');

// 3. log today through the UI
await page.getByRole('link', { name: 'Log', exact: true }).first().click();
await page.getByText('0 of 6 activities logged').waitFor();
const item = (name) => page.locator('li.log-item', { hasText: name });
await item('Focused study').getByLabel(/Add time/).fill('60');
await item('Focused study').getByRole('button', { name: 'Save' }).click();
await item('Focused study').getByText('1h').first().waitFor();
await item('Focused study').getByLabel('Add another session').fill('90');
await item('Focused study').getByRole('button', { name: 'Add session' }).click();
await item('Focused study').getByText('Each entry is a separate session').waitFor();
await item('DSA problems').getByLabel(/Add amount/).fill('4');
await item('DSA problems').getByLabel('Notes').fill('two pointers');
await item('DSA problems').getByRole('button', { name: 'Save' }).click();
await item('Meditation').getByRole('button', { name: 'Done', exact: true }).click();
await item('Social media').getByRole('button', { name: 'None today (0)' }).click();
await item('Social media').getByRole('button', { name: 'Save' }).click();
await page.getByText('4 of 6 activities logged').waitFor();
await shot('06-log-today');
step('logged today: duration sessions, count with note, checkbox, explicit zero');

// negative value rejected
await item('Gym').getByLabel(/Add time/).fill('-5');
await item('Gym').getByRole('button', { name: 'Save' }).click();
await item('Gym').getByText('Values cannot be negative.').waitFor();
await item('Gym').getByLabel(/Add time/).fill('');
step('negative duration rejected');

// future date blocked
await page.goto(BASE + '/log?date=2999-01-01');
await page.getByText('This date is in the future').waitFor();
step('future date blocked');

// 4. seed older days via the API using the app session so charts have history
const token = await page.evaluate(() => {
  for (const k of Object.keys(localStorage)) if (k.includes('auth-token')) return JSON.parse(localStorage[k]).access_token;
});
const acts = await (await fetch(`${API}/rest/v1/activities?select=id,name`, { headers: { authorization: `Bearer ${token}` } })).json();
const id = (n) => acts.find((a) => a.name === n).id;
const day = (back) => {
  const d = new Date();
  d.setDate(d.getDate() - back);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const rows = [];
for (let b = 1; b <= 45; b++) {
  if (b % 7 === 3) continue; // gaps = not logged
  rows.push({ activity_id: id('Focused study'), entry_date: day(b), value: 60 + ((b * 37) % 150) });
  if (b % 2 === 0) rows.push({ activity_id: id('Gym'), entry_date: day(b), value: 40 + ((b * 11) % 50) });
  if (b % 3 !== 0) rows.push({ activity_id: id('DSA problems'), entry_date: day(b), value: 1 + (b % 5) });
  if (b < 20) rows.push({ activity_id: id('Meditation'), entry_date: day(b), value: b % 4 === 0 ? 0 : 1 });
  if (b % 4 === 0) rows.push({ activity_id: id('Social media'), entry_date: day(b), value: 20 + ((b * 13) % 80) });
}
const r = await fetch(`${API}/rest/v1/activity_entries`, {
  method: 'POST',
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  body: JSON.stringify(rows),
});
if (!r.ok) throw new Error('seed failed: ' + (await r.text()));
step(`seeded ${rows.length} historical entries through the API`);

// 5. streak rules
await page.goto(BASE + '/settings');
await page.getByRole('button', { name: 'New rule' }).click();
await page.getByLabel('Rule name').fill('Study goal');
await page.getByRole('radio', { name: /Meet one activity/ }).check();
await page.getByRole('group', { name: 'Activity' }).getByText('Focused study').click();
await page.getByRole('button', { name: 'Save rule' }).click();
await page.getByText('Streak rule saved').waitFor();
await page.getByRole('button', { name: 'Use on dashboard' }).click();
await shot('07-settings');
step('created streak rule');

// 6. dashboard
await page.goto(BASE + '/');
await page.getByRole('heading', { name: 'Highlights' }).waitFor();
await page.getByText('current streak').waitFor();
await page.waitForTimeout(800);
await shot('08-dashboard');
await page.getByRole('button', { name: 'Habit check-ins' }).click().catch(() => {});
await page.getByRole('button', { name: 'Count: problems' }).click();
await page.waitForTimeout(500);
await shot('09-dashboard-count');
step('dashboard rendered with data');

// 7. calendar
await page.goto(BASE + '/calendar');
await page.getByText('Last 12 months').waitFor();
await page.waitForTimeout(600);
await shot('10-calendar-overall');
await page.getByLabel('Calendar view').selectOption({ label: 'Focused study' });
await page.waitForTimeout(400);
await shot('11-calendar-activity');
await page.locator('.heat .cell:not(.future):not(.pad)').nth(-3).hover();
await page.waitForTimeout(200);
await shot('12-calendar-tooltip');
step('calendar views rendered');

// 8. activities page: archive, history, delete flow
await page.goto(BASE + '/activities');
await page.getByRole('button', { name: 'Archive Reading' }).click();
await page.getByText('"Reading" archived').waitFor();
await page.getByRole('button', { name: 'Edit Focused study' }).click();
await page.getByText('The tracking type is locked').waitFor();
await shot('13-edit-locked-type');
await page.keyboard.press('Escape');
await page.getByRole('button', { name: 'Delete Gym' }).click();
await page.getByText(/permanently deletes the activity and its \d+ recorded entr/).waitFor();
await shot('14-delete-confirm');
await page.getByRole('button', { name: 'Cancel' }).click();
await page.getByRole('link', { name: 'Focused study' }).first().click();
await page.getByText('days logged (12 months)').waitFor();
await page.waitForTimeout(500);
await shot('15-activity-detail');
step('activity management + detail rendered');

// 9. mobile
await page.setViewportSize({ width: 390, height: 800 });
for (const [p, n] of [['/', '16-mobile-dashboard'], ['/log', '17-mobile-log'], ['/calendar', '18-mobile-calendar'], ['/activities', '19-mobile-activities']]) {
  await page.goto(BASE + p);
  await page.waitForTimeout(900);
  await shot(n);
}
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
step(`mobile horizontal page overflow: ${overflow}`);

console.log(errors.length ? `\nBROWSER ERRORS:\n${errors.join('\n')}` : '\nno browser errors');
await browser.close();
