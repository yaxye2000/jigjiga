import { LANG_OPTIONS, type Lang } from '../lib/i18n';

type Props = {
  lang: Lang;
  onChange: (lang: Lang) => void;
  label: string;
};

/** Header language dropdown — English / Français only. */
export function LanguageSelect({ lang, onChange, label }: Props) {
  return (
    <label className="lang-select">
      <span className="lang-select-label">{label}</span>
      <select
        value={lang}
        onChange={(e) => onChange(e.target.value as Lang)}
        aria-label={label}
      >
        {LANG_OPTIONS.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
