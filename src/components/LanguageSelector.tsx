import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Globe, Search, Check, ChevronDown, X, Loader2, RotateCcw } from 'lucide-react';

export interface WorldLanguage {
  code: string;
  name: string;
  nativeName: string;
  rtl?: boolean;
}

export const WORLD_LANGUAGES: WorldLanguage[] = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', rtl: true },
  { code: 'zh-CN', name: 'Chinese (Simplified)', nativeName: '简体中文' },
  { code: 'zh-TW', name: 'Chinese (Traditional)', nativeName: '繁體中文' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'ko', name: 'Korean', nativeName: '한국어' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو', rtl: true },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം' },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ' },
  { code: 'or', name: 'Odia (Oriya)', nativeName: 'ଓଡ଼ିଆ' },
  { code: 'as', name: 'Assamese', nativeName: 'অসমীয়া' },
  { code: 'mai', name: 'Maithili', nativeName: 'मैथिली' },
  { code: 'bho', name: 'Bhojpuri', nativeName: 'भोजपुरी' },
  { code: 'sa', name: 'Sanskrit', nativeName: 'संस्कृतम्' },
  { code: 'ne', name: 'Nepali', nativeName: 'नेपाली' },
  { code: 'si', name: 'Sinhala', nativeName: 'සිංහල' },
  { code: 'sd', name: 'Sindhi', nativeName: 'سنڌي', rtl: true },
  { code: 'doi', name: 'Dogri', nativeName: 'डोगरी' },
  { code: 'gom', name: 'Konkani', nativeName: 'कोंकणी' },
  { code: 'mni-Mtei', name: 'Meiteilon (Manipuri)', nativeName: 'ꯃꯩꯇꯩꯂꯣꯟ' },
  { code: 'lus', name: 'Mizo', nativeName: 'Mizo ṭawng' },
  { code: 'af', name: 'Afrikaans', nativeName: 'Afrikaans' },
  { code: 'sq', name: 'Albanian', nativeName: 'Shqip' },
  { code: 'am', name: 'Amharic', nativeName: 'አማርኛ' },
  { code: 'hy', name: 'Armenian', nativeName: 'Հայերեն' },
  { code: 'ay', name: 'Aymara', nativeName: 'Aymar aru' },
  { code: 'az', name: 'Azerbaijani', nativeName: 'Azərbaycan' },
  { code: 'bm', name: 'Bambara', nativeName: 'Bamanankan' },
  { code: 'eu', name: 'Basque', nativeName: 'Euskara' },
  { code: 'be', name: 'Belarusian', nativeName: 'Беларуская' },
  { code: 'bs', name: 'Bosnian', nativeName: 'Bosanski' },
  { code: 'bg', name: 'Bulgarian', nativeName: 'Български' },
  { code: 'ca', name: 'Catalan', nativeName: 'Català' },
  { code: 'ceb', name: 'Cebuano', nativeName: 'Cebuano' },
  { code: 'ny', name: 'Chichewa', nativeName: 'Chichewa' },
  { code: 'co', name: 'Corsican', nativeName: 'Corsu' },
  { code: 'hr', name: 'Croatian', nativeName: 'Hrvatski' },
  { code: 'cs', name: 'Czech', nativeName: 'Čeština' },
  { code: 'da', name: 'Danish', nativeName: 'Dansk' },
  { code: 'dv', name: 'Dhivehi', nativeName: 'ދިވެހި', rtl: true },
  { code: 'nl', name: 'Dutch', nativeName: 'Nederlands' },
  { code: 'eo', name: 'Esperanto', nativeName: 'Esperanto' },
  { code: 'et', name: 'Estonian', nativeName: 'Eesti' },
  { code: 'ee', name: 'Ewe', nativeName: 'Eʋegbe' },
  { code: 'tl', name: 'Filipino (Tagalog)', nativeName: 'Filipino' },
  { code: 'fi', name: 'Finnish', nativeName: 'Suomi' },
  { code: 'fy', name: 'Frisian', nativeName: 'Frysk' },
  { code: 'gl', name: 'Galician', nativeName: 'Galego' },
  { code: 'ka', name: 'Georgian', nativeName: 'ქართული' },
  { code: 'el', name: 'Greek', nativeName: 'Ελληνικά' },
  { code: 'gn', name: 'Guarani', nativeName: "Avañe'ẽ" },
  { code: 'ht', name: 'Haitian Creole', nativeName: 'Kreyòl ayisyen' },
  { code: 'ha', name: 'Hausa', nativeName: 'Hausa' },
  { code: 'haw', name: 'Hawaiian', nativeName: 'ʻŌlelo Hawaiʻi' },
  { code: 'iw', name: 'Hebrew', nativeName: 'עברית', rtl: true },
  { code: 'hmn', name: 'Hmong', nativeName: 'Hmoob' },
  { code: 'hu', name: 'Hungarian', nativeName: 'Magyar' },
  { code: 'is', name: 'Icelandic', nativeName: 'Íslenska' },
  { code: 'ig', name: 'Igbo', nativeName: 'Igbo' },
  { code: 'ilo', name: 'Ilocano', nativeName: 'Ilokano' },
  { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  { code: 'ga', name: 'Irish', nativeName: 'Gaeilge' },
  { code: 'it', name: 'Italian', nativeName: 'Italiano' },
  { code: 'jw', name: 'Javanese', nativeName: 'Basa Jawa' },
  { code: 'kk', name: 'Kazakh', nativeName: 'Қазақ тілі' },
  { code: 'km', name: 'Khmer', nativeName: 'ខ្មែរ' },
  { code: 'rw', name: 'Kinyarwanda', nativeName: 'Ikinyarwanda' },
  { code: 'kri', name: 'Krio', nativeName: 'Krio' },
  { code: 'ku', name: 'Kurdish (Kurmanji)', nativeName: 'Kurdî' },
  { code: 'ckb', name: 'Kurdish (Sorani)', nativeName: 'کوردی', rtl: true },
  { code: 'ky', name: 'Kyrgyz', nativeName: 'Кыргызча' },
  { code: 'lo', name: 'Lao', nativeName: 'ລາວ' },
  { code: 'la', name: 'Latin', nativeName: 'Latina' },
  { code: 'lv', name: 'Latvian', nativeName: 'Latviešu' },
  { code: 'ln', name: 'Lingala', nativeName: 'Lingála' },
  { code: 'lt', name: 'Lithuanian', nativeName: 'Lietuvių' },
  { code: 'lg', name: 'Luganda', nativeName: 'Luganda' },
  { code: 'lb', name: 'Luxembourgish', nativeName: 'Lëtzebuergesch' },
  { code: 'mk', name: 'Macedonian', nativeName: 'Македонски' },
  { code: 'mg', name: 'Malagasy', nativeName: 'Malagasy' },
  { code: 'ms', name: 'Malay', nativeName: 'Bahasa Melayu' },
  { code: 'mt', name: 'Maltese', nativeName: 'Malti' },
  { code: 'mi', name: 'Maori', nativeName: 'Te Reo Māori' },
  { code: 'mn', name: 'Mongolian', nativeName: 'Монгол' },
  { code: 'my', name: 'Myanmar (Burmese)', nativeName: 'မြန်မာစာ' },
  { code: 'no', name: 'Norwegian', nativeName: 'Norsk' },
  { code: 'om', name: 'Oromo', nativeName: 'Oromoo' },
  { code: 'ps', name: 'Pashto', nativeName: 'پښتو', rtl: true },
  { code: 'fa', name: 'Persian (Farsi)', nativeName: 'فارسی', rtl: true },
  { code: 'pl', name: 'Polish', nativeName: 'Polski' },
  { code: 'qu', name: 'Quechua', nativeName: 'Runasimi' },
  { code: 'ro', name: 'Romanian', nativeName: 'Română' },
  { code: 'sm', name: 'Samoan', nativeName: 'Gagana Samoa' },
  { code: 'gd', name: 'Scots Gaelic', nativeName: 'Gàidhlig' },
  { code: 'nso', name: 'Sepedi', nativeName: 'Sepedi' },
  { code: 'sr', name: 'Serbian', nativeName: 'Српски' },
  { code: 'st', name: 'Sesotho', nativeName: 'Sesotho' },
  { code: 'sn', name: 'Shona', nativeName: 'ChiShona' },
  { code: 'sk', name: 'Slovak', nativeName: 'Slovenčina' },
  { code: 'sl', name: 'Slovenian', nativeName: 'Slovenščina' },
  { code: 'so', name: 'Somali', nativeName: 'Soomaali' },
  { code: 'su', name: 'Sundanese', nativeName: 'Basa Sunda' },
  { code: 'sw', name: 'Swahili', nativeName: 'Kiswahili' },
  { code: 'sv', name: 'Swedish', nativeName: 'Svenska' },
  { code: 'tg', name: 'Tajik', nativeName: 'Тоҷикӣ' },
  { code: 'tt', name: 'Tatar', nativeName: 'Татарча' },
  { code: 'th', name: 'Thai', nativeName: 'ไทย' },
  { code: 'ti', name: 'Tigrinya', nativeName: 'ትግርኛ' },
  { code: 'ts', name: 'Tsonga', nativeName: 'Xitsonga' },
  { code: 'tr', name: 'Turkish', nativeName: 'Türkçe' },
  { code: 'tk', name: 'Turkmen', nativeName: 'Türkmençe' },
  { code: 'ak', name: 'Twi (Akan)', nativeName: 'Twi' },
  { code: 'uk', name: 'Ukrainian', nativeName: 'Українська' },
  { code: 'ug', name: 'Uyghur', nativeName: 'ئۇيغۇرچە', rtl: true },
  { code: 'uz', name: 'Uzbek', nativeName: "O'zbekcha" },
  { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt' },
  { code: 'cy', name: 'Welsh', nativeName: 'Cymraeg' },
  { code: 'xh', name: 'Xhosa', nativeName: 'isiXhosa' },
  { code: 'yi', name: 'Yiddish', nativeName: 'ייִדיש', rtl: true },
  { code: 'yo', name: 'Yoruba', nativeName: 'Yorùbá' },
  { code: 'zu', name: 'Zulu', nativeName: 'isiZulu' },
];

const STORAGE_KEY = 'lyt-lang';
const GT_CONTAINER_ID = 'google_translate_element';
const GT_SCRIPT_ID = 'lyt-google-translate-script';

// Google Translate occasionally uses legacy ISO codes in its <select> options
const CODE_ALIASES: Record<string, string[]> = {
  iw: ['iw', 'he'],
  he: ['he', 'iw'],
  jw: ['jw', 'jv'],
  jv: ['jv', 'jw'],
  tl: ['tl', 'fil'],
  fil: ['fil', 'tl'],
  'zh-CN': ['zh-CN', 'zh'],
};

declare global {
  interface Window {
    google?: {
      translate?: {
        TranslateElement?: {
          new (
            options: {
              pageLanguage: string;
              autoDisplay?: boolean;
              layout?: number;
            },
            elementId: string
          ): unknown;
          InlineLayout?: {
            VERTICAL?: number;
            HORIZONTAL?: number;
            SIMPLE?: number;
          };
        };
      };
    };
    __lytGoogleTranslateInit?: () => void;
  }
}

function getCookieDomainVariants(hostname: string): string[] {
  if (!hostname || hostname === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
    return [];
  }
  const variants = new Set<string>([hostname, `.${hostname}`]);
  const parts = hostname.split('.');
  if (parts.length > 2) {
    const parent = parts.slice(-2).join('.');
    if (parent && parent.length > 3) {
      variants.add(parent);
      variants.add(`.${parent}`);
    }
  }
  return Array.from(variants);
}

function clearGoogTransCookies() {
  try {
    const expires = 'Thu, 01 Jan 1970 00:00:00 GMT';
    document.cookie = `googtrans=; expires=${expires}; path=/; SameSite=Lax`;
    const variants = getCookieDomainVariants(window.location.hostname);
    for (const domain of variants) {
      document.cookie = `googtrans=; expires=${expires}; path=/; domain=${domain}; SameSite=Lax`;
    }
  } catch {
    // ignore cookie errors in restricted contexts
  }
}

function setGoogTransCookie(langCode: string) {
  // Always wipe previous variants first so stale .domain cookies cannot override the new selection
  clearGoogTransCookies();
  if (langCode === 'en') return;

  try {
    const value = `/en/${langCode}`;
    document.cookie = `googtrans=${value}; path=/; SameSite=Lax`;
    const hostname = window.location.hostname;
    if (hostname && hostname !== 'localhost' && !/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
      document.cookie = `googtrans=${value}; path=/; domain=${hostname}; SameSite=Lax`;
      document.cookie = `googtrans=${value}; path=/; domain=.${hostname}; SameSite=Lax`;
    }
  } catch {
    // ignore cookie errors inside cross-origin iframes (we still trigger combo directly)
  }
}

function readSavedLanguage(): string {
  if (typeof window === 'undefined') return 'en';
  try {
    // If localStorage explicitly records 'en', respect it when cookie is absent
    const stored = window.localStorage.getItem(STORAGE_KEY);
    const match = document.cookie.match(/(?:^|;\s*)googtrans=([^;]+)/);
    if (match?.[1]) {
      const parts = decodeURIComponent(match[1]).split('/');
      const code = parts[2];
      if (code && WORLD_LANGUAGES.some((l) => l.code === code)) {
        return code;
      }
    }
    if (stored && WORLD_LANGUAGES.some((l) => l.code === stored)) {
      return stored;
    }
  } catch {
    // ignore storage/cookie errors
  }
  return 'en';
}

/**
 * Mounts Google Translate's widget container visually off-screen instead of `display: none`.
 * Google Translate frequently skips populating `<select class="goog-te-combo">` inside
 * `display: none` nodes, especially on mobile Safari and Android Chrome.
 */
function ensureOffscreenContainer(): HTMLElement {
  let el = document.getElementById(GT_CONTAINER_ID);
  if (!el) {
    el = document.createElement('div');
    el.id = GT_CONTAINER_ID;
    el.className = 'notranslate';
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('translate', 'no');
    document.body.appendChild(el);
  }
  el.style.position = 'fixed';
  el.style.left = '-9999px';
  el.style.top = '0';
  el.style.width = '1px';
  el.style.height = '1px';
  el.style.overflow = 'hidden';
  el.style.opacity = '0';
  el.style.pointerEvents = 'none';
  return el;
}

let scriptLoadPromise: Promise<boolean> | null = null;
let widgetInitialized = false;
let latestRequestId = 0;
let initialRestoreDone = false;

function initTranslateWidget(): boolean {
  try {
    const TranslateElement = window.google?.translate?.TranslateElement;
    if (!TranslateElement) return false;
    const container = ensureOffscreenContainer();
    const existingCombo = document.querySelector<HTMLSelectElement>('select.goog-te-combo');
    if (existingCombo) {
      widgetInitialized = true;
      return true;
    }
    if (widgetInitialized && container.childElementCount > 0) {
      return true;
    }
    container.innerHTML = '';
    new TranslateElement(
      {
        pageLanguage: 'en',
        autoDisplay: false,
      },
      GT_CONTAINER_ID
    );
    widgetInitialized = true;
    return true;
  } catch {
    return false;
  }
}

const GT_SCRIPT_URLS = [
  'https://translate.google.com/translate_a/element.js?cb=__lytGoogleTranslateInit',
  'https://translate.googleapis.com/translate_a/element.js?cb=__lytGoogleTranslateInit',
];

function ensureGoogleTranslateLoaded(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  ensureOffscreenContainer();

  if (window.google?.translate?.TranslateElement) {
    initTranslateWidget();
    return Promise.resolve(true);
  }

  if (scriptLoadPromise) return scriptLoadPromise;

  scriptLoadPromise = new Promise<boolean>((resolve) => {
    let settled = false;
    let urlIdx = 0;
    let pollTimer: number | undefined;
    let timeoutTimer: number | undefined;

    const cleanupTimers = () => {
      if (pollTimer !== undefined) {
        window.clearInterval(pollTimer);
        pollTimer = undefined;
      }
      if (timeoutTimer !== undefined) {
        window.clearTimeout(timeoutTimer);
        timeoutTimer = undefined;
      }
    };

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      cleanupTimers();
      if (!ok) {
        // Allow future clicks to retry loading (e.g., transient slow mobile network)
        scriptLoadPromise = null;
      }
      resolve(ok);
    };

    window.__lytGoogleTranslateInit = () => {
      const ok = initTranslateWidget();
      finish(ok);
    };

    const startPolling = () => {
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
      pollTimer = window.setInterval(() => {
        if (window.google?.translate?.TranslateElement) {
          finish(initTranslateWidget());
        }
      }, 150);
    };

    const injectScript = (src: string) => {
      const prev = document.getElementById(GT_SCRIPT_ID);
      if (prev) prev.remove();

      const script = document.createElement('script');
      script.id = GT_SCRIPT_ID;
      script.src = src;
      script.async = true;
      // Do NOT set crossOrigin='anonymous': translate.google.com does not send CORS headers
      script.onload = () => {
        if (window.google?.translate?.TranslateElement) {
          finish(initTranslateWidget());
        } else {
          startPolling();
        }
      };
      script.onerror = () => {
        script.remove();
        urlIdx += 1;
        if (urlIdx < GT_SCRIPT_URLS.length) {
          injectScript(GT_SCRIPT_URLS[urlIdx]);
        } else {
          finish(false);
        }
      };
      document.head.appendChild(script);
    };

    const existingScript = document.getElementById(GT_SCRIPT_ID) as HTMLScriptElement | null;
    if (existingScript) {
      startPolling();
      existingScript.addEventListener(
        'error',
        () => {
          existingScript.remove();
          urlIdx = 1;
          if (urlIdx < GT_SCRIPT_URLS.length) {
            injectScript(GT_SCRIPT_URLS[urlIdx]);
          } else {
            finish(false);
          }
        },
        { once: true }
      );
      timeoutTimer = window.setTimeout(() => {
        finish(Boolean(window.google?.translate?.TranslateElement && initTranslateWidget()));
      }, 12000);
      return;
    }

    startPolling();
    injectScript(GT_SCRIPT_URLS[0]);

    timeoutTimer = window.setTimeout(() => {
      if (window.google?.translate?.TranslateElement) {
        finish(initTranslateWidget());
      } else {
        finish(false);
      }
    }, 12000);
  });

  return scriptLoadPromise;
}

function findMatchingOptionValue(combo: HTMLSelectElement, langCode: string): string | null {
  const candidates = CODE_ALIASES[langCode] || [langCode];
  const options = Array.from(combo.options);
  for (const cand of candidates) {
    const exact = options.find((opt) => opt.value === cand);
    if (exact) return exact.value;
    const ci = options.find((opt) => opt.value.toLowerCase() === cand.toLowerCase());
    if (ci) return ci.value;
  }
  return null;
}

function isPageCurrentlyTranslated(): boolean {
  const html = document.documentElement;
  if (
    html.classList.contains('translated-ltr') ||
    html.classList.contains('translated-rtl')
  ) {
    return true;
  }
  const combo = document.querySelector<HTMLSelectElement>('select.goog-te-combo');
  return Boolean(combo && combo.value && combo.value !== 'en');
}

function dispatchTranslateChange(combo: HTMLSelectElement, value: string) {
  combo.value = value;
  const idx = Array.from(combo.options).findIndex((opt) => opt.value === value);
  if (idx >= 0) combo.selectedIndex = idx;
  combo.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
  combo.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
}

function emitStatus(status: 'idle' | 'loading' | 'error', langCode: string) {
  window.dispatchEvent(
    new CustomEvent('lyt-language-status', { detail: { status, langCode } })
  );
}

async function applyGoogleTranslation(langCode: string, forceReloadOnEnglish = true): Promise<boolean> {
  const reqId = ++latestRequestId;
  setGoogTransCookie(langCode);

  const langObj = WORLD_LANGUAGES.find((l) => l.code === langCode);

  if (langCode === 'en') {
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
    const wasTranslated = isPageCurrentlyTranslated();
    const combo = document.querySelector<HTMLSelectElement>('select.goog-te-combo');
    if (combo) {
      const resetValue =
        Array.from(combo.options).find((o) => o.value === '' || o.value === 'en')?.value ?? '';
      dispatchTranslateChange(combo, resetValue);
    }
    emitStatus('idle', 'en');
    if (wasTranslated && forceReloadOnEnglish) {
      // Short delay ensures cookie removal settles before reload restores pristine English DOM
      window.setTimeout(() => {
        window.location.reload();
      }, 60);
    }
    return true;
  }

  emitStatus('loading', langCode);
  const loaded = await ensureGoogleTranslateLoaded();
  if (reqId !== latestRequestId) return true;

  if (!loaded) {
    clearGoogTransCookies();
    emitStatus('error', langCode);
    return false;
  }

  // Wait for Google Translate to populate <select class="goog-te-combo"> options asynchronously
  for (let attempt = 0; attempt < 80; attempt++) {
    if (reqId !== latestRequestId) return true;
    const combos = Array.from(document.querySelectorAll<HTMLSelectElement>('select.goog-te-combo'));
    const combo = combos.find((c) => findMatchingOptionValue(c, langCode) !== null) || combos[0];

    if (combo && combo.options.length > 1) {
      const matched = findMatchingOptionValue(combo, langCode);
      if (matched) {
        document.documentElement.lang = langCode;
        document.documentElement.dir = langObj?.rtl ? 'rtl' : 'ltr';
        dispatchTranslateChange(combo, matched);
        // On some mobile browsers, Google Translate ignores the first programmatic change if it
        // fires in the exact tick after option insertion. Re-check once after 350ms.
        window.setTimeout(() => {
          if (reqId !== latestRequestId) return;
          const activeCombo = document.querySelector<HTMLSelectElement>('select.goog-te-combo');
          if (activeCombo && (!isPageCurrentlyTranslated() || activeCombo.value !== matched)) {
            dispatchTranslateChange(activeCombo, matched);
          }
        }, 350);
        emitStatus('idle', langCode);
        return true;
      }
    }

    await new Promise((r) => window.setTimeout(r, 125));
  }

  clearGoogTransCookies();
  emitStatus('error', langCode);
  return false;
}

interface LanguageSelectorProps {
  compact?: boolean;
  align?: 'left' | 'right';
  direction?: 'auto' | 'up' | 'down';
  fullWidth?: boolean;
  onSelectComplete?: () => void;
}

export default function LanguageSelector({
  compact = false,
  align = 'right',
  direction = 'auto',
  fullWidth = false,
  onSelectComplete,
}: LanguageSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeLang, setActiveLang] = useState<string>(() => readSavedLanguage());
  const [isApplying, setIsApplying] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [openUpward, setOpenUpward] = useState(direction === 'up');
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)').matches : false
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const currentLanguage = useMemo(
    () => WORLD_LANGUAGES.find((l) => l.code === activeLang) ?? WORLD_LANGUAGES[0],
    [activeLang]
  );

  // Track mobile breakpoint (with legacy Safari fallback)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  // Restore saved non-English language once on initial app mount (even with multiple selector instances)
  useEffect(() => {
    if (initialRestoreDone) return;
    initialRestoreDone = true;
    const saved = readSavedLanguage();
    if (saved && saved !== 'en') {
      void applyGoogleTranslation(saved, false);
    }
  }, []);

  // Keep every LanguageSelector instance (header, mobile drawer, footer) synchronized
  useEffect(() => {
    const onSync = (e: Event) => {
      const code = (e as CustomEvent<string>).detail;
      if (code) setActiveLang(code);
    };
    const onStatus = (e: Event) => {
      const detail = (e as CustomEvent<{ status: 'idle' | 'loading' | 'error'; langCode: string }>).detail;
      if (!detail) return;
      setIsApplying(detail.status === 'loading');
      setLoadError(detail.status === 'error');
    };
    window.addEventListener('lyt-language-change', onSync);
    window.addEventListener('lyt-language-status', onStatus);
    return () => {
      window.removeEventListener('lyt-language-change', onSync);
      window.removeEventListener('lyt-language-status', onStatus);
    };
  }, []);

  // Compute dropdown direction when opening on desktop so footer pickers open UPWARD
  useEffect(() => {
    if (!isOpen || isMobile) return;
    if (direction === 'up') {
      setOpenUpward(true);
      return;
    }
    if (direction === 'down') {
      setOpenUpward(false);
      return;
    }
    const rect = containerRef.current?.getBoundingClientRect();
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      setOpenUpward(spaceBelow < 360 && spaceAbove > spaceBelow);
    }
  }, [isOpen, isMobile, direction]);

  useEffect(() => {
    if (!isOpen) return;

    let t: number | undefined;
    if (!isMobile) {
      t = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 30);
    }

    const prevOverflow = document.body.style.overflow;
    if (isMobile) {
      document.body.style.overflow = 'hidden';
    }

    const onOutside = (e: MouseEvent) => {
      if (isMobile) return;
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };

    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      if (t !== undefined) window.clearTimeout(t);
      if (isMobile) {
        if (prevOverflow && prevOverflow !== 'hidden') {
          document.body.style.overflow = prevOverflow;
        } else {
          // Defer unlock one frame so sibling drawer unmount cleanup settles without leaving body locked
          window.requestAnimationFrame(() => {
            if (!document.querySelector('[role="dialog"][aria-modal="true"]')) {
              document.body.style.overflow = '';
            }
          });
        }
      }
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [isOpen, isMobile]);

  const filteredLanguages = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return WORLD_LANGUAGES;
    return WORLD_LANGUAGES.filter(
      (lang) =>
        lang.name.toLowerCase().includes(q) ||
        lang.nativeName.toLowerCase().includes(q) ||
        lang.code.toLowerCase().includes(q)
    );
  }, [query]);

  const handleSelectLanguage = (code: string) => {
    setActiveLang(code);
    setLoadError(false);
    setIsOpen(false);
    setQuery('');
    try {
      window.localStorage.setItem(STORAGE_KEY, code);
    } catch {
      // ignore
    }
    window.dispatchEvent(new CustomEvent('lyt-language-change', { detail: code }));
    onSelectComplete?.();
    void applyGoogleTranslation(code);
  };

  const handleRetry = () => {
    setLoadError(false);
    void applyGoogleTranslation(activeLang);
  };

  const shortCode = currentLanguage.code.split('-')[0].toUpperCase();

  return (
    <div
      ref={containerRef}
      className={`relative shrink-0 notranslate ${fullWidth ? 'w-full' : ''}`}
      translate="no"
    >
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-label={`Select language (${currentLanguage.name})`}
        title={
          loadError
            ? `Translation service unavailable for ${currentLanguage.name}. Click to retry.`
            : `Language: ${currentLanguage.name} (${currentLanguage.nativeName})`
        }
        className={
          fullWidth
            ? `w-full h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-between gap-2 transition-all ${
                isOpen
                  ? 'border-accent bg-accent text-white'
                  : activeLang !== 'en'
                  ? 'border-accent/50 bg-accent/10 text-accent'
                  : 'border-border bg-bg text-text-primary hover:bg-bg-secondary'
              }`
            : compact
            ? `inline-flex items-center gap-1 h-8 sm:h-9 px-1.5 sm:px-2.5 rounded-xl border text-[10.5px] sm:text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                isOpen
                  ? 'border-accent bg-accent text-white shadow-sm'
                  : activeLang !== 'en'
                  ? 'border-accent/50 bg-accent/10 text-accent hover:bg-accent/15'
                  : 'border-border/80 bg-bg-secondary/60 hover:bg-bg-secondary hover:border-accent/50 text-text-primary'
              }`
            : `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                isOpen
                  ? 'border-accent bg-accent text-white shadow-sm'
                  : activeLang !== 'en'
                  ? 'border-accent/50 bg-accent/10 text-accent hover:bg-accent/15'
                  : 'border-border bg-bg-secondary/60 hover:bg-bg-secondary hover:border-accent/50 text-text-primary'
              }`
        }
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          {isApplying ? (
            <Loader2
              className={`w-3.5 h-3.5 shrink-0 animate-spin ${isOpen ? 'text-white' : 'text-accent'}`}
            />
          ) : (
            <Globe className={`w-3.5 h-3.5 shrink-0 ${isOpen ? 'text-white' : 'text-accent'}`} />
          )}
          {fullWidth ? (
            <span className="truncate">
              {currentLanguage.nativeName}
              {currentLanguage.code !== 'en' ? ` (${currentLanguage.name})` : ''}
            </span>
          ) : compact ? (
            <span>{shortCode}</span>
          ) : (
            <span className="max-w-[96px] truncate">{currentLanguage.nativeName}</span>
          )}
        </span>
        <ChevronDown
          className={`w-3 h-3 shrink-0 transition-transform ${
            compact ? 'hidden sm:block' : ''
          } ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {/* Desktop Dropdown (auto-flips upward when near bottom of screen, e.g. Footer) */}
      {isOpen && !isMobile && (
        <div
          className={`absolute ${openUpward ? 'bottom-full mb-2' : 'top-full mt-2'} ${
            align === 'left' ? 'left-0' : 'right-0'
          } w-80 bg-surface border border-border rounded-2xl shadow-2xl overflow-hidden z-[120]`}
        >
          <div className="p-2.5 border-b border-border bg-bg-secondary/40 space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold text-text-primary flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-accent" />
                World Languages ({WORLD_LANGUAGES.length})
              </span>
              {activeLang !== 'en' && (
                <button
                  type="button"
                  onClick={() => handleSelectLanguage('en')}
                  className="text-[11px] font-semibold text-accent hover:underline"
                >
                  Reset to English
                </button>
              )}
            </div>
            {loadError && (
              <div className="flex items-center justify-between gap-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-2.5 py-1.5 text-[11px] text-red-700 dark:text-red-300">
                <span>Translator could not load.</span>
                <button
                  type="button"
                  onClick={handleRetry}
                  className="inline-flex items-center gap-1 font-bold underline shrink-0"
                >
                  <RotateCcw className="w-3 h-3" /> Retry
                </button>
              </div>
            )}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search any language..."
                className="w-full bg-surface border border-border rounded-xl py-1.5 pl-8 pr-7 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent/40"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear language search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-text-muted hover:text-text-primary"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div
            role="listbox"
            aria-label="World languages"
            className="max-h-72 overflow-y-auto divide-y divide-border/50"
          >
            {filteredLanguages.length > 0 ? (
              filteredLanguages.map((lang) => {
                const isSelected = lang.code === activeLang;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelectLanguage(lang.code)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-accent/10 text-accent'
                        : 'hover:bg-bg-secondary/70 text-text-primary'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{lang.nativeName}</div>
                      <div className="text-[11px] text-text-muted truncate">{lang.name}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-bg-secondary text-text-secondary border border-border/60">
                        {lang.code}
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-accent" />}
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="p-4 text-center text-xs text-text-muted">No matching language found.</div>
            )}
          </div>
        </div>
      )}

      {/* Mobile Full-Width Bottom Sheet (portaled outside zoomed shell) */}
      {isOpen &&
        isMobile &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[140] bg-black/55 backdrop-blur-xs flex items-end justify-center notranslate"
            translate="no"
            role="dialog"
            aria-modal="true"
            aria-label="Select Language"
            onClick={() => setIsOpen(false)}
          >
            <div
              className="w-full max-w-lg max-h-[82dvh] flex flex-col bg-surface border-t border-x border-border rounded-t-3xl shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Handle */}
              <div className="flex justify-center pt-2.5 pb-1 shrink-0">
                <span className="w-10 h-1 rounded-full bg-border" aria-hidden="true" />
              </div>

              {/* Header & Search */}
              <div className="px-4 pt-1 pb-3 border-b border-border bg-bg-secondary/40 space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-text-primary flex items-center gap-2">
                    <Globe className="w-4 h-4 text-accent" />
                    Select Language ({WORLD_LANGUAGES.length})
                  </span>
                  <div className="flex items-center gap-2">
                    {activeLang !== 'en' && (
                      <button
                        type="button"
                        onClick={() => handleSelectLanguage('en')}
                        className="text-xs font-semibold text-accent hover:underline"
                      >
                        Reset
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsOpen(false)}
                      aria-label="Close language picker"
                      className="p-1.5 rounded-full bg-surface border border-border text-text-muted hover:text-text-primary"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                {loadError && (
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                    <span>Translator could not load. Check connection.</span>
                    <button
                      type="button"
                      onClick={handleRetry}
                      className="inline-flex items-center gap-1 font-bold underline shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Retry
                    </button>
                  </div>
                )}
                <div className="relative">
                  <Search className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search any language..."
                    className="w-full min-h-[42px] bg-surface border border-border rounded-xl py-2 pl-9 pr-9 text-base text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent/40"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="Clear language search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-text-muted hover:text-text-primary"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Scrollable Language List */}
              <div
                role="listbox"
                aria-label="World languages"
                className="flex-1 overflow-y-auto overscroll-contain touch-pan-y divide-y divide-border/50"
              >
                {filteredLanguages.length > 0 ? (
                  filteredLanguages.map((lang) => {
                    const isSelected = lang.code === activeLang;
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => handleSelectLanguage(lang.code)}
                        className={`w-full min-h-[52px] flex items-center justify-between gap-3 px-4 py-3 text-left transition-colors active:bg-accent/15 ${
                          isSelected
                            ? 'bg-accent/10 text-accent'
                            : 'hover:bg-bg-secondary/70 text-text-primary'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold truncate">{lang.nativeName}</div>
                          <div className="text-xs text-text-muted truncate">{lang.name}</div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] font-mono uppercase px-2 py-0.5 rounded bg-bg-secondary text-text-secondary border border-border/60">
                            {lang.code}
                          </span>
                          {isSelected && <Check className="w-4 h-4 text-accent" />}
                        </div>
                      </button>
                    );
                  })
                ) : (
                  <div className="p-8 text-center text-sm text-text-muted">No matching language found.</div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
