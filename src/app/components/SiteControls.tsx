interface SiteControlsProps {
  hidden: boolean;
  darkMode: boolean;
  soundEnabled: boolean;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onBack?: () => void;
  onFeedback: () => void;
}

export default function SiteControls({
  hidden, darkMode, soundEnabled, onToggleTheme, onToggleSound, onBack, onFeedback,
}: SiteControlsProps) {
  const press = (action: () => void) => () => {
    onFeedback();
    action();
  };

  return (
    <div className="site-controls" inert={hidden}>
      <button type="button" className="control-button control-theme" onClick={press(onToggleTheme)}
        aria-label={darkMode ? 'Activar modo claro' : 'Activar modo oscuro'}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
          {darkMode ? (
            <path d="M11 2a10 10 0 1 0 11 11A9 9 0 0 1 11 2Zm7 0 1.2 3.8L23 7l-3.8 1.2L18 12l-1.2-3.8L13 7l3.8-1.2Z" />
          ) : (
            <>
              <circle cx="12" cy="12" r="5.6" />
              <path d="M12 1.5v2M12 20.5v2M1.5 12h2M20.5 12h2M4.6 4.6 6 6m12 12 1.4 1.4M4.6 19.4 6 18M18 6l1.4-1.4" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
            </>
          )}
        </svg>
      </button>
      <button type="button" className="control-button" onClick={press(onToggleSound)}
        aria-label={soundEnabled ? 'Desactivar sonido' : 'Activar sonido'}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
          <path d="M2 9a1 1 0 0 1 1-1h3l5-4q1.5-1 1.5 1v14q0 2-1.5 1l-5-4H3a1 1 0 0 1-1-1Z" />
          <path fill="none" stroke={soundEnabled ? '#10b981' : '#f43f5e'} strokeWidth="2.6" strokeLinecap="round"
            d={soundEnabled ? 'M16 8.5a5.6 5.6 0 0 1 0 7M19 5a10 10 0 0 1 0 14' : 'm16.5 9.5 5 5m0-5-5 5'} />
        </svg>
      </button>
      <div className="desktop-side-back" inert={!onBack}>
        <button type="button" className="control-button" aria-label="Volver" onClick={onBack && press(onBack)}>
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="m10 5-7 7 7 7M3 12h17" />
          </svg>
        </button>
      </div>
    </div>
  );
}
