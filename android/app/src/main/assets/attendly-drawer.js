// APK-only presentation. Keep the original React controls and their handlers.
(function () {
  'use strict';
  if (location.origin !== 'https://klcampus.codedev.co.in' || window.__attendlyMobileDrawer) return;
  // The hosted app also reads this flag to suppress its APK download link.
  window.__attendlyMobileDrawer = true;

  const root = document.documentElement;
  const preferredOrder = [
    'Overview',
    'Timetable',
    'Attendance',
    'Bunk Planner',
    'Internal Marks',
    'CGPA',
    'Exam Seating',
    'Fee Payments',
    'Profile',
    'Settings',
  ];
  const appearanceKey = 'klattendly.appearance.v1';
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  const byName = name => '.at-side-nav button[data-kl-tab="' + name + '"]';
  let theme = 'system';
  let lastActive = null;

  try {
    const saved = localStorage.getItem(appearanceKey);
    if (['light', 'dark', 'system'].includes(saved)) theme = saved;
  } catch (_) { /* Storage may be disabled. */ }

  function applyTheme() {
    const resolved = theme === 'system' ? (systemDark.matches ? 'dark' : 'light') : theme;
    root.dataset.klGlass = resolved;
    root.dataset.theme = resolved;
    if (root.style) root.style.colorScheme = resolved;
  }
  applyTheme();
  if (systemDark.addEventListener) systemDark.addEventListener('change', applyTheme);
  else if (systemDark.addListener) systemDark.addListener(applyTheme);

  function addAppearance(settings) {
    if (!settings || settings.querySelector('.kl-appearance') || settings.querySelector('.at-appearance-group')) return;
    const label = document.createElement('label');
    label.className = 'kl-appearance';
    label.textContent = 'Appearance';
    const select = document.createElement('select');
    for (const name of ['System', 'Light', 'Dark']) {
      select.add(new Option(name, name.toLowerCase()));
    }
    select.value = theme;
    select.addEventListener('change', () => {
      theme = select.value;
      applyTheme();
      try { localStorage.setItem(appearanceKey, theme); } catch (_) {}
    });
    label.appendChild(select);
    // This control applies instantly, independently of the hosted settings form.
    settings.insertBefore(label, settings.querySelector('.at-settings-form'));
  }

  function tuneIcon(button, name) {
    const d = name === 'Overview' ? 'M3 10l9-7 9 7v11h-6v-7H9v7H3z'
      : name === 'Attendance' ? 'M4 20v-7m5 7V8m5 12V4m5 16V10'
      : name === 'Bunk Planner' ? 'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z' : null;
    if (!d || button.querySelector('.kl-icon')) return;
    const ns = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(ns, 'svg');
    icon.setAttribute('class', 'kl-icon');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    icon.appendChild(path);
    button.prepend(icon);
  }

  function refresh() {
    const app = document.querySelector('.at-app');
    if (!app) {
      lastActive = null;
      return;
    }
    const buttons = Array.from(app.querySelectorAll('.at-sidebar .at-side-nav button.at-nav-item'));
    const active = buttons.find(button => button.getAttribute('aria-current') === 'page')
      || buttons.find(button => button.classList.contains('active'));
    const names = buttons.map(button => {
      const label = button.querySelector('span:not(.at-nav-active-dot):not(.at-beta-badge)');
      return label ? label.textContent.trim() : '';
    });
    // Mount flexibly across hosted builds (e.g., 9 or 10 tabs) as long as core navigation exists.
    const hasCoreTabs = buttons.length >= 5 && names.includes('Overview') && names.includes('Settings');
    if (!active || !hasCoreTabs) {
      app.removeAttribute('data-kl-dock');
      lastActive = null;
      return;
    }
    buttons.forEach((button, i) => {
      const name = names[i];
      if (button.dataset.klTab !== name) {
        button.dataset.klTab = name;
        button.setAttribute('aria-label', name);
        button.title = name;
        const knownOrder = preferredOrder.indexOf(name);
        button.style.order = String(knownOrder >= 0 ? knownOrder : preferredOrder.length + i);
      }
      if (button.hasAttribute('data-kl-selected') !== (button === active)) {
        if (button === active) button.setAttribute('data-kl-selected', '');
        else button.removeAttribute('data-kl-selected');
      }
      tuneIcon(button, name);
    });
    const current = active.dataset.klTab;
    if (app.dataset.klDock !== current) app.dataset.klDock = current;
    if (lastActive && lastActive !== active) {
      // Preserve scroll positions when the React workspace manages chronological history itself.
      if (typeof window.__attendlyHandleBack !== 'function') {
        const pane = app.querySelector('.at-workspace');
        if (pane) pane.scrollTop = 0;
        else window.scrollTo(0, 0);
      }
    }
    lastActive = active;

    // Only reuse a percentage which the authenticated page has actually rendered.
    const stat = app.querySelector('.at-home-stat--attendance');
    if (stat) {
      const bar = stat.querySelector('.at-home-attendance-track > div');
      const width = bar && bar.style.width;
      const progress = width && /^\d+(?:\.\d+)?%$/.test(width) ? width : '0%';
      if (stat.style.getPropertyValue('--kl-progress') !== progress) {
        stat.style.setProperty('--kl-progress', progress);
      }
    }
    addAppearance(app.querySelector('.at-settings'));
  }

  // Fallback chronological drawer back helper for older hosted builds without __attendlyHandleBack.
  window.__attendlyCloseDrawer = function () {
    if (typeof window.__attendlyHandleBack === 'function') {
      return window.__attendlyHandleBack() === 'HANDLED';
    }
    const app = document.querySelector('.at-app[data-kl-dock]');
    if (!app) {
      const closeModal = document.querySelector('.at-captcha-modal-close');
      if (closeModal && !closeModal.disabled) {
        closeModal.click();
        return true;
      }
      return false;
    }
    if (app.dataset.klDock === 'Overview' || app.querySelector('[aria-modal="true"],dialog[open]')) return false;
    const home = app.querySelector(byName('Overview'));
    if (!home || home.disabled) return false;
    home.click();
    return true;
  };

  let queued = false;
  function schedule() {
    if (queued || document.hidden) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; refresh(); });
  }

  if (typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) schedule();
    });
  }

  if (document.body) refresh();
  else if (typeof document.addEventListener === 'function') {
    document.addEventListener('DOMContentLoaded', refresh, { once: true });
  }

  new MutationObserver(schedule).observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-current', 'class'],
  });
})();
