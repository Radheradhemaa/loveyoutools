import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Globe, Search, Check, ChevronDown, X } from 'lucide-react';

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

const STORAGE_KEY = 'sonupix-lang';

declare global {
  interface Window {
    google?: {
      translate?: {
        TranslateElement?: new (
          options: { pageLanguage: string; autoDisplay?: boolean; layout?: number },
          elementId: string
        ) => unknown;
      };
    };
    __lytGoogleTranslateInit?: () => void;
  }
}

function setGoogTransCookie(langCode: string) {
  const value = langCode === 'en' ? '' : `/en/${langCode}`;
  const expires = langCode === 'en' ? 'Thu, 01 Jan 1970 00:00:00 GMT' : '';
  const hostname = window.location.hostname;

  if (langCode === 'en') {
    document.cookie = `googtrans=; expires=${expires}; path=/`;
    if (hostname && hostname !== 'localhost') {
      document.cookie = `googtrans=; expires=${expires}; path=/; domain=${hostname}`;
      document.cookie = `googtrans=; expires=${expires}; path=/; domain=.${hostname}`;
    }
  } else {
    document.cookie = `googtrans=${value}; path=/`;
    if (hostname && hostname !== 'localhost' && !/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
      document.cookie = `googtrans=${value}; path=/; domain=${hostname}`;
    }
  }
}

function readSavedLanguage(): string {
  try {
    const match = document.cookie.match(/(?:^|;\s*)googtrans=([^;]+)/);
    if (match?.[1]) {
      const parts = decodeURIComponent(match[1]).split('/');
      const code = parts[2];
      if (code && WORLD_LANGUAGES.some((l) => l.code === code)) {
        return code;
      }
    }
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && WORLD_LANGUAGES.some((l) => l.code === stored)) {
      return stored;
    }
  } catch {
    // ignore storage/cookie errors
  }
  return 'en';
}

function ensureHiddenContainer() {
  let el = document.getElementById('google_translate_element');
  if (!el) {
    el = document.createElement('div');
    el.id = 'google_translate_element';
    el.className = 'hidden notranslate';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
}

let scriptLoadPromise: Promise<boolean> | null = null;

function ensureGoogleTranslateLoaded(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  ensureHiddenContainer();

  if (window.google?.translate?.TranslateElement) {
    const existingCombo = document.querySelector<HTMLSelectElement>('select.goog-te-combo');
    if (!existingCombo && typeof window.__lytGoogleTranslateInit === 'function') {
      window.__lytGoogleTranslateInit();
    }
    return Promise.resolve(true);
  }

  if (scriptLoadPromise) return scriptLoadPromise;

  scriptLoadPromise = new Promise<boolean>((resolve) => {
    window.__lytGoogleTranslateInit = () => {
      try {
        ensureHiddenContainer();
        if (window.google?.translate?.TranslateElement) {
          new window.google.translate.TranslateElement(
            {
              pageLanguage: 'en',
              autoDisplay: false,
            },
            'google_translate_element'
          );
          resolve(true);
          return;
        }
      } catch {
        // ignore init failure
      }
      resolve(false);
    };

    const existingScript = document.getElementById('sonupix-google-translate-script');
    if (existingScript) {
      resolve(Boolean(window.google?.translate?.TranslateElement));
      return;
    }

    const script = document.createElement('script');
    script.id = 'sonupix-google-translate-script';
    script.src = 'https://translate.google.com/translate_a/element.js?cb=__lytGoogleTranslateInit';
    script.async = true;
    script.onerror = () => {
      scriptLoadPromise = null;
      resolve(false);
    };
    document.head.appendChild(script);

    window.setTimeout(() => {
      resolve(Boolean(window.google?.translate?.TranslateElement));
    }, 5000);
  });

  return scriptLoadPromise;
}

async function applyGoogleTranslation(langCode: string) {
  setGoogTransCookie(langCode);

  const langObj = WORLD_LANGUAGES.find((l) => l.code === langCode);
  document.documentElement.lang = langCode;
  document.documentElement.dir = langObj?.rtl ? 'rtl' : 'ltr';

  if (langCode === 'en') {
    const combo = document.querySelector<HTMLSelectElement>('select.goog-te-combo');
    if (combo) {
      // Reload cleanly when reverting from an active translation so all React DOM text nodes stay 100% synced
      window.location.reload();
    }
    return;
  }

  await ensureGoogleTranslateLoaded();

  for (let attempt = 0; attempt < 30; attempt++) {
    const combo = document.querySelector<HTMLSelectElement>('select.goog-te-combo');
    if (combo) {
      if (combo.value !== langCode) {
        combo.value = langCode;
        combo.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }
    await new Promise((r) => window.setTimeout(r, 100));
  }
}

interface LanguageSelectorProps {
  compact?: boolean;
  align?: 'left' | 'right';
}

export default function LanguageSelector({ compact = false, align = 'right' }: LanguageSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeLang, setActiveLang] = useState<string>(() => readSavedLanguage());
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)').matches : false
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const currentLanguage = useMemo(
    () => WORLD_LANGUAGES.find((l) => l.code === activeLang) ?? WORLD_LANGUAGES[0],
    [activeLang]
  );

  // Track mobile breakpoint so mobile always renders a full-width sheet instead of clipped dropdown
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Restore saved non-English language on initial mount
  useEffect(() => {
    const saved = readSavedLanguage();
    if (saved && saved !== 'en') {
      void applyGoogleTranslation(saved);
    }
  }, []);

  // Listen for language changes from any other LanguageSelector instance (desktop <-> mobile)
  useEffect(() => {
    const onSync = (e: Event) => {
      const code = (e as CustomEvent<string>).detail;
      if (code) setActiveLang(code);
    };
    window.addEventListener('sonupix-language-change', onSync);
    return () => window.removeEventListener('sonupix-language-change', onSync);
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    // Only auto-focus search on desktop so mobile keyboard doesn't cover the language list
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
      if (isMobile) document.body.style.overflow = prevOverflow;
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
    setIsOpen(false);
    setQuery('');
    try {
      localStorage.setItem(STORAGE_KEY, code);
    } catch {
      // ignore
    }
    window.dispatchEvent(new CustomEvent('sonupix-language-change', { detail: code }));
    void applyGoogleTranslation(code);
  };

  return (
    <div ref={containerRef} className="relative shrink-0 notranslate" translate="no">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-label={`Select language (${currentLanguage.name})`}
        title={`Language: ${currentLanguage.name} (${currentLanguage.nativeName})`}
        className={
          compact
            ? `inline-flex items-center gap-1 px-2 py-1.5 rounded-full border text-[11px] font-semibold transition-all ${
                isOpen
                  ? 'border-accent bg-accent text-white'
                  : 'border-border bg-bg-secondary/70 hover:bg-bg-secondary text-text-primary'
              }`
            : `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-all whitespace-nowrap ${
                isOpen
                  ? 'border-accent bg-accent text-white shadow-sm'
                  : activeLang !== 'en'
                  ? 'border-accent/50 bg-accent/10 text-accent hover:bg-accent/15'
                  : 'border-border bg-bg-secondary/60 hover:bg-bg-secondary hover:border-accent/50 text-text-primary'
              }`
        }
      >
        <Globe className={`w-3.5 h-3.5 shrink-0 ${isOpen ? 'text-white' : 'text-accent'}`} />
        {!compact && <span className="max-w-[92px] truncate">{currentLanguage.nativeName}</span>}
        {compact && <span className="uppercase">{currentLanguage.code.split('-')[0]}</span>}
        <ChevronDown className={`w-3 h-3 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen &&
        !isMobile && (
          <div
            className={`absolute top-full mt-2 ${
              align === 'left' ? 'left-0' : 'right-0'
            } w-80 bg-surface border border-border rounded-2xl shadow-2xl overflow-hidden z-[95]`}
          >
            <div className="p-2.5 border-b border-border bg-bg-secondary/40 space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-bold text-text-primary flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-accent" />
                  All World Languages ({WORLD_LANGUAGES.length})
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

            <div role="listbox" aria-label="World languages" className="max-h-72 overflow-y-auto divide-y divide-border/50">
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
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
                        isSelected ? 'bg-accent/10 text-accent' : 'hover:bg-bg-secondary/70 text-text-primary'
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
              {/* Drag indicator bar */}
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
                className="flex-1 overflow-y-auto overscroll-contain divide-y divide-border/50"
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
                        className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-left transition-colors active:bg-accent/15 ${
                          isSelected ? 'bg-accent/10 text-accent' : 'hover:bg-bg-secondary/70 text-text-primary'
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
