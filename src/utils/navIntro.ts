export const SCRAMBLE_CHARACTERS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()_+-=[]{}|;:',.<>/?";
export const SCRAMBLE_SPEED = 36;

// Se ejecuta dentro del HTML, sin acceso a nada de este archivo.
function playIntro(characters: string, speed: number) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  document.querySelectorAll<HTMLElement>('.morph-list .scramble-in').forEach((word, order) => {
    const letters = Array.from(word.childNodes);
    const startedAt = performance.now() + (reducedMotion ? -1e6 : Math.min(order, 5) * 48);
    word.dataset.startedAt = String(startedAt);

    const write = () => {
      // ScrambleIn quita la marca cuando React toma el relevo
      if (!word.dataset.startedAt) return;
      const index = Math.floor((performance.now() - startedAt) / speed);
      letters.forEach((letter, i) => {
        if (index < 0 || !(letter instanceof HTMLElement)) return;
        if (i < index) letter.removeAttribute('data-scramble');
        else letter.dataset.scramble = i < index + 2
          ? characters.charAt(Math.floor(Math.random() * characters.length))
          : '';
      });
      if (index < letters.length) window.setTimeout(write, speed);
    };
    write();
  });

  // Mientras React no atiende, el toque se guarda: el enlace por sí solo llevaría a una página que no existe
  document.addEventListener('click', (event) => {
    const link = (event.target as Element).closest<HTMLElement>('.morph-list__link');
    if (!link?.querySelector('[data-started-at]')) return;
    event.preventDefault();
    document.querySelectorAll('.morph-list__link[data-pressed]').forEach((other) => {
      other.removeAttribute('data-pressed');
      other.removeAttribute('data-loading');
    });
    link.dataset.pressed = 'true';
    link.dataset.loading = 'true';
  });
}

/** Escribe los enlaces de la portada en cuanto llega el HTML, con el mismo efecto de ScrambleIn. */
export const navIntroScript =
  `(${playIntro.toString()})(${JSON.stringify(SCRAMBLE_CHARACTERS)},${SCRAMBLE_SPEED})`;
