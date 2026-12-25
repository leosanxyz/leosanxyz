"use client";
import { useEffect, useMemo, useState } from "react";

interface ScrambleInProps {
  text: string;
  delay?: number;
  scrambleSpeed?: number;
  scrambledLetterCount?: number;
}

const characters =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()_+-=[]{}|;:',.<>/?";

export default function ScrambleIn({
  text,
  delay = 0,
  scrambleSpeed = 36,
  scrambledLetterCount = 4,
}: ScrambleInProps) {
  const [display, setDisplay] = useState({ index: 0, scrambled: "" });
  const letters = useMemo(() => Array.from(text), [text]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay({ index: letters.length, scrambled: "" });
      return;
    }

    let startedAt: number | undefined;
    let timer: number;
    const scramble = () => {
      startedAt ??= performance.now();
      // Sigue al reloj: un equipo lento se salta pasos en vez de alargar la entrada.
      const elapsed = performance.now() - startedAt;
      const index = Math.min(letters.length, Math.floor(elapsed / scrambleSpeed));
      const length = Math.min(scrambledLetterCount, letters.length - index);
      const scrambled = Array.from({ length }, () =>
        characters.charAt(Math.floor(Math.random() * characters.length))
      ).join("");
      setDisplay({ index, scrambled });
      if (index < letters.length) timer = window.setTimeout(scramble, scrambleSpeed);
    };
    if (delay) timer = window.setTimeout(scramble, delay);
    else scramble();
    return () => window.clearTimeout(timer);
  }, [letters, delay, scrambleSpeed, scrambledLetterCount]);

  // Las letras finales fijan el ancho y los saltos de línea desde el primer cuadro.
  return (
    <span className="scramble-in" aria-hidden="true">
      {letters.map((letter, i) => {
        if (/\s/.test(letter)) return letter;
        const offset = i - display.index;
        return (
          <span
            key={i}
            className="scramble-in__letter"
            data-scramble={offset < 0 ? undefined : display.scrambled.charAt(offset)}
          >
            {letter}
          </span>
        );
      })}
    </span>
  );
}
