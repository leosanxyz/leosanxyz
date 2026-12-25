"use client";
import React, { useEffect, useLayoutEffect, useMemo, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useMediaQuery } from '@/hooks';
import BookStack from './BookStack';

const getScrollParent = (node: HTMLElement | null): HTMLElement | null => {
    let cur: HTMLElement | null = node?.parentElement ?? null;
    while (cur) {
        const oy = window.getComputedStyle(cur).overflowY;
        if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') return cur;
        cur = cur.parentElement;
    }
    return null;
};

/**
 * Compute an element's layout offsetTop relative to an ancestor container.
 * Uses offsetTop (layout coordinates) so CSS transforms like reveal translate3d()
 * never distort anchor positions or cause a jump on first scroll.
 */
const getOffsetTopWithin = (el: HTMLElement, ancestor: HTMLElement): number => {
    let top = 0;
    let cur: HTMLElement | null = el;
    while (cur && cur !== ancestor) {
        top += cur.offsetTop;
        cur = cur.offsetParent as HTMLElement | null;
    }
    return top;
};

const smoothstep = (t: number): number => {
    const c = Math.max(0, Math.min(1, t));
    return c * c * (3 - 2 * c);
};

interface AboutMeProps {
    darkMode: boolean;
    onGoToBooks?: () => void;
}

const AboutMe: React.FC<AboutMeProps> = ({ darkMode, onGoToBooks }) => {
    const textColor = darkMode ? '#eee' : '#111';
    const subTextColor = darkMode ? '#bbb' : '#555';

    const IDX = {
        HEADER: 0,
        P1: 1,
        P2: 2,
        QUOTE: 3,
        P3: 4,
        P4: 5,
        P5: 6,
    } as const;

    const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
    const isDesktopWide = useMediaQuery('(min-width: 1101px)');
    const sideBooks = useMediaQuery('(min-width: 1200px) and (min-height: 580px)');

    const headerNode = useMemo(() => (
        <h1
            style={{
                fontSize: '1.5rem',
                fontWeight: 'bold',
                color: textColor,
                textAlign: 'center',
                margin: 0,
            }}
        >
            Quiero crear cosas increíbles.
        </h1>
    ), [textColor]);

    const sideCollageNode = useMemo(() => (
        <div className="about-side-collage">
            <img
                className="about-side-img about-side-img--a"
                src={encodeURI('/img/Playdate_Playdate Console.webp')}
                alt=""
                decoding="async"
            />
            <img
                className="about-side-img about-side-img--b"
                src={encodeURI('/img/EP–133 K.O. II.webp')}
                alt=""
                decoding="async"
            />
            <img
                className="about-side-img about-side-img--c"
                src={encodeURI('/img/airpods max.webp')}
                alt=""
                decoding="async"
            />

            <div
                className="about-side-aa"
                style={{ color: textColor }}
            >
                Aa
            </div>
        </div>
    ), [textColor]);

    const steveNode = useMemo(() => (
        <div className="about-steve-wrap">
            <img
                className="about-steve-img"
                src={encodeURI('/img/steve.webp')}
                alt=""
                decoding="async"
            />
        </div>
    ), []);

    const [p5Highlight, setP5Highlight] = useState(false);
    const p5HighlightRef = useRef<HTMLSpanElement | null>(null);

    const contentBlocks = useMemo(() => ([
        <p
            key="p1"
            style={{
                fontSize: '1.4rem',
                lineHeight: '1.6',
                color: subTextColor,
                margin: 0,
            }}
        >
            Cosas que conecten con las personas. Cosas que se vean, se sientan, y funcionen pensando en ellos. <span style={{ color: textColor, fontWeight: 500 }}>Simples pero sofisticadas.</span>
        </p>,

        <p
            key="p2"
            style={{
                fontSize: '1.28rem',
                lineHeight: '1.6',
                color: subTextColor,
                margin: 0,
            }}
        >
            Desde pequeño supe que mi vida estaría para siempre ligada a la tecnología y me dedicaría a descubrir qué tan lejos se podía llegar al usarla. Conforme fui creciendo descubrí que la tecnología tiene que ir de la mano con un gran diseño para llegar a la excelencia.
        </p>,

        <blockquote
            key="q"
            style={{
                margin: '1rem 0',
                paddingLeft: '1rem',
                borderLeft: `3px solid ${darkMode ? '#555' : '#ddd'}`,
                fontStyle: 'italic',
                color: subTextColor,
                fontSize: '1.28rem',
            }}
        >
            “El diseño no es solo como se ve y se siente. El diseño es como funciona” — Steve Jobs
        </blockquote>,

        <p
            key="p3"
            style={{
                fontSize: '1.28rem',
                lineHeight: '1.6',
                color: subTextColor,
                margin: 0,
            }}
        >
            Estudié ingeniería en tecnología de software en la Universidad Autónoma de Nuevo León, para luego cambiar a estudiar diseño y producción de videojuegos, en donde me sumergí completamente en la multidisciplinidad multimedia.
        </p>,

        <p
            key="p4"
            style={{
                fontSize: '1.28rem',
                lineHeight: '1.6',
                color: subTextColor,
                margin: 0,
            }}
        >
            Actualmente trabajo en <strong>Vidanta</strong>, un conglomerado de los resorts más grandes de México, dedicándome a la creación de contenido e innovación mediante inteligencia artificial.
        </p>,

        <p
            key="p5"
            style={{
                fontSize: '1.4rem',
                lineHeight: '1.6',
                color: textColor,
                fontWeight: 500,
                margin: 0,
                marginTop: '0.5rem',
            }}
        >
            Quiero seguir creando grandes cosas. Me importa el progreso tecnológico y quiero mejorar lo existente.{' '}
            <span
                ref={p5HighlightRef}
                className={`about-highlight ${p5Highlight ? 'about-highlight--on' : ''}`}
            >
                Estoy bastante seguro de que siempre será así.
            </span>
        </p>,

        <div key="cta" className="about-cta">
            <div className="about-cta-title" style={{ color: textColor }}>
                Sé parte de mi
                <br />
                viaje.
            </div>

            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', justifyContent: 'center' }}>
                <a
                    className="about-cta-button"
                    data-gamepad-center="true"
                    href="mailto:leonsanchez09@protonmail.com?subject=Hablemos&body=Hola%20Leo%2C%0A%0A"
                >
                    ¡hablemos!
                </a>
            </div>
        </div>,

        <div
            key="social"
            style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '1rem',
                marginTop: '3rem',
            }}
        >
            <div style={{
                display: 'flex',
                justifyContent: 'center',
                gap: '1.5rem',
                flexWrap: 'wrap',
            }}>
                {[
                    { href: "https://www.linkedin.com/in/leosanxyz/", label: "linkedin" },
                    { href: "https://www.instagram.com/leosanxyz/", label: "instagram" },
                    { href: "https://x.com/leosanxyz", label: "twitter" },
                ].map((item, i) => (
                    <a
                        key={i}
                        className="about-social-link"
                        data-gamepad-center="true"
                        href={item.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                            color: textColor,
                            textDecoration: 'none',
                            fontWeight: 600,
                        }}
                    >
                        {item.label}
                    </a>
                ))}
            </div>

            <a
                href="mailto:leonsanchez09@protonmail.com"
                className="about-social-email"
                data-gamepad-center="true"
                style={{
                    color: subTextColor,
                    textDecoration: 'none',
                    textAlign: 'center',
                    fontWeight: 500,
                }}
            >
                leonsanchez09@protonmail.com
            </a>
        </div>,
    ]), [darkMode, subTextColor, textColor, p5Highlight]);

    const totalBlocks = 1 + contentBlocks.length;
    const [visible, setVisible] = useState<boolean[]>(() => Array(totalBlocks).fill(false));
    const [blockDelays, setBlockDelays] = useState<number[]>(() => Array(totalBlocks).fill(0));
    const blockRefs = useRef<Array<HTMLElement | null>>([]);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const sidePortalRef = useRef<HTMLDivElement | null>(null);
    const stevePortalRef = useRef<HTMLDivElement | null>(null);
    const bookStackPortalRef = useRef<HTMLDivElement | null>(null);

    const [mounted, setMounted] = useState(false);
    const [collageRevealed, setCollageRevealed] = useState(false);
    const [steveRevealed, setSteveRevealed] = useState(false);
    const [booksSideRevealed, setBooksSideRevealed] = useState(false);
    const [steveReadyOnScroll, setSteveReadyOnScroll] = useState(false);
    const [booksReadyOnScroll, setBooksReadyOnScroll] = useState(false);

    const p1Visible = Boolean(visible[IDX.P1]);
    const quoteVisible = Boolean(visible[IDX.QUOTE]);
    const p4Visible = Boolean(visible[IDX.P4]);
    const bookStackRevealed = Boolean(
        prefersReducedMotion || (sideBooks ? booksSideRevealed : p4Visible)
    );

    useEffect(() => {
        setVisible((prev) => {
            if (prev.length === totalBlocks) return prev;
            const next = Array(totalBlocks).fill(false) as boolean[];
            for (let i = 0; i < Math.min(prev.length, next.length); i++) next[i] = prev[i];
            return next;
        });
        setBlockDelays((prev) => {
            if (prev.length === totalBlocks) return prev;
            const next = Array(totalBlocks).fill(0) as number[];
            for (let i = 0; i < Math.min(prev.length, next.length); i++) next[i] = prev[i];
            return next;
        });
    }, [totalBlocks]);

    useEffect(() => {
        setMounted(true);
    }, []);

    // 1st side element (right): Collage enters strictly after Header & P1
    useEffect(() => {
        if (prefersReducedMotion === null) return;
        if (prefersReducedMotion) {
            setCollageRevealed(true);
            return;
        }
        if (!p1Visible) return;

        const t = window.setTimeout(() => setCollageRevealed(true), 200);
        return () => window.clearTimeout(t);
    }, [prefersReducedMotion, p1Visible]);

    // 2nd side element (left): Steve Jobs enters as you scroll into the quote (after Collage)
    useEffect(() => {
        if (prefersReducedMotion === null) return;
        if (prefersReducedMotion) {
            setSteveRevealed(true);
            return;
        }
        if (isDesktopWide) {
            if (!collageRevealed || !quoteVisible || !steveReadyOnScroll) return;
            const t = window.setTimeout(() => setSteveRevealed(true), 90);
            return () => window.clearTimeout(t);
        }
        if (!quoteVisible) return;
        const t = window.setTimeout(() => setSteveRevealed(true), 120);
        return () => window.clearTimeout(t);
    }, [prefersReducedMotion, isDesktopWide, collageRevealed, quoteVisible, steveReadyOnScroll]);

    // 3rd side element (right): BookStack enters consecutively after Steve as you scroll further
    useEffect(() => {
        if (prefersReducedMotion === null) return;
        if (prefersReducedMotion) {
            setBooksSideRevealed(true);
            return;
        }
        if (!sideBooks) return;
        if (!steveRevealed || !booksReadyOnScroll) return;

        const t = window.setTimeout(() => setBooksSideRevealed(true), 100);
        return () => window.clearTimeout(t);
    }, [prefersReducedMotion, sideBooks, steveRevealed, booksReadyOnScroll]);

    useEffect(() => {
        if (prefersReducedMotion === null) return;
        if (prefersReducedMotion) {
            setP5Highlight(true);
            return;
        }
        if (p5Highlight) return;

        const el = p5HighlightRef.current;
        if (!el) return;

        const root = getScrollParent(el);

        let timeoutId = 0;
        const observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                timeoutId = window.setTimeout(() => setP5Highlight(true), 140);
                observer.disconnect();
                break;
            }
        }, {
            root,
            threshold: 0.4,
            rootMargin: '0px 0px -12% 0px',
        });

        observer.observe(el);

        return () => {
            observer.disconnect();
            if (timeoutId) window.clearTimeout(timeoutId);
        };
    }, [p5Highlight, prefersReducedMotion]);

    useEffect(() => {
        if (prefersReducedMotion === null) return;
        if (prefersReducedMotion) {
            setVisible(Array(totalBlocks).fill(true));
            setBlockDelays(Array(totalBlocks).fill(0));
            return;
        }

        const firstEl = blockRefs.current.find(Boolean) ?? null;
        const root = getScrollParent(firstEl);
        let isInitialBatch = true;

        const observer = new IntersectionObserver((entries) => {
            const newlyVisible: number[] = [];
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                const idxAttr = (entry.target as HTMLElement).getAttribute('data-reveal-idx');
                const idx = idxAttr ? Number(idxAttr) : NaN;
                if (Number.isFinite(idx)) {
                    newlyVisible.push(idx);
                    observer.unobserve(entry.target);
                }
            }
            if (newlyVisible.length === 0) {
                isInitialBatch = false;
                return;
            }

            // Always sort top-to-bottom so lower blocks never animate before upper blocks
            newlyVisible.sort((a, b) => a - b);
            const stepMs = isInitialBatch ? 65 : 40;
            isInitialBatch = false;

            setBlockDelays((prev) => {
                const next = prev.slice();
                newlyVisible.forEach((idx, order) => {
                    next[idx] = order * stepMs;
                });
                return next;
            });

            setVisible((prev) => {
                let changed = false;
                const next = prev.slice();
                for (const idx of newlyVisible) {
                    if (!next[idx]) {
                        next[idx] = true;
                        changed = true;
                    }
                }
                return changed ? next : prev;
            });
        }, {
            root: root ?? null,
            threshold: 0.2,
            // Wait until lower blocks rise clearly above the bottom fade edge
            rootMargin: '0px 0px -14% 0px',
        });

        for (const el of blockRefs.current) {
            if (el) observer.observe(el);
        }

        return () => observer.disconnect();
    }, [prefersReducedMotion, totalBlocks]);

    // Single synchronous DOM-driven scroll sync for all desktop side portals.
    // Reads transform-free layout offsets and writes GPU transform/opacity directly
    // to portal refs so scrolling stays 1:1 with zero React re-renders and zero first-scroll jump.
    useLayoutEffect(() => {
        if (!mounted || (!isDesktopWide && !sideBooks)) return;

        const container = containerRef.current;
        const scrollRoot = getScrollParent(container);
        if (!container || !scrollRoot) return;

        let cachedRootTop = 0;
        let cachedRootBottom = 0;
        let cachedAboutLeft = 0;
        let cachedAboutRight = 0;
        let cachedP1BaseTop = 0;
        let cachedP1Height = 0;
        let cachedQuoteBaseTop = 0;
        let cachedQuoteHeight = 0;
        let cachedP4BaseTop = 0;
        let cachedP4Height = 0;
        let steveTriggered = false;
        let booksTriggered = false;

        const measureLayout = () => {
            const rootRect = scrollRoot.getBoundingClientRect();
            const aboutRect = container.getBoundingClientRect();
            const currentScroll = scrollRoot.scrollTop;
            // container itself has position:relative and no transform, so adding scrollTop
            // yields its exact viewport Y at scrollTop = 0, immune to child reveal transforms.
            const containerBaseTop = aboutRect.top + currentScroll;
            const p1 = blockRefs.current[IDX.P1];
            const quote = blockRefs.current[IDX.QUOTE];
            const p4 = blockRefs.current[IDX.P4];

            cachedRootTop = rootRect.top;
            cachedRootBottom = rootRect.bottom;
            cachedAboutLeft = aboutRect.left;
            cachedAboutRight = aboutRect.right;

            if (p1) {
                cachedP1BaseTop = containerBaseTop + getOffsetTopWithin(p1, container);
                cachedP1Height = p1.offsetHeight;
            }
            if (quote) {
                cachedQuoteBaseTop = containerBaseTop + getOffsetTopWithin(quote, container);
                cachedQuoteHeight = quote.offsetHeight;
            }
            if (p4) {
                cachedP4BaseTop = containerBaseTop + getOffsetTopWithin(p4, container);
                cachedP4Height = p4.offsetHeight;
            }
        };

        const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

        const applyPositions = () => {
            const scrollTop = scrollRoot.scrollTop;
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const canScroll = scrollRoot.scrollHeight > scrollRoot.clientHeight + 40;
            const reduced = reducedMotionQuery.matches;
            const minTop = cachedRootTop + 24;
            const fadeStart = minTop + 32;

            // Soft brake above minTop so elements drift gently while shrinking & fading out
            const dampTop = (candidate: number) =>
                candidate >= minTop ? candidate : minTop - (minTop - candidate) * 0.25;
            const exitScale = (alpha: number) => (reduced ? 1 : 0.74 + 0.26 * alpha);

            // 1. Hardware & typography collage (right side, anchored to P1)
            const sideEl = sidePortalRef.current;
            if (sideEl && isDesktopWide) {
                const gap = 56;
                const width = 320;
                const margin = 24;
                const left = Math.min(cachedAboutRight + gap, vw - width - margin);
                const firstTop = cachedP1BaseTop - scrollTop;
                const firstBottom = firstTop + cachedP1Height;
                const top = dampTop(firstTop);
                const hasSpace = vw >= cachedAboutRight + gap + Math.min(width, 240);
                const alpha = hasSpace ? smoothstep((firstBottom - fadeStart) / 170) : 0;

                sideEl.style.transform = `translate3d(${left}px, ${top}px, 0) scale(${exitScale(alpha).toFixed(4)})`;
                sideEl.style.opacity = String(alpha);
            }

            // 2. Steve Jobs portrait (left side, anchored to Quote)
            const steveEl = stevePortalRef.current;
            if (steveEl && isDesktopWide) {
                const gap = 72;
                const width = 320;
                const margin = 24;
                const leftCandidate = cachedAboutLeft - gap - width;
                const left = Math.max(margin, leftCandidate);
                const quoteTop = cachedQuoteBaseTop - scrollTop;
                const quoteBottom = quoteTop + cachedQuoteHeight;
                const top = dampTop(quoteTop - 170);
                const hasSpace = leftCandidate >= margin;
                const alpha = hasSpace ? smoothstep((quoteBottom - fadeStart) / 190) : 0;

                steveEl.style.transform = `translate3d(${left}px, ${top}px, 0) scale(${exitScale(alpha).toFixed(4)})`;
                steveEl.style.opacity = String(alpha);

                // Trigger Steve only once the user starts scrolling into his quote (or if page cannot scroll)
                if (!steveTriggered && (!canScroll || (scrollTop >= 36 && quoteTop <= cachedRootBottom - 120))) {
                    steveTriggered = true;
                    setSteveReadyOnScroll(true);
                }
            }

            // 3. BookStack (right side, anchored to P4 so it alternates cleanly below Steve Jobs)
            const booksEl = bookStackPortalRef.current;
            if (booksEl && sideBooks) {
                const gap = 56;
                const width = 280;
                const margin = 24;
                const left = Math.min(cachedAboutRight + gap, vw - width - margin);
                const p4Top = cachedP4BaseTop - scrollTop;
                const p4Bottom = p4Top + cachedP4Height;
                const top = dampTop(p4Top - 24);
                const hasSpace = vw >= cachedAboutRight + gap + Math.min(width, 200);
                const alpha = hasSpace ? smoothstep((p4Bottom + 90 - fadeStart) / 180) : 0;

                booksEl.style.transform = `translate3d(${left}px, ${top}px, 0) scale(${exitScale(alpha).toFixed(4)})`;
                booksEl.style.opacity = String(alpha);
                booksEl.style.pointerEvents = alpha > 0.08 ? 'auto' : 'none';
                booksEl.style.visibility = alpha > 0.01 ? 'visible' : 'hidden';

                // Trigger BookStack once it rises comfortably into view below Steve Jobs
                if (!booksTriggered && (!canScroll || (scrollTop >= 220 && top + 200 <= vh - 16))) {
                    booksTriggered = true;
                    setBooksReadyOnScroll(true);
                }
            }
        };

        const syncAll = () => {
            measureLayout();
            applyPositions();
        };

        syncAll();

        const ro = new ResizeObserver(syncAll);
        ro.observe(container);
        ro.observe(scrollRoot);

        scrollRoot.addEventListener('scroll', applyPositions, { passive: true });
        window.addEventListener('resize', syncAll, { passive: true });
        document.fonts?.ready.then(syncAll);

        return () => {
            ro.disconnect();
            scrollRoot.removeEventListener('scroll', applyPositions);
            window.removeEventListener('resize', syncAll);
        };
    }, [mounted, isDesktopWide, sideBooks, IDX.P1, IDX.QUOTE, IDX.P4]);

    return (
        <div
            ref={containerRef}
            style={{
                maxWidth: '540px',
                margin: '0 auto',
                paddingTop: '2rem',
                position: 'relative',
            }}
        >
            {/* Header with avatar */}
            <div
                ref={(el) => { blockRefs.current[0] = el; }}
                data-reveal-idx={0}
                data-gamepad-target="true"
                data-gamepad-center="true"
                data-gamepad-axis="vertical"
                tabIndex={-1}
                className={`about-reveal about-reading-block ${visible[0] ? 'about-reveal--visible' : ''}`}
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    marginBottom: '3rem',
                    transitionDelay: `${blockDelays[0] ?? 0}ms`,
                }}
            >
                <div style={{
                    width: '60px',
                    height: '60px',
                    borderRadius: '50%',
                    border: `2px solid ${darkMode ? '#555' : '#ddd'}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: '1.5rem',
                    backgroundColor: darkMode ? '#333' : '#fff',
                }}>
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={darkMode ? '#eee' : '#333'} strokeWidth="1.5">
                        <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2z" />
                        <path d="M8 14s1.5 2 4 2 4-2 4-2" />
                        <circle cx="9" cy="9" r="1" fill={darkMode ? '#eee' : '#333'} />
                        <circle cx="15" cy="9" r="1" fill={darkMode ? '#eee' : '#333'} />
                    </svg>
                </div>

                {headerNode}
            </div>

            {/* Collage: desktop goes to document.body (no clipping by scroll container) */}
            {mounted && isDesktopWide && createPortal(
                <div
                    ref={sidePortalRef}
                    aria-hidden="true"
                    className="about-side-media"
                    style={{ opacity: 0 }}
                >
                    <div className={`about-reveal about-reveal--media ${collageRevealed ? 'about-reveal--visible' : ''}`}>
                        {sideCollageNode}
                    </div>
                </div>,
                document.body
            )}

            {/* Steve image: desktop goes to document.body */}
            {mounted && isDesktopWide && createPortal(
                <div
                    ref={stevePortalRef}
                    aria-hidden="true"
                    className="about-steve-media"
                    style={{
                        opacity: 0,
                        // @ts-expect-error CSS custom prop
                        ['--steve-size']: '460px',
                    }}
                >
                    <div className={`about-reveal about-reveal--media ${steveRevealed ? 'about-reveal--visible' : ''}`}>
                        {steveNode}
                    </div>
                </div>,
                document.body
            )}

            {/* BookStack: desktop portal */}
            {mounted && sideBooks && createPortal(
                <div
                    ref={bookStackPortalRef}
                    className="about-bookstack-media"
                    style={{ opacity: 0, visibility: 'hidden' }}
                >
                    <div className={`about-reveal about-reveal--media ${bookStackRevealed ? 'about-reveal--visible' : ''}`}>
                        <BookStack onGoToBooks={onGoToBooks} darkMode={darkMode} />
                    </div>
                </div>,
                document.body
            )}

            {/* Main content - text blocks */}
            <div style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '1.5rem',
                textAlign: 'left',
            }}>
                {contentBlocks.map((node, i) => {
                    const nodeKey = (node as { key?: React.Key })?.key ?? i;
                    const blockIndex = i + 1;
                    const isReadingBlock = blockIndex <= IDX.P5;
                    return (
                        <React.Fragment key={nodeKey}>
                            <div
                                ref={(el) => { blockRefs.current[blockIndex] = el; }}
                                data-reveal-idx={blockIndex}
                                data-gamepad-target={isReadingBlock ? 'true' : undefined}
                                data-gamepad-center={isReadingBlock ? 'true' : undefined}
                                data-gamepad-axis={isReadingBlock ? 'vertical' : undefined}
                                tabIndex={isReadingBlock ? -1 : undefined}
                                className={`about-reveal ${isReadingBlock ? 'about-reading-block ' : ''}${visible[blockIndex] ? 'about-reveal--visible' : ''}`}
                                style={{
                                    transitionDelay: `${prefersReducedMotion ? 0 : (blockDelays[blockIndex] ?? 0)}ms`,
                                }}
                            >
                                {node}
                            </div>

                            {/* Mobile/tablet: show collage in flow after first paragraph */}
                            {i === 0 && isDesktopWide === false ? (
                                <div
                                    role="img"
                                    aria-label="Objetos que me inspiran"
                                    data-gamepad-target="true"
                                    data-gamepad-center="true"
                                    data-gamepad-axis="vertical"
                                    tabIndex={-1}
                                    className="about-side-media about-media-target"
                                >
                                    <div className={`about-reveal about-reveal--media ${collageRevealed ? 'about-reveal--visible' : ''}`}>
                                        {sideCollageNode}
                                    </div>
                                </div>
                            ) : null}

                            {/* Mobile/tablet: show Steve in flow after quote (idx 2) */}
                            {i === 2 && isDesktopWide === false ? (
                                <div
                                    role="img"
                                    aria-label="Steve Jobs"
                                    data-gamepad-target="true"
                                    data-gamepad-center="true"
                                    data-gamepad-axis="vertical"
                                    tabIndex={-1}
                                    className="about-steve-media about-steve-media--inline about-media-target"
                                    style={{
                                        // @ts-expect-error CSS custom prop
                                        ['--steve-size']: '280px',
                                    }}
                                >
                                    <div className={`about-reveal about-reveal--media ${steveRevealed ? 'about-reveal--visible' : ''}`}>
                                        {steveNode}
                                    </div>
                                </div>
                            ) : null}

                            {/* Mobile/tablet: show BookStack in flow after p4 (idx 4) */}
                            {i === 4 && sideBooks === false ? (
                                <div
                                    className="about-bookstack-media about-bookstack-media--inline"
                                >
                                    <div className={`about-reveal about-reveal--media ${bookStackRevealed ? 'about-reveal--visible' : ''}`}>
                                        <BookStack onGoToBooks={onGoToBooks} darkMode={darkMode} />
                                    </div>
                                </div>
                            ) : null}
                        </React.Fragment>
                    );
                })}
            </div>
        </div>
    );
};

export default AboutMe;
