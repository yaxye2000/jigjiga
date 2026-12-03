import type { LoadProgress } from '../hooks/useGisData';
import { t, type Lang } from '../lib/i18n';
import { LanguageSelect } from './LanguageSelect';

type Props = {
  lang: Lang;
  onLangChange: (lang: Lang) => void;
  progress: LoadProgress;
  error?: string | null;
};

export function BootScreen({ lang, onLangChange, progress, error }: Props) {
  return (
    <div className="boot">
      <div className="boot-card">
        <div className="boot-brand">JIGJIGA</div>
        <div className="boot-lang">
          <LanguageSelect lang={lang} onChange={onLangChange} label={t(lang, 'language')} />
        </div>
        <h1>{error ? t(lang, 'bootErrorTitle') : t(lang, 'bootOpening')}</h1>
        <p>{error || progress.label}</p>
        <div className="boot-bar">
          <i
            style={{
              width: `${Math.max(4, progress.pct)}%`,
              background: error ? '#ce4356' : undefined,
            }}
          />
        </div>
        {error ? (
          <p className="boot-hint">{t(lang, 'bootHintErr')}</p>
        ) : (
          <p className="boot-hint">{t(lang, 'bootHintOk')}</p>
        )}
      </div>
    </div>
  );
}
