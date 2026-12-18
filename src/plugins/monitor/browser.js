function normalize(value) {
  try {
    const url = new URL(value.includes('://') ? value : 'https://' + value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export async function navigateScreenUrl(value, mediaSource, onPlay, navigate) {
  const url = normalize(value.trim());
  if (!url) return false;
  const media = mediaSource(url);
  if (onPlay && media && media.kind !== 'video') return !!(await onPlay(url));
  return navigate(url);
}

export function createScreenBrowser(initialUrl, { t, mediaSource, onShare, onUnshare, onCapture, onPlay }) {
  const input = initialUrl.trim();
  const initial = input ? normalize(input) : '';
  if (initial === null) return false;
  const root = document.createElement('div');
  root.className = 'screen-browser';
  const tabs = document.createElement('div');
  tabs.className = 'screen-browser-tabs';
  const form = document.createElement('form');
  const address = document.createElement('input');
  address.type = 'text';
  address.addEventListener('keydown', event => { if (event.key !== 'Escape') event.stopPropagation(); });
  address.addEventListener('keyup', event => event.stopPropagation());
  address.setAttribute('aria-label', t('video-player.url'));
  const views = document.createElement('div');
  views.className = 'screen-browser-views';
  const entries = [];
  let active;
  function button(label, run) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label; b.onclick = run;
    return b;
  }
  function activate(entry) {
    active = entry;
    for (const item of entries) {
      item.frame.hidden = item !== entry || !item.url;
      item.home.hidden = item !== entry || !!item.url;
      item.tab.setAttribute('aria-pressed', String(item === entry));
    }
    address.value = entry.url;
    refreshBrowser();
  }
  async function navigateUser(entry, value) {
    return navigateScreenUrl(value, mediaSource, onPlay, url => navigate(entry, url));
  }
  function navigate(entry, value, record = true) {
    const url = normalize(value.trim());
    if (!url) return false;
    if (record && entry.history[entry.index] !== url) {
      entry.history.splice(entry.index + 1);
      entry.history.push(url);
      entry.index = entry.history.length - 1;
    }
    entry.url = url;
    entry.home.hidden = true;
    entry.frame.hidden = false;
    const media = mediaSource(url);
    const destination = media && media.kind !== 'video' ? media.url : url;
    // Same-origin pages could remove their own sandbox. External pages
    // retain the normal origin privileges needed for storage and login.
    const sameOrigin = new URL(destination).origin === location.origin;
    entry.frame.setAttribute('sandbox', sameOrigin
      ? 'allow-scripts allow-forms allow-popups'
      : 'allow-scripts allow-same-origin allow-forms allow-popups allow-pointer-lock allow-downloads allow-modals allow-presentation allow-popups-to-escape-sandbox');
    entry.frame.src = destination;
    entry.label.textContent = new URL(url).hostname;
    entry.tab.title = url;
    entry.icon.hidden = true;
    entry.fallback.hidden = false;
    entry.icon.removeAttribute('src');
    address.value = url;
    refreshBrowser();
    return true;
  }
  function add(url) {
    const frame = document.createElement('iframe');
    frame.title = t('video-player.browser');
    // Match Clubroom for external sites, but never combine scripts and
    // same-origin privileges for pages served by the host application.
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-pointer-lock allow-downloads allow-modals allow-presentation allow-popups-to-escape-sandbox');
    frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture; clipboard-read; clipboard-write';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    const entry = { frame, url, history: [], index: -1, zoom: 100, tab: button('', () => activate(entry)) };
    entry.label = document.createElement('span');
    entry.icon = document.createElement('img');
    entry.icon.alt = '';
    entry.icon.width = 16;
    entry.icon.height = 16;
    entry.icon.hidden = true;
    entry.fallback = document.createElement('span');
    entry.fallback.textContent = '◎';
    entry.fallback.setAttribute('aria-hidden', 'true');
    entry.icon.onerror = () => { entry.icon.hidden = true; entry.fallback.hidden = false; };
    entry.tab.append(entry.fallback, entry.icon, entry.label);
    frame.addEventListener('load', () => {
      try {
        const doc = frame.contentDocument;
        if (!doc) return;
        const title = doc.title.trim();
        if (title) {
          entry.label.textContent = title;
          entry.tab.title = title;
        }
        const href = doc.querySelector('link[rel~="icon"]')?.href;
        if (href && new URL(href).protocol === 'https:') {
          entry.icon.src = href;
          entry.icon.hidden = false;
          entry.fallback.hidden = true;
        }
      } catch { /* Cross-origin pages retain their hostname fallback. */ }
    });
    entry.home = document.createElement('div');
    entry.home.className = 'screen-browser-home';
    const homeForm = document.createElement('form');
    const homeAddress = document.createElement('input');
    homeAddress.type = 'text';
    homeAddress.inputMode = 'url';
    homeAddress.placeholder = 'https://';
    homeAddress.setAttribute('aria-label', t('video-player.url'));
    homeAddress.addEventListener('keydown', event => { if (event.key !== 'Escape') event.stopPropagation(); });
    homeAddress.addEventListener('keyup', event => event.stopPropagation());
    const homeGo = document.createElement('button');
    homeGo.type = 'submit';
    homeGo.textContent = t('video-player.navigate');
    homeForm.append(homeAddress, homeGo);
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    status.className = 'screen-browser-home-status';
    const report = ok => { status.textContent = ok ? '' : t('video-player.failed'); };
    homeForm.onsubmit = async event => { event.preventDefault(); report(await navigateUser(entry, homeAddress.value)); };
    entry.home.append(homeForm);
    const actions = document.createElement('div');
    actions.className = 'screen-browser-home-actions';
    if (onPlay) actions.append(button(t('video-player.play'), async () => report(await onPlay(homeAddress.value || address.value))));
    if (onCapture) actions.append(button(t('video-player.captureSource'), async () => report(await onCapture())));
    entry.home.append(actions, status);
    entries.push(entry);
    tabs.insertBefore(entry.tab, plus);
    views.append(frame, entry.home);
    if (url) navigate(entry, url);
    else entry.label.textContent = t('video-player.newTab');
    activate(entry);
  }
  const plus = button('+', () => { if (entries.length < 8) add(''); });
  tabs.append(plus);
  const close = button('×', () => {
    if (entries.length <= 1) return;
    const index = entries.indexOf(active);
    active.frame.remove(); active.home.remove(); active.tab.remove(); entries.splice(index, 1);
    activate(entries[Math.max(0, index - 1)]);
  });
  const reload = button('↻', () => { active.frame.src = active.frame.src; });
  const external = button('↗', () => window.open(active.url, '_blank', 'noopener,noreferrer'));
  external.title = t('video-player.external');
  reload.title = t('video-player.reload');
  const back = button('←', () => { if (active.index > 0) navigate(active, active.history[--active.index], false); });
  const forward = button('→', () => { if (active.index + 1 < active.history.length) navigate(active, active.history[++active.index], false); });
  const zoomLabel = document.createElement('output');
  function zoom(delta) {
    active.zoom = Math.max(50, Math.min(200, active.zoom + delta));
    refreshBrowser();
  }
  const minus = button('−', () => zoom(-10));
  const larger = button('+', () => zoom(10));
  function refreshBrowser() {
    if (!active) return;
    reload.disabled = !active.url;
    external.disabled = !active.url;
    back.disabled = active.index <= 0;
    forward.disabled = active.index >= active.history.length - 1;
    zoomLabel.value = active.zoom + '%';
    active.frame.style.width = 10000 / active.zoom + '%';
    active.frame.style.height = 10000 / active.zoom + '%';
    active.frame.style.transform = 'scale(' + active.zoom / 100 + ')';
    active.frame.style.transformOrigin = 'top left';
    close.disabled = entries.length <= 1;
    plus.disabled = entries.length >= 8;
  }
  function iconButton(button, icon, label) {
    const symbol = document.createElement('i');
    symbol.className = 'fa-solid ' + icon;
    symbol.setAttribute('aria-hidden', 'true');
    button.replaceChildren(symbol);
    button.title = label;
    button.setAttribute('aria-label', label);
    button.classList.add('browser-icon-button');
  }
  iconButton(back, 'fa-arrow-left', t('video-player.back'));
  iconButton(forward, 'fa-arrow-right', t('video-player.forward'));
  iconButton(reload, 'fa-rotate-right', t('video-player.reload'));
  iconButton(external, 'fa-arrow-up-right-from-square', t('video-player.external'));
  iconButton(close, 'fa-xmark', t('video-player.closeTab'));
  iconButton(plus, 'fa-plus', t('video-player.newTab'));
  iconButton(minus, 'fa-minus', t('video-player.zoomOut'));
  iconButton(larger, 'fa-plus', t('video-player.zoomIn'));
  address.placeholder = 'https://';
  address.autocomplete = 'off';
  address.spellcheck = false;
  address.inputMode = 'url';
  const go = document.createElement('button');
  go.type = 'submit';
  iconButton(go, 'fa-arrow-right-to-bracket', t('video-player.navigate'));
  const tools = document.createElement('div');
  tools.className = 'screen-browser-tools';
  tools.append(minus, zoomLabel, larger, external, close);
  const menu = document.createElement('details');
  menu.className = 'screen-browser-menu';
  const summary = document.createElement('summary');
  summary.title = 'Menu';
  summary.setAttribute('aria-label', 'Menu');
  const dots = document.createElement('i');
  dots.className = 'fa-solid fa-ellipsis-vertical';
  dots.setAttribute('aria-hidden', 'true');
  summary.append(dots);
  menu.append(summary, tools);
  form.append(back, forward, reload, address, go, menu);
  root.addEventListener('pointerdown', event => {
    if (!menu.contains(event.target)) menu.open = false;
  });
  views.addEventListener('pointerenter', () => { menu.open = false; });
  if (onShare) {
    const share = button(t('video-player.shareUrl'), () => onShare(active.url));
    tools.append(share);
  }
  if (onUnshare) tools.append(button(t('video-player.unshareUrl'), onUnshare));
  form.onsubmit = async event => { event.preventDefault(); await navigateUser(active, address.value); };
  const collapse = button('', () => setCollapsed(true));
  iconButton(collapse, 'fa-chevron-up', t('video-player.collapseChrome'));
  const expand = button('', () => setCollapsed(false));
  iconButton(expand, 'fa-chevron-down', t('video-player.expandChrome'));
  expand.classList.add('screen-browser-expand');
  expand.hidden = true;
  function setCollapsed(value) {
    menu.open = false;
    root.classList.toggle('chrome-collapsed', value);
    tabs.hidden = value;
    form.hidden = value;
    expand.hidden = !value;
    (value ? expand : collapse).focus();
  }
  form.append(collapse);
  root.append(tabs, form, views, expand);
  add(initial);
  return { root, initial };
}

