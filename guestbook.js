import { currentLanguage, onLanguageChange, registerTranslations } from './i18n.js';
import { guestbookConfig } from './guestbook-config.js?v=shared-guestbook-1';
import { detectGuestbookLanguage } from './supabase/functions/_shared/guestbook-language.js?v=1';

const storageKey = 'van-gogh-gallery.reflections.v1';
const languages = ['en', 'zh', 'und'];
const limit = 20;
const copy = {
  'Leave a reflection': '留下一句感想',
  'Close guestbook': '关闭留言板',
  'Visitor Reflections': '观众留言',
  'What stays with you from Vincent’s life?': '文森特的一生，有什么留在了你心里？',
  'Nickname (optional)': '昵称（选填）',
  'Your reflection': '你的感想',
  'Save reflection': '保存留言',
  'Submit reflection': '提交留言',
  'Recent reflections': '最近的留言',
  'Preview: reflections are saved only in this browser.': '预览版：留言只保存在当前浏览器。',
  'Reflections may be checked by OpenAI and displayed publicly after review. Please don’t include private information.': '留言可能由 OpenAI 自动审核，通过后会公开展示。请勿填写私人信息。',
  'Anonymous visitor': '匿名观众',
  'No reflections yet.': '还没有留言。',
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

function api(method = 'GET', payload) {
  const options = { method, cache: 'no-store', signal: AbortSignal.timeout(method === 'POST' ? 18000 : 12000) };
  if (payload) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(payload);
  }
  return fetch(guestbookConfig.endpoint, options).then((response) => {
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

export function mountGuestbook({ onOpen } = {}) {
  for (const [english, chinese] of Object.entries(copy)) registerTranslations(english, chinese);
  const dialog = document.querySelector('#guestbook');
  const openButton = document.querySelector('#guestbook-open');
  const form = document.querySelector('#guestbook-form');
  const name = document.querySelector('#guestbook-name');
  const message = document.querySelector('#guestbook-message');
  const submit = document.querySelector('#guestbook-submit');
  const feedback = document.querySelector('#guestbook-feedback');
  const list = document.querySelector('#guestbook-messages');
  const listStatus = document.querySelector('#guestbook-list-status');
  const challenge = document.querySelector('#guestbook-challenge');
  const shared = Boolean(guestbookConfig.endpoint && guestbookConfig.turnstileSiteKey);
  let entries = [];
  let widgetId;
  let challengeToken;
  let listVersion = 0;
  let saving = false;
  const translations = new Map();

  document.querySelector('#guestbook-notice').textContent = shared
    ? 'Reflections may be checked by OpenAI and displayed publicly after review. Please don’t include private information.'
    : 'Preview: reflections are saved only in this browser.';
  submit.textContent = shared ? 'Submit reflection' : 'Save reflection';
  openButton.hidden = false;

  function renderEntries() {
    const target = currentLanguage();
    list.replaceChildren(...entries.map((entry) => {
      const note = document.createElement('li');
      note.className = 'guestbook-note';
      note.append(
        textElement('strong', entry.nickname || 'Anonymous visitor', { original: Boolean(entry.nickname) }),
        textElement('p', entry.body, { original: true, lang: entry.language }),
      );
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

  async function loadEntries() {
    const version = ++listVersion;
    listStatus.textContent = 'Loading reflections…';
    try {
      const data = shared ? (await api()).entries : readLocal();
      if (version !== listVersion) return;
      entries = data.filter((entry) => typeof entry?.body === 'string' && languages.includes(entry.language)).slice(0, limit);
      renderEntries();
      listStatus.textContent = entries.length ? '' : 'No reflections yet.';
    } catch {
      if (version === listVersion) listStatus.textContent = 'Could not load reflections. Reopen the guestbook to try again.';
    }
  }

  async function mountChallenge() {
    if (!shared || widgetId !== undefined) return;
    challenge.hidden = false;
    try {
      await loadChallenge();
      if (!dialog.open || widgetId !== undefined) return;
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
      if (dialog.open) void mountChallenge();
    }
  });
  function show() {
    if (dialog.open) return;
    onOpen?.();
    dialog.showModal();
    void loadEntries();
    void mountChallenge();
  }
  openButton.addEventListener('click', show);
  document.querySelector('#guestbook-close').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving) return;
    const body = message.value.trim();
    if (!body) {
      feedback.textContent = 'Write a reflection before submitting.';
      return;
    }
    if (shared && !challengeToken) {
      feedback.textContent = 'Complete the verification before submitting.';
      return;
    }
    const reflection = { nickname: name.value.trim(), body };
    saving = true;
    for (const control of [submit, message, name]) control.disabled = true;
    feedback.textContent = '';
    try {
      if (shared) {
        const { status } = await api('POST', { ...reflection, token: challengeToken });
        feedback.textContent = status === 'published'
          ? 'Thank you. Your reflection is now public.'
          : 'Thank you. Your reflection is awaiting review.';
        if (status === 'published') void loadEntries();
      } else {
        const { detectAll } = await import('tinyld/light');
        reflection.language = detectGuestbookLanguage(body, detectAll);
        localStorage.setItem(storageKey, JSON.stringify([reflection, ...readLocal()].slice(0, limit)));
        feedback.textContent = 'Saved in this browser.';
        void loadEntries();
      }
      form.reset();
    } catch {
      feedback.textContent = 'Could not save your reflection. Your draft is still here.';
    } finally {
      if (shared && widgetId !== undefined) {
        challengeToken = undefined;
        globalThis.turnstile.reset(widgetId);
      }
      for (const control of [submit, message, name]) control.disabled = false;
      saving = false;
    }
  });

  return { show, get open() { return dialog.open; } };
}
