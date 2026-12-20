import { currentLanguage, onLanguageChange, registerTranslations } from './i18n.js';
import { guestbookConfig } from './guestbook-config.js?v=shared-guestbook-1';
import { detectGuestbookLanguage } from './supabase/functions/_shared/guestbook-language.js?v=1';

const storageKey = 'van-gogh-gallery.reflections.v1';
const receiptKey = 'van-gogh-gallery.private-receipts.v1';
const receiptAge = 7 * 24 * 60 * 60 * 1000;
const languages = ['en', 'zh', 'und'];
const limit = 20;
const copy = {
  'Leave a reflection': '留下一句感想',
  'Leave a reflection →': '留下一句感想 →',
  'Read the guestbook': '读留言板',
  'Published reflections': '已公开的留言',
  'Your unpublished reflections': '你尚未公开的留言',
  'Only visible in this browser until published.': '公开前，仅在此浏览器可见。',
  'Load more reflections': '查看更多留言',
  'Post anonymously': '匿名留言',
  'Close guestbook': '关闭留言板',
  'Visitor Reflections': '观众留言',
  'What stays with you from Vincent’s life?': '文森特的一生，有什么留在了你心里？',
  'Nickname (optional)': '昵称（选填）',
  'Your reflection': '你的感想',
  'Save reflection': '保存留言',
  'Submit reflection': '提交留言',
  'Preview: reflections are saved only in this browser.': '预览版：留言只保存在当前浏览器。',
  'OpenAI may review your reflection and translate it if published. Please don’t include private information.': 'OpenAI 可能会审核你的留言，并为公开留言提供翻译。请勿填写私人信息。',
  'Anonymous visitor': '匿名观众',
  'No published reflections yet.': '暂时还没有公开留言。',
  'Loading reflections…': '正在加载留言…',
  'Could not load reflections. Reopen the guestbook to try again.': '暂时无法加载留言。请重新打开留言板再试。',
  'Write a reflection before submitting.': '请先写一段感想。',
  'Complete the verification before submitting.': '请完成验证后再提交。',
  'Verification could not load. Reopen the guestbook to try again.': '暂时无法加载验证。请重新打开留言板再试。',
  'Saved in this browser.': '已保存在当前浏览器。',
  'Thank you. Your reflection is awaiting review.': '谢谢你的留言。审核通过后会公开显示。',
  'Thank you. Your reflection is now public.': '谢谢你的留言。它已公开展示。',
  'Could not save your reflection. Your draft is still here.': '暂时无法保存留言，草稿仍在。',
  'Translate': '翻译',
  'Translating…': '正在翻译…',
  'Machine translation': '机器翻译',
  'Read original': '查看原文',
  'Translation is unavailable for this message in your browser.': '当前浏览器无法翻译这条留言。',
};

function textElement(tag, value, { original = false, lang } = {}) {
  const element = document.createElement(tag);
  if (original) element.setAttribute('translate', 'no');
  if (lang) element.lang = lang;
  element.textContent = value;
  return element;
}

function readLocal() {
  const entries = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  return Array.isArray(entries) ? entries : [];
}

function readReceipts() {
  try {
    const notes = JSON.parse(localStorage.getItem(receiptKey) ?? '[]');
    return Array.isArray(notes) ? notes.filter((note) => typeof note?.body === 'string'
      && Number.isFinite(note.sentAt) && note.sentAt > Date.now() - receiptAge).slice(0, 5) : [];
  } catch {
    return [];
  }
}

function api(method = 'GET', payload, cursor) {
  const options = { method, cache: 'no-store', signal: AbortSignal.timeout(method === 'POST' ? 18000 : 12000) };
  if (payload) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(payload);
  }
  const url = new URL(guestbookConfig.endpoint);
  if (cursor) url.searchParams.set('before', cursor);
  if (method === 'GET') url.searchParams.set('translations', '1');
  return fetch(url, options).then((response) => {
    if (!response.ok) throw new Error('Guestbook request failed');
    return response.json();
  });
}

let challengeScript;
function loadChallenge() {
  if (globalThis.turnstile) return Promise.resolve();
  challengeScript ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error('Verification script could not load'));
    };
    document.head.append(script);
  }).catch((error) => {
    challengeScript = undefined;
    throw error;
  });
  return challengeScript;
}

export function mountGuestbook({ onOpen, onReturn, onWallEntries } = {}) {
  for (const [english, chinese] of Object.entries(copy)) registerTranslations(english, chinese);
  const dialog = document.querySelector('#guestbook');
  const scroll = document.querySelector('.guestbook-scroll');
  const switchButton = document.querySelector('#guestbook-switch');
  const returnButton = document.querySelector('#guestbook-return');
  const form = document.querySelector('#guestbook-form');
  const name = document.querySelector('#guestbook-name');
  const anonymous = document.querySelector('#guestbook-anonymous');
  const message = document.querySelector('#guestbook-message');
  const submit = document.querySelector('#guestbook-submit');
  const feedback = document.querySelector('#guestbook-feedback');
  const list = document.querySelector('#guestbook-messages');
  const listPanel = document.querySelector('#guestbook-list');
  const listTitle = document.querySelector('#guestbook-messages-title');
  const privatePanel = document.querySelector('#guestbook-private');
  const privateTitle = document.querySelector('#guestbook-private-title');
  const privateNotes = document.querySelector('#guestbook-private-notes');
  const listStatus = document.querySelector('#guestbook-list-status');
  const more = document.querySelector('#guestbook-more');
  const challenge = document.querySelector('#guestbook-challenge');
  const shared = Boolean(guestbookConfig.endpoint && guestbookConfig.turnstileSiteKey);
  let entries = [];
  let receipts = shared ? readReceipts() : [];
  let widgetId;
  let challengeToken;
  let listVersion = 0;
  let nextPage = null;
  let saving = false;
  let wallVersion = 0;
  let wallTimer;
  const pagesInFlight = new Map();
  const translations = new Map();

  document.querySelector('#guestbook-notice').textContent = shared
    ? 'OpenAI may review your reflection and translate it if published. Please don’t include private information.'
    : 'Preview: reflections are saved only in this browser.';
  submit.textContent = shared ? 'Submit reflection' : 'Save reflection';
  returnButton.hidden = !onReturn;

  function renderReceipts(published = []) {
    const ids = new Set(published.map((note) => note.id).filter(Boolean));
    receipts = receipts.filter((note) => Date.now() - note.sentAt < receiptAge && !ids.has(note.id)).slice(0, 5);
    if (shared) {
      try {
        if (receipts.length) localStorage.setItem(receiptKey, JSON.stringify(receipts));
        else localStorage.removeItem(receiptKey);
      } catch {
        // The current tab still has the receipt if browser storage is unavailable.
      }
    }
    privateNotes.replaceChildren(...receipts.map((note) => {
      const card = document.createElement('li');
      card.className = 'guestbook-note';
      card.append(textElement('strong', note.nickname || 'Anonymous visitor', { original: Boolean(note.nickname) }),
        textElement('p', note.body, { original: true }));
      return card;
    }));
    privatePanel.hidden = receipts.length === 0;
  }

  function readableEntries(notes) {
    return notes.filter((entry) => typeof entry?.body === 'string' && languages.includes(entry.language));
  }

  function publicPage(cursor = null) {
    if (!pagesInFlight.has(cursor)) {
      pagesInFlight.set(cursor, api('GET', undefined, cursor).finally(() => pagesInFlight.delete(cursor)));
    }
    return pagesInFlight.get(cursor);
  }

  async function refreshWall() {
    const version = ++wallVersion;
    try {
      const notes = shared ? (await publicPage()).entries : readLocal();
      if (version === wallVersion && wallTimer !== undefined) {
        onWallEntries(readableEntries(notes).slice(0, 2));
      }
    } catch {
      // Keep the last visible notes on the wall if a refresh fails.
    }
  }

  function setWallActive(active) {
    if (!onWallEntries || active === (wallTimer !== undefined)) return;
    if (active) {
      wallTimer = setInterval(() => { if (!document.hidden) void refreshWall(); }, 30000);
      void refreshWall();
    } else {
      clearInterval(wallTimer);
      wallTimer = undefined;
      wallVersion++;
    }
  }

  function renderEntries() {
    const target = currentLanguage();
    list.replaceChildren(...entries.map((entry) => {
      const note = document.createElement('li');
      note.className = 'guestbook-note';
      note.append(textElement('strong', entry.nickname || 'Anonymous visitor', { original: Boolean(entry.nickname) }));
      const original = textElement('p', entry.body, { original: true, lang: entry.language });
      if (entry.translation && entry.language !== 'und' && entry.language !== target) {
        const details = document.createElement('details');
        details.append(textElement('summary', 'Read original'), original);
        note.append(
          textElement('span', 'Machine translation'),
          textElement('p', entry.translation, { original: true, lang: target }),
          details,
        );
        note.querySelector('span').className = 'guestbook-translation-label';
        return note;
      }
      note.append(original);
      if (!globalThis.Translator || !['en', 'zh'].includes(entry.language) || entry.language === target) return note;
      const key = JSON.stringify([entry.language, target, entry.body]);
      const result = document.createElement('div');
      result.dataset.translation = '';
      const renderTranslation = (translation) => {
        result.replaceChildren(textElement('p', 'Machine translation'), textElement('p', translation, { original: true, lang: target }));
      };
      note.append(result);
      if (translations.has(key)) renderTranslation(translations.get(key));
      else {
        const button = textElement('button', 'Translate');
        button.type = 'button';
        note.insertBefore(button, result);
        button.addEventListener('click', async () => {
          button.disabled = true;
          button.textContent = 'Translating…';
          result.replaceChildren();
          let translator;
          try {
            translator = await globalThis.Translator.create({ sourceLanguage: entry.language, targetLanguage: target });
            const translation = await translator.translate(entry.body);
            if (translations.size >= 40) translations.delete(translations.keys().next().value);
            translations.set(key, translation);
            renderTranslation(translation);
            button.remove();
          } catch {
            result.replaceChildren(textElement('p', 'Translation is unavailable for this message in your browser.'));
            button.disabled = false;
            button.textContent = 'Translate';
          } finally {
            translator?.destroy();
          }
        });
      }
      return note;
    }));
  }

  async function refreshTranslations(cursor, version) {
    await new Promise((resolve) => setTimeout(resolve, 1600));
    if (!dialog.open || form.hidden === false || version !== listVersion) return;
    try {
      const page = await publicPage(cursor);
      if (!dialog.open || version !== listVersion) return;
      const updated = new Map(readableEntries(page.entries).map((entry) => [entry.id, entry]));
      if (entries.some((entry) => updated.get(entry.id)?.translation && !entry.translation)) {
        entries = entries.map((entry) => updated.get(entry.id) ?? entry);
        renderEntries();
      }
      if (cursor === null && wallTimer !== undefined) onWallEntries(readableEntries(page.entries).slice(0, 2));
    } catch {
      // Keep the first response if the translation refresh fails.
    }
  }

  async function loadEntries({ append = false } = {}) {
    const cursor = append ? nextPage : null;
    if (append && cursor === null) return;
    const version = ++listVersion;
    more.disabled = true;
    if (!append) {
      entries = [];
      nextPage = null;
      more.hidden = true;
      renderEntries();
    }
    listStatus.textContent = 'Loading reflections…';
    try {
      const offset = cursor ?? 0;
      const local = shared ? null : readLocal();
      const page = shared ? await publicPage(cursor) : {
        entries: local.slice(offset, offset + limit),
        nextCursor: local.length > offset + limit ? offset + limit : null,
      };
      if (version !== listVersion) return;
      const notes = readableEntries(page.entries);
      renderReceipts(notes);
      if (!append && wallTimer !== undefined) {
        wallVersion++;
        onWallEntries(notes.slice(0, 2));
      }
      entries = append ? [...entries, ...notes] : notes;
      nextPage = page.nextCursor ?? null;
      renderEntries();
      listStatus.textContent = entries.length ? '' : 'No published reflections yet.';
      if (append && nextPage === null && document.activeElement === more) {
        listTitle.focus({ preventScroll: true });
      }
      more.hidden = nextPage === null;
      if (shared && page.translationsPending) void refreshTranslations(cursor, version);
    } catch {
      if (version === listVersion) listStatus.textContent = 'Could not load reflections. Reopen the guestbook to try again.';
    } finally {
      if (version === listVersion) more.disabled = false;
    }
  }

  async function mountChallenge() {
    if (!shared || widgetId !== undefined) return;
    challenge.hidden = false;
    try {
      await loadChallenge();
      if (!dialog.open || form.hidden || widgetId !== undefined) return;
      widgetId = globalThis.turnstile.render(challenge, {
        sitekey: guestbookConfig.turnstileSiteKey,
        action: 'guestbook',
        language: currentLanguage() === 'zh' ? 'zh-cn' : 'en',
        callback(token) { challengeToken = token; },
        'expired-callback'() { challengeToken = undefined; },
        'error-callback'() { challengeToken = undefined; },
      });
    } catch {
      feedback.textContent = 'Verification could not load. Reopen the guestbook to try again.';
    }
  }

  onLanguageChange(() => {
    if (dialog.open) renderEntries();
    if (widgetId !== undefined) {
      globalThis.turnstile.remove(widgetId);
      widgetId = undefined;
      challengeToken = undefined;
      if (dialog.open && !form.hidden) void mountChallenge();
    }
  });
  function setMode(mode, { preserveFeedback = false } = {}) {
    const writing = mode === 'write';
    dialog.dataset.mode = writing ? 'write' : 'read';
    form.hidden = !writing;
    listPanel.hidden = writing;
    if (!preserveFeedback) feedback.textContent = '';
    switchButton.textContent = writing ? 'Read the guestbook' : 'Leave a reflection →';
    scroll.scrollTop = 0;
    if (writing) {
      message.focus({ preventScroll: true });
      void mountChallenge();
    } else {
      renderReceipts();
      (privatePanel.hidden ? listTitle : privateTitle).focus({ preventScroll: true });
      void loadEntries();
    }
  }
  function syncAnonymous() {
    name.closest('label').hidden = anonymous.checked;
    name.disabled = anonymous.checked || saving;
  }
  function show(mode = 'read') {
    if (dialog.open) return;
    onOpen?.();
    dialog.showModal();
    syncAnonymous();
    setMode(mode);
  }
  document.querySelector('#guestbook-open').addEventListener('click', () => show('write'));
  document.querySelector('#guestbook-read').addEventListener('click', () => show());
  switchButton.addEventListener('click', () => setMode(form.hidden ? 'write' : 'read'));
  more.addEventListener('click', () => { void loadEntries({ append: true }); });
  anonymous.addEventListener('change', syncAnonymous);
  returnButton.addEventListener('click', () => { dialog.close(); onReturn?.(); });
  document.querySelector('#guestbook-close').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving || form.hidden) return;
    const body = message.value.trim();
    if (!body) {
      feedback.textContent = 'Write a reflection before submitting.';
      return;
    }
    if (shared && !challengeToken) {
      feedback.textContent = 'Complete the verification before submitting.';
      return;
    }
    const reflection = { nickname: anonymous.checked ? '' : name.value.trim(), body };
    saving = true;
    for (const control of [submit, message, anonymous, switchButton]) control.disabled = true;
    syncAnonymous();
    feedback.textContent = '';
    try {
      if (shared) {
        const { status, id } = await api('POST', { ...reflection, anonymous: anonymous.checked, token: challengeToken });
        if (status !== 'published') receipts.unshift({ ...reflection, id, sentAt: Date.now() });
        feedback.textContent = status === 'published'
          ? 'Thank you. Your reflection is now public.'
          : 'Thank you. Your reflection is awaiting review.';
      } else {
        const { detectAll } = await import('tinyld/light');
        reflection.language = detectGuestbookLanguage(body, detectAll);
        localStorage.setItem(storageKey, JSON.stringify([reflection, ...readLocal()]));
        feedback.textContent = 'Saved in this browser.';
      }
      form.reset();
      setMode('read', { preserveFeedback: true });
    } catch {
      feedback.textContent = 'Could not save your reflection. Your draft is still here.';
    } finally {
      if (shared && widgetId !== undefined) {
        challengeToken = undefined;
        globalThis.turnstile.reset(widgetId);
      }
      saving = false;
      for (const control of [submit, message, anonymous, switchButton]) control.disabled = false;
      syncAnonymous();
    }
  });

  return { show, setWallActive, get open() { return dialog.open; } };
}
