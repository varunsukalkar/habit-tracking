// Optional browser test #2: skip-onboarding, many activities, customization, history safety, user isolation.
//   node tests/e2e/flows.mjs   (same prerequisites as smoke.mjs)
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE_URL || 'http://localhost:5173';
const API = process.env.API_URL || 'http://localhost:54321';
mkdirSync('shots', { recursive: true });
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
const errors = [];
const step = (s) => console.log('•', s);
const assert = (c, m) => {
  if (!c) throw new Error('ASSERT: ' + m);
};

async function newUser(label) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label} pageerror: ${e.message}`));
  await page.goto(BASE + '/login');
  await page.getByRole('button', { name: 'New here? Create an account' }).click();
  await page.getByLabel('Email').fill(`${label}${Date.now()}@example.com`);
  await page.getByLabel('Password').fill('correct-horse-1');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('**/onboarding');
  const token = await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.includes('auth-token')) return JSON.parse(localStorage[k]).access_token;
  });
  return { ctx, page, token };
}
const call = (token, path, init = {}) =>
  fetch(`${API}/rest/v1/${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', prefer: 'return=representation', ...(init.headers || {}) },
  });
const day = (back) => {
  const d = new Date();
  d.setDate(d.getDate() - back);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/* ---------------- user A ---------------- */
const A = await newUser('alice');
const { page } = A;

// skipping onboarding leaves a usable, honest empty product
await page.getByRole('button', { name: 'Skip for now' }).click();
await page.waitForURL(BASE + '/');
await page.getByText('Your dashboard is waiting for your first activity').waitFor();
await page.goto(BASE + '/log');
await page.getByText('No activities to log yet').waitFor();
await page.goto(BASE + '/calendar');
await page.getByText('Your calendar fills in as you log').waitFor();
step('zero activities: dashboard, log and calendar show helpful empty states');

// seed 26 activities of mixed types, with history, through the API
const cats = ['Work', 'Health', 'Home', 'Digital'];
const defs = [];
for (let i = 1; i <= 26; i++) {
  const type = i % 5 === 0 ? 'checkbox' : i % 3 === 0 ? 'count' : 'duration';
  defs.push({
    name: `Activity ${String(i).padStart(2, '0')}`,
    category: i === 26 ? null : cats[i % 4],
    tracking_type: type,
    unit: type === 'duration' ? (i % 2 ? 'minutes' : 'hours') : type === 'count' ? (i % 2 ? 'pages' : 'reps') : null,
    daily_target: type === 'checkbox' ? null : i % 4 === 0 ? null : type === 'duration' ? 60 : 10,
    direction: i % 7 === 0 && type !== 'checkbox' ? 'negative' : 'positive',
    color: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#4a3aa7', '#e34948'][i % 8],
    sort_order: i,
  });
}
let r = await call(A.token, 'activities', { method: 'POST', body: JSON.stringify(defs) });
if (!r.ok) throw new Error('seed activities: ' + (await r.text()));
const created = await r.json();
const entries = [];
for (const a of created) {
  for (let b = 0; b < 25; b++) {
    if ((b + a.sort_order) % 4 === 0) continue;
    const value = a.tracking_type === 'checkbox' ? 1 : a.tracking_type === 'duration' ? 20 + ((b * 17 + a.sort_order * 7) % 100) : 1 + ((b + a.sort_order) % 14);
    entries.push({ activity_id: a.id, entry_date: day(b), value });
  }
}
r = await call(A.token, 'activity_entries', { method: 'POST', body: JSON.stringify(entries) });
if (!r.ok) throw new Error('seed entries: ' + (await r.text()));
step(`seeded ${created.length} activities / ${entries.length} entries`);

await page.goto(BASE + '/');
await page.getByRole('heading', { name: 'Highlights' }).waitFor();
await page.waitForTimeout(1000);
await page.screenshot({ path: 'shots/20-many-dashboard.png', fullPage: true });
const rowsInitial = await page.locator('section[aria-label="Activity highlights"] tbody tr').count();
assert(rowsInitial === 15, `first page of highlights should list 15 rows, got ${rowsInitial}`);
await page.getByRole('button', { name: /Show more/ }).click();
await page.getByLabel('Search highlights').fill('Activity 2');
await page.waitForFunction(() => document.querySelectorAll('section[aria-label="Activity highlights"] tbody tr').length <= 7, null, { timeout: 5000 }).catch(() => {});
const searched = await page.locator('section[aria-label="Activity highlights"] tbody tr').count();
assert(searched === 7, `search "Activity 2" should match 11 -> 7 rows (20-26), got ${searched}`);
await page.getByLabel('Search highlights').fill('');
await page.getByLabel('Group by category').check();
await page.locator('tr.group-row').first().waitFor();
await page.getByLabel('Category', { exact: true }).selectOption('Health');
await page.waitForTimeout(300);
step('many activities: pagination, search, grouping and category filter work');

// customize highlights
await page.getByRole('button', { name: 'Customize highlights' }).click();
const dlg = page.locator('dialog[open]');
await dlg.getByRole('group', { name: 'Highlighted activities' }).getByText('Activity 01', { exact: true }).click();
await dlg.getByRole('group', { name: 'Highlighted activities' }).getByText('Activity 02', { exact: true }).click();
await dlg.getByRole('button', { name: 'Save highlights' }).click();
await page.getByText('Dashboard highlights saved').waitFor();
await page.getByLabel('Category', { exact: true }).selectOption('all');
await page.waitForTimeout(300);
assert((await page.locator('section[aria-label="Activity highlights"] tbody tr:not(.group-row)').count()) === 2, 'only chosen highlights should show');
step('customized dashboard highlights persist and apply');
await page.getByRole('button', { name: 'Customize highlights' }).click();
await page.locator('dialog[open]').getByRole('button', { name: 'Show all active' }).click();
await page.getByText('Showing all active activities', { exact: true }).waitFor();

// log page with many activities
await page.goto(BASE + '/log');
await page.getByLabel('Search activities').fill('Activity 1');
await page.waitForTimeout(200);
await page.getByRole('button', { name: /Same as yesterday/ }).click();
await page.screenshot({ path: 'shots/21-many-log.png', fullPage: false });
step('log page: search + same-as-yesterday filter with many activities');

// rename keeps history
await page.goto(BASE + '/activities');
const before = created.find((a) => a.name === 'Activity 01');
await page.goto(`${BASE}/activities/${before.id}`);
await page.getByText('days logged (12 months)').waitFor();
const daysBefore = await page.locator('.kpi .v').first().innerText();
await page.goto(BASE + '/activities');
await page.getByRole('button', { name: 'Edit Activity 01' }).click();
await page.getByLabel('Activity name').fill('Deep work');
await page.getByRole('button', { name: 'Save changes' }).click();
await page.getByText('Activity updated').last().waitFor();
await page.goto(`${BASE}/activities/${before.id}`);
await page.getByRole('heading', { name: 'Deep work' }).waitFor();
await page.getByText('days logged (12 months)').waitFor();
assert((await page.locator('.kpi .v').first().innerText()) === daysBefore, 'history must survive a rename');
step(`rename keeps history (${daysBefore} logged days)`);

// duration minutes <-> hours is display-only
await page.goto(BASE + '/activities');
await page.getByRole('button', { name: 'Edit Deep work' }).click();
await page.getByText('Time unit').waitFor();
await page.getByRole('button', { name: 'Hours' }).click();
await page.getByText('Past entries keep their exact length').waitFor();
await page.getByRole('button', { name: 'Save changes' }).click();
await page.getByText('Activity updated').last().waitFor();
r = await call(A.token, `activity_entries?activity_id=eq.${before.id}&select=value&order=entry_date.desc&limit=1`);
const afterSwitch = (await r.json())[0].value;
const expected = entries.filter((e) => e.activity_id === before.id).sort((a, b) => b.entry_date.localeCompare(a.entry_date))[0].value;
assert(afterSwitch === expected, `stored minutes must not change (${afterSwitch} vs ${expected})`);
step('switching minutes/hours does not rewrite stored values');

// count unit relabel needs explicit acknowledgement
const countAct = created.find((a) => a.tracking_type === 'count');
await page.getByRole('button', { name: `Edit ${countAct.name}` }).click();
await page.getByLabel('Unit', { exact: true }).fill('chapters');
await page.getByRole('button', { name: 'Save changes' }).click();
await page.getByText('Please confirm that past entries will be relabelled').waitFor();
await page.screenshot({ path: 'shots/22-relabel-confirm.png' });
await page.getByRole('checkbox', { name: /past entr/ }).check();
await page.getByRole('button', { name: 'Save changes' }).click();
await page.getByText('Activity updated').last().waitFor();
step('count unit change requires confirmation');

// tracking type is locked in the UI and in the database
await page.getByRole('button', { name: `Edit ${countAct.name}` }).click();
await page.getByText('The tracking type is locked').waitFor();
assert(await page.getByRole('radio', { name: /^Checkbox/ }).isDisabled(), 'other types disabled');
await page.keyboard.press('Escape');
r = await call(A.token, `activities?id=eq.${countAct.id}`, { method: 'PATCH', body: JSON.stringify({ tracking_type: 'checkbox', unit: null, daily_target: null }) });
const body = await r.text();
assert(!r.ok && body.includes('Tracking type cannot be changed'), 'DB must reject a type change once entries exist: ' + body);
step('tracking type locked by UI and database');

// archive + restore
await page.getByRole('button', { name: 'Archive Activity 02' }).click();
await page.getByText('archived. History is kept').waitFor();
await page.getByRole('button', { name: 'Show', exact: true }).click();
await page.getByRole('button', { name: 'Restore Activity 02' }).click();
await page.getByText('"Activity 02" restored').waitFor();
step('archive and restore work');

/* ---------------- user B: isolation ---------------- */
const B = await newUser('bob');
await B.page.getByText('Nothing yet.').waitFor();
for (const t of ['activities', 'activity_entries', 'streak_rules']) {
  const rows = await (await call(B.token, `${t}?select=id`)).json();
  assert(Array.isArray(rows) && rows.length === 0, `Bob must not see Alice's ${t}`);
}
let res = await call(B.token, `activities?id=eq.${before.id}`, { method: 'PATCH', body: JSON.stringify({ name: 'pwned' }) });
assert((await res.json()).length === 0, 'Bob cannot rename Alice\'s activity');
res = await call(B.token, `activities?id=eq.${before.id}`, { method: 'DELETE' });
assert((await res.json()).length === 0, 'Bob cannot delete Alice\'s activity');
res = await call(B.token, 'activity_entries', { method: 'POST', body: JSON.stringify({ activity_id: before.id, entry_date: day(0), value: 5 }) });
assert(!res.ok, "Bob cannot log against Alice's activity");
res = await call(B.token, 'activity_entries', { method: 'POST', body: JSON.stringify({ user_id: created[0].user_id, activity_id: before.id, entry_date: day(0), value: 5 }) });
assert(!res.ok, 'Bob cannot spoof the owner');
await B.page.getByRole('button', { name: 'Create my own activity' }).click();
await B.page.getByLabel('Activity name').fill('Activity 02');
await B.page.getByRole('button', { name: 'Create activity' }).click();
await B.page.getByText('"Activity 02" created').waitFor();
step('two users: separate lists, same names allowed, cross-user reads/writes rejected');

const after = await (await call(A.token, `activities?id=eq.${before.id}&select=name`)).json();
assert(after[0].name === 'Deep work', "Alice's data is untouched");

console.log(errors.length ? `\nBROWSER ERRORS:\n${errors.join('\n')}` : '\nno page errors');
await browser.close();
