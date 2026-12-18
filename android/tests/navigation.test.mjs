// Minimal hosted-navigation fixture. No network requests or student accounts.
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const script = readFileSync(new URL('../app/src/main/assets/attendly-drawer.js', import.meta.url), 'utf8');
const names = ['Overview', 'Timetable', 'Attendance', 'Bunk Planner', 'Internal Marks', 'CGPA', 'Exam Seating', 'Fee Payments', 'Profile', 'Settings'];

function fixture(origin = 'https://klcampus.codedev.co.in') {
  const state = { signedIn: false, index: 0, scrolls: 0, modal: false };
  const stat = { style: {
    getPropertyValue: key => stat[key],
    setProperty: (key, value) => { stat[key] = value; }
  }, querySelector: () => state.bar };
  const buttons = names.map((name, i) => ({
    dataset: {}, style: {}, attrs: new Map(), icons: [],
    querySelector(selector) {
      return selector === '.kl-icon' ? this.icons[0] : { textContent: name };
    },
    prepend(value) { this.icons.push(value); },
    getAttribute(key) {
      return key === 'aria-current' && state.index === i ? 'page' : this.attrs.get(key);
    },
    setAttribute(key, value) { this.attrs.set(key, value); },
    removeAttribute(key) { this.attrs.delete(key); },
    hasAttribute(key) { return this.attrs.has(key); },
    click() { state.index = i; state.update(); },
  }));
  const app = {
    dataset: {}, querySelectorAll: () => buttons,
    removeAttribute(key) { if (key === 'data-kl-dock') delete this.dataset.klDock; },
    querySelector(key) {
      if (key === '.at-workspace') return { set scrollTop(value) { assert.equal(value, 0); state.scrolls++; } };
      if (key.includes('aria-modal')) return state.modal;
      if (key.includes('data-kl-tab="Overview"')) return buttons[0];
      if (key === '.at-home-stat--attendance') return state.index === 0 ? stat : null;
      return null;
    }
  };
  const document = {
    documentElement: { dataset: {} }, body: {},
    querySelector: () => state.signedIn ? app : null,
    createElementNS: () => ({ setAttribute() {}, appendChild() {} })
  };
  const window = { matchMedia: () => ({ matches:false }), scrollTo: () => assert.fail("Scrolled outer document") };
  const context = vm.createContext({
    document, window, location: { origin }, requestAnimationFrame: callback => callback(),
    MutationObserver: class { constructor(callback) { state.update = callback; } observe() {} },
  });
  state.run = () => vm.runInContext(script, context);
  state.run();
  return { state, buttons, window, app, stat };
}

test('only the Attendly origin mounts enhancements', () => {
  const { window, state } = fixture('https://example.org');
  assert.equal(window.__attendlyMobileDrawer, undefined);
  assert.equal(state.update, undefined);
});

test('no dock at sign-in, six accessible actions after mount, exactly one expanded', () => {
  const { state, buttons, app, window } = fixture();
  assert.equal(app.dataset.klDock, undefined);
  assert.equal(window.__attendlyCloseDrawer(), false);
  state.signedIn = true;
  state.update();
  state.run();
  assert.deepEqual(buttons.map(b => b.attrs.get('aria-label')), names);
  for (const [i, button] of buttons.entries()) {
    button.click();
    assert.equal(app.dataset.klDock, names[i]);
    assert.deepEqual(buttons.filter(b => b.hasAttribute('data-kl-selected')), [button]);
  }
  assert.equal(state.scrolls, 9);
  assert.deepEqual(buttons.map(b => b.icons.length), [1,0,1,1,0,0,0,0,0,0]);
  state.signedIn = false;
  state.update();
  assert.equal(window.__attendlyCloseDrawer(), false);
});

test('Back defers for modal dialogs and returns to Overview once', () => {
  const { state, buttons, window } = fixture();
  state.signedIn = true;
  buttons[3].click();
  state.modal = true;
  assert.equal(window.__attendlyCloseDrawer(), false);
  state.modal = false;
  assert.equal(window.__attendlyCloseDrawer(), true);
  assert.equal(state.index, 0);
  assert.equal(window.__attendlyCloseDrawer(), false);
});

test('original site navigation survives an unexpected menu', () => {
  const { state, buttons, app } = fixture();
  state.signedIn = true;
  state.update();
  assert.equal(app.dataset.klDock, 'Overview');
  // Hosted build with 9 tabs (omitting Bunk Planner) still mounts dock dynamically!
  buttons.splice(3, 1);
  state.update();
  assert.equal(app.dataset.klDock, 'Overview');
  // Genuinely unrecognized / broken menu (< 5 items) backs off cleanly
  buttons.length = 3;
  state.update();
  assert.equal(app.dataset.klDock, undefined);
});

test('fallback web mobile dock is only hidden when native Android dock mounts', () => {
  const themeCss = readFileSync(new URL('../app/src/main/assets/attendly-theme.css', import.meta.url), 'utf8');
  assert.match(themeCss, /\[data-kl-dock\]\s*\.at-mobile-dock/);
  assert.doesNotMatch(themeCss, /\[data-kl-glass\]\s*\.at-mobile-dock/);
});

test('ring uses the rendered percentage and clears when data disappears', () => {
  const { state, stat } = fixture();
  state.signedIn = true;
  state.bar = { style: { width: '73.17%' } };
  state.update();
  assert.equal(stat['--kl-progress'], '73.17%');
  state.bar = null;
  state.update();
  assert.equal(stat['--kl-progress'], '0%');
});

test('Back dismisses CAPTCHA modal on login screen and remembers credentials across sign out', () => {
  let closed = false;
  const closeButton = { disabled: false, click() { closed = true; } };
  const doc = {
    documentElement: { dataset: {} },
    body: {},
    querySelector(selector) {
      if (selector === '.at-captcha-modal-close') return closed ? null : closeButton;
      return null;
    },
    createElementNS: () => ({ setAttribute() {}, appendChild() {} }),
  };
  const win = { matchMedia: () => ({ matches: false }), scrollTo() {} };
  const ctx = vm.createContext({
    document: doc,
    window: win,
    location: { origin: 'https://klcampus.codedev.co.in' },
    requestAnimationFrame: cb => cb(),
    MutationObserver: class { observe() {} },
  });
  vm.runInContext(script, ctx);
  assert.equal(win.__attendlyCloseDrawer(), true);
  assert.equal(closed, true);
  assert.equal(win.__attendlyCloseDrawer(), false);

  const rememberScript = readFileSync(new URL('../app/src/main/assets/attendly-remember.js', import.meta.url), 'utf8');
  assert.doesNotMatch(rememberScript, /Sign out"\)\)\)\{candidate=null;put\(''\)/);
  const themeCss = readFileSync(new URL('../app/src/main/assets/attendly-theme.css', import.meta.url), 'utf8');
  assert.match(themeCss, /\.at-captcha-modal-backdrop/);
  assert.match(themeCss, /\.at-captcha-modal\b/);
});

test('MainActivity integrates AndroidX OnBackPressedDispatcher, keyboard check, and double-back toast', () => {
  const java = readFileSync(
    new URL('../app/src/main/java/in/voidtech/attendly/MainActivity.java', import.meta.url),
    'utf8',
  );
  const manifest = readFileSync(new URL('../app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  assert.match(java, /extends ComponentActivity/);
  assert.match(java, /getOnBackPressedDispatcher\(\)\.addCallback/);
  assert.match(java, /dismissSoftKeyboardIfVisible/);
  assert.match(java, /Press back again to exit/);
  assert.match(java, /DOUBLE_BACK_EXIT_MS = 2000L/);
  assert.match(java, /__attendlyHandleBack/);
  assert.match(java, /clearHistory\(\)/);
  assert.match(java, /FLAG_HARDWARE_ACCELERATED/);
  assert.match(java, /preferredDisplayModeId/);
  assert.match(java, /setPerformanceMode/);
  assert.match(java, /performHaptic/);
  assert.match(java, /onTrimMemory/);
  assert.match(manifest, /android:enableOnBackInvokedCallback="true"/);
  assert.match(manifest, /android:hardwareAccelerated="true"/);
  assert.match(manifest, /android:configChanges=/);
});

test('APK navigation ignores sibling BETA badge span and themes Internal Marks BETA notice', () => {
  assert.match(script, /span:not\(\.at-nav-active-dot\):not\(\.at-beta-badge\)/);
  const themeCss = readFileSync(new URL('../app/src/main/assets/attendly-theme.css', import.meta.url), 'utf8');
  assert.match(themeCss, /\.at-beta-badge/);
  assert.match(themeCss, /\.at-marks-beta-notice/);
});

test('Android native notifications implement 6 channels, BootReceiver, runtime permissions, and logout cancellation', () => {
  const manifest = readFileSync(new URL('../app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  const helper = readFileSync(
    new URL('../app/src/main/java/in/voidtech/attendly/AttendlyNotificationHelper.java', import.meta.url),
    'utf8',
  );
  const receiver = readFileSync(
    new URL('../app/src/main/java/in/voidtech/attendly/AttendlyNotificationReceiver.java', import.meta.url),
    'utf8',
  );
  const java = readFileSync(
    new URL('../app/src/main/java/in/voidtech/attendly/MainActivity.java', import.meta.url),
    'utf8',
  );

  assert.match(manifest, /android\.permission\.POST_NOTIFICATIONS/);
  assert.match(manifest, /android\.permission\.RECEIVE_BOOT_COMPLETED/);
  assert.match(manifest, /AttendlyNotificationReceiver/);
  assert.match(manifest, /android\.intent\.action\.BOOT_COMPLETED/);
  assert.match(manifest, /android\.intent\.action\.TIMEZONE_CHANGED/);

  for (const chName of [
    'Class Reminders',
    'Exam Alerts',
    'Attendance Alerts',
    'Academic Updates',
    'Fee Reminders',
    'App Updates',
  ]) {
    assert.match(helper, new RegExp(chName));
  }
  assert.match(helper, /VISIBILITY_PRIVATE/);
  assert.match(helper, /setPublicVersion/);
  assert.match(helper, /cancelAllForLogout/);
  assert.match(helper, /canScheduleExactAlarms/);
  assert.match(helper, /setAndAllowWhileIdle/);
  assert.doesNotMatch(helper, /startForeground/);

  assert.match(receiver, /ACTION_FIRE_REMINDER/);
  assert.match(receiver, /rescheduleFromStorage/);
  assert.match(java, /getNotificationCapabilitiesJson/);
  assert.match(java, /requestNotificationPermission/);
  assert.match(java, /showNativeNotification/);
  assert.match(java, /syncScheduledReminders/);
  assert.match(java, /cancelAllNotifications/);
  assert.match(java, /__attendlyOpenNotificationTarget/);
  assert.match(java, /AttendlyNotificationHelper\.cancelAllForLogout/);
});

test('APK bottom dock mounts even when hosted nav omits Download Android App or adds new tabs, and CSS preserves fallback dock', () => {
  const hostedNames = ['Overview', 'Timetable', 'Attendance', 'Bunk Planner', 'Internal Marks', 'CGPA', 'Exam Seating', 'Fee Payments', 'Profile', 'Settings'];
  const state = { index: 0 };
  const buttons = hostedNames.map((name, i) => ({
    dataset: {}, style: {}, attrs: new Map(), icons: [],
    querySelector(selector) {
      return selector === '.kl-icon' ? this.icons[0] : { textContent: name };
    },
    prepend(value) { this.icons.push(value); },
    getAttribute(key) {
      return key === 'aria-current' && state.index === i ? 'page' : this.attrs.get(key);
    },
    setAttribute(key, value) { this.attrs.set(key, value); },
    removeAttribute(key) { this.attrs.delete(key); },
    hasAttribute(key) { return this.attrs.has(key); },
    click() { state.index = i; },
  }));
  const app = {
    dataset: {},
    querySelectorAll: () => buttons,
    removeAttribute(key) { if (key === 'data-kl-dock') delete this.dataset.klDock; },
    querySelector: () => null,
  };
  const doc = {
    documentElement: { dataset: {} },
    body: {},
    querySelector: () => app,
    createElementNS: () => ({ setAttribute() {}, appendChild() {} }),
  };
  const win = { matchMedia: () => ({ matches: false }), scrollTo() {} };
  const ctx = vm.createContext({
    document: doc,
    window: win,
    location: { origin: 'https://klcampus.codedev.co.in' },
    requestAnimationFrame: cb => cb(),
    MutationObserver: class { observe() {} },
  });
  vm.runInContext(script, ctx);

  assert.equal(app.dataset.klDock, 'Overview');
  assert.equal(buttons[0].dataset.klTab, 'Overview');
  assert.equal(buttons[buttons.length - 1].dataset.klTab, 'Settings');

  const themeCss = readFileSync(new URL('../app/src/main/assets/attendly-theme.css', import.meta.url), 'utf8');
  assert.doesNotMatch(themeCss, /\[data-kl-glass\]\s+\.at-mobile-dock/);
  assert.match(themeCss, /\[data-kl-dock\]\s+\.at-mobile-dock/);

  const mainJava = readFileSync(
    new URL('../app/src/main/java/in/voidtech/attendly/MainActivity.java', import.meta.url),
    'utf8',
  );
  assert.match(mainJava, /getPackageManager\(\)\.getPackageInfo/);
  assert.match(mainJava, /\\"versionName\\":%s/);
  assert.match(mainJava, /\\"versionCode\\":%d/);
});
