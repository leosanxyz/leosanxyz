"use client";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import ReactMarkdown from 'react-markdown';

interface TypewriterProps {
  text: string;
  scrollRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}

// Measure the final Markdown layout so revealing a word never reflows earlier lines.
function* characterRects(body: HTMLElement) {
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const graphemes = new Intl.Segmenter('es', { granularity: 'grapheme' });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent;
    if (!text?.trim()) continue;
    for (const { index, segment } of graphemes.segment(text)) {
      range.setStart(node, index);
      range.setEnd(node, index + segment.length);
      const rect = range.getBoundingClientRect();
      if (rect.height) yield rect;
    }
  }
}

export default function Typewriter({ text, scrollRef, children }: TypewriterProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const markdown = useMemo(() => <ReactMarkdown>{text}</ReactMarkdown>, [text]);
  const [typing, setTyping] = useState(() =>
    typeof window !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const label = typing ? 'Saltar' : 'Reiniciar lectura';

  useLayoutEffect(() => {
    const reader = scrollRef.current;
    const body = bodyRef.current;
    if (!typing || !reader || !body) return;

    reader.scrollTop = 0;
    let following = true;
    let previousTop = 0;
    const trackScroll = () => {
      if (reader.scrollHeight - reader.clientHeight - reader.scrollTop < 2) following = true;
      else if (reader.scrollTop < previousTop) following = false;
      previousTop = reader.scrollTop;
    };
    reader.addEventListener('scroll', trackScroll);

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const finish = () => setTyping(false);
    motion.addEventListener('change', finish);
    const characters = characterRects(body);
    let lastBottom = 0;
    const tick = () => {
      const { value: char, done } = characters.next();
      if (done) {
        finish();
        return;
      }
      const rect = body.getBoundingClientRect();
      const bottom = Math.ceil(char.bottom - rect.top);
      body.style.setProperty('--caret-x', `${char.right - rect.left}px`);
      if (bottom !== lastBottom) {
        body.style.setProperty('--line-top', `${char.top - rect.top}px`);
        body.style.setProperty('--line-bottom', `${bottom}px`);
        lastBottom = bottom;
        if (following && reader.scrollHeight > reader.clientHeight) {
          reader.scrollTo({ top: reader.scrollHeight, behavior: motion.matches ? 'instant' : 'smooth' });
        }
      }
    };
    tick();
    const timer = window.setInterval(tick, 25);
    return () => {
      window.clearInterval(timer);
      reader.removeEventListener('scroll', trackScroll);
      motion.removeEventListener('change', finish);
    };
  }, [typing, text, scrollRef]);

  return (
    <div className="markdown-content" data-typing={typing}>
      {children}
      <div className="post-body" ref={bodyRef}>
        {markdown}
      </div>
      <div className="post-controls">
        <button
          type="button"
          aria-label={label}
          title={label}
          onClick={() => {
            const reader = scrollRef.current;
            // Stop an in-flight line scroll before expanding the rest of the post.
            if (typing && reader) reader.scrollTo({ top: reader.scrollTop, behavior: 'instant' });
            setTyping(!typing);
          }}
        >
          <span aria-hidden="true">Saltar →</span>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 5v6h6M3.3 11A9 9 0 1 1 5 18" />
          </svg>
        </button>
      </div>
    </div>
  );
}
