import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '../../src/i18n/locales/en.json';
import he from '../../src/i18n/locales/he.json';
import ru from '../../src/i18n/locales/ru.json';
import { webStrings } from './strings';

export type Lang = 'en' | 'he' | 'ru';
export type LangChoice = Lang | 'device';
const KEY = 'gateauto.lang';
type Tree = Record<string, Record<string, string> | string>;

/** The phone's words, with the web's own sections and rewordings on top. */
function merged(app: Tree, web: Record<string, Record<string, string>>): Tree {
  const out: Tree = { ...app };
  for (const [section, words] of Object.entries(web)) {
    out[section] = { ...(app[section] as Record<string, string> | undefined), ...words };
  }
  return out;
}

export function langChoice(): LangChoice {
  const v = localStorage.getItem(KEY);
  return v === 'en' || v === 'he' || v === 'ru' ? v : 'device';
}

function resolve(choice: LangChoice): Lang {
  if (choice !== 'device') return choice;
  for (const l of navigator.languages ?? [navigator.language]) {
    const two = l.toLowerCase().slice(0, 2);
    if (two === 'he' || two === 'iw') return 'he';
    if (two === 'ru') return 'ru';
    if (two === 'en') return 'en';
  }
  return 'en';
}

function applyDirection(lang: string) {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'he' ? 'rtl' : 'ltr';
}

export function setLang(choice: LangChoice) {
  if (choice === 'device') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, choice);
  void i18n.changeLanguage(resolve(choice));
}

i18n.on('languageChanged', applyDirection);
void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: merged(en as Tree, webStrings.en) },
    he: { translation: merged(he as Tree, webStrings.he) },
    ru: { translation: merged(ru as Tree, webStrings.ru) },
  },
  lng: resolve(langChoice()),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

export default i18n;
