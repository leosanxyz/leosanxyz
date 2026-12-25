"use client";
import { useEffectEvent, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useMediaQuery, useWindowSize } from '@/hooks';
import {
  getReadyArenaImages,
  loadReadyArenaImages,
  pickNextReadyArenaImage,
} from '@/utils/arenaImages';

const SPEED = 150; // px/s

// Reflejar la trayectoria en cada borde permite colocar la cola incluso antes del primer cuadro.
function reflect(value: number, limit: number) {
  if (limit <= 0) return 0;
  return limit - Math.abs(Math.abs(value % (2 * limit)) - limit);
}

interface ScreensaverProps {
  darkMode: boolean;
  onClose: () => void;
  closing?: boolean;
  onExited?: () => void;
}

export default function Screensaver({ darkMode, onClose, closing, onExited }: ScreensaverProps) {
  const { width, height } = useWindowSize();
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const mobile = width < 768;
  const count = mobile ? 5 : 15;
  const size = mobile ? 150 : 250;
  const gap = mobile ? 36 : 50;
  const [images, setImages] = useState<string[]>([]);
  const trail = useRef<HTMLDivElement>(null);
  const head = useRef({ x: 0, y: 0 });

  useLayoutEffect(() => {
    head.current = { x: Math.random() * 2, y: Math.random() * 2 };
  }, []);

  useLayoutEffect(() => {
    const ready = getReadyArenaImages(count);
    if (ready) {
      setImages(ready);
      return;
    }
    let active = true;
    setImages([]);
    loadReadyArenaImages(count, (url) => {
      if (active) setImages((current) => [...current, url]);
    }).catch(console.error);
    return () => { active = false; };
  }, [count]);

  const rotateImages = useEffectEvent(() => {
    const rest = images.slice(1);
    setImages([...rest, pickNextReadyArenaImage(new Set(rest)) ?? images[0]]);
  });

  useLayoutEffect(() => {
    if (!trail.current || !images.length) return;
    const cards = Array.from(trail.current.children) as HTMLElement[];
    const maxX = Math.max(1, width - size);
    const maxY = Math.max(1, height - size);
    let x = head.current.x * maxX;
    let y = head.current.y * maxY;
    let lastTime: number | undefined;
    let frame: number;

    const draw = (time?: number) => {
      const distance = time === undefined || lastTime === undefined ? 0 : SPEED * (time - lastTime) / 1000;
      lastTime = time;
      // El vector (0.8, 0.6) mide uno: sólo cambia el sentido al rebotar.
      const nextX = x + distance * 0.8;
      const nextY = y + distance * 0.6;
      if (Math.floor(nextX / maxX) !== Math.floor(x / maxX) || Math.floor(nextY / maxY) !== Math.floor(y / maxY)) {
        rotateImages();
      }
      x = nextX;
      y = nextY;
      head.current.x = (x / maxX) % 2;
      head.current.y = (y / maxY) % 2;
      cards.forEach((card, i) => {
        const left = reflect(x - i * gap * 0.8, maxX);
        const top = reflect(y - i * gap * 0.6, maxY);
        card.style.transform = `translate3d(${left}px, ${top}px, 0)`;
      });
      if (reducedMotion === false) frame = requestAnimationFrame(draw);
    };
    const resetTime = () => { lastTime = undefined; };
    draw();
    document.addEventListener('visibilitychange', resetTime);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', resetTime);
    };
  }, [images.length, width, height, size, gap, reducedMotion]);

  return (
    <div
      className={darkMode ? "screensaver screensaver--dark" : "screensaver"}
      data-closing={closing}
      onClick={onClose}
      onAnimationEnd={(event) => {
        if (closing && event.target === event.currentTarget) onExited?.();
      }}
    >
      <div ref={trail} className="screensaver-trail" aria-hidden="true" style={{ '--card-size': `${size}px` } as CSSProperties}>
        {images.map((url, index) => (
          <div key={index} style={{ zIndex: images.length - index }}>
            <div className="screensaver-card" style={{ '--card-index': index } as CSSProperties}>
              <img src={url} alt="" draggable={false} decoding="async" />
            </div>
          </div>
        ))}
      </div>
      <div className="screensaver-message">
        <h1>sitio aún en construcción :)</h1>
        <span>{mobile ? 'Toca para cerrar' : 'Haz clic para cerrar'}</span>
      </div>
    </div>
  );
}
