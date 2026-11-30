import { Check, Palette } from 'lucide-react';
import { APP_THEMES, useAppTheme } from '../context';

export function ThemeSelector() {
  const { theme, setTheme } = useAppTheme();
  return <section className="panel theme-selector" aria-labelledby="theme-selector-title">
    <div className="panel-heading"><div><h2 id="theme-selector-title">App appearance</h2><p>Choose a colour theme for this device. Your choice is saved automatically.</p></div><Palette size={19} /></div>
    <div className="theme-selector__grid">{APP_THEMES.map((item) => <button key={item.id} type="button" className={`theme-choice theme-choice--${item.id}${theme === item.id ? ' is-selected' : ''}`} aria-pressed={theme === item.id} onClick={() => setTheme(item.id)}>
      <span className="theme-choice__swatches"><i /><i /><i /></span><span className="theme-choice__copy"><strong>{item.label}</strong><small>{item.description}</small></span>{theme === item.id && <Check className="theme-choice__check" size={17} />}
    </button>)}</div>
  </section>;
}
