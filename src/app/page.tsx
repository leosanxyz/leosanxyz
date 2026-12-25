"use client";
import { useEffect, useLayoutEffect, useRef, useState, useCallback, startTransition } from "react";
import Matter from "matter-js";
import dynamic from 'next/dynamic';
import { useWindowSize } from '@/hooks';
import { prefetchArenaImages, prefetchArenaList } from '@/utils/arenaImages';
import Screensaver from './components/Screensaver';
import HomeNavigation from './components/HomeNavigation';
import MorphingHoverList from './components/MorphingHoverList';
import MobileGameControls, { type GameHaptic } from './components/MobileGameControls';

import BookDetail from './components/BookDetail';
import BookGallery from './components/BookGallery';
import SiteControls from './components/SiteControls';
import type { Book } from '@/data/books';
import type { AsciiPlayback } from '@/utils/asciiTypes';
import { readAsciiAnimation } from '@/utils/readAscii';

// Lazy-load heavy optional components
const Typewriter = dynamic(() => import('./components/Typewriter'));
const AsciiAnimation = dynamic(() => import('./components/AsciiAnimation'), { ssr: false });
const AboutMe = dynamic(() => import('./components/AboutMe'));

// Define un tipo para las propiedades personalizadas de los bloques
interface BouncingBlock extends Matter.Body {
  bounceStart?: number;
  noteFrequency?: number;
}

// Define un tipo para la estructura de un post
interface Post {
  slug: string;
  title: string;
}

interface PostMeta {
  title: string;
  date: string | null;
  types: string[];
}

function formatPostDate(dateStr: string): string {
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateStr;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

interface CachedPostContent {
  slug: string;
  content: string;
  meta: PostMeta;
  hasGif: boolean;
}

type WebHapticsInstance = InstanceType<(typeof import("web-haptics"))["WebHaptics"]>;

const HAPTIC_FALLBACK_DURATION: Record<GameHaptic, number> = {
  selection: 8,
  medium: 25,
  rigid: 10,
};

export default function Home() {
  const sceneRef = useRef<HTMLDivElement>(null);
  const hapticsRef = useRef<WebHapticsInstance | null>(null);
  const [hapticsSupported, setHapticsSupported] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const soundRef = useRef(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const blocksRef = useRef<BouncingBlock[]>([]);
  const playAnimationRef = useRef<(() => void) | null>(null);
  const wakeSceneRef = useRef<(() => void) | null>(null);
  const [viewMode, setViewMode] = useState<'home' | 'blog' | 'post' | 'about' | 'books' | 'book'>('home');
  const [posts, setPosts] = useState<Post[]>([]);
  const [hasLoadedPosts, setHasLoadedPosts] = useState(false);
  const [isLoadingPosts, setIsLoadingPosts] = useState(false);
  const [errorLoadingPosts, setErrorLoadingPosts] = useState<string | null>(null);
  const postsFetchInFlightRef = useRef(false);

  const postRequest = useRef<{ slug: string; controller: AbortController } | null>(null);
  const postCacheRef = useRef<Map<string, CachedPostContent>>(new Map());
  const postInFlightRef = useRef<Map<string, Promise<CachedPostContent>>>(new Map());
  const asciiCacheRef = useRef<Map<string, AsciiPlayback | null>>(new Map());
  const asciiInFlightRef = useRef<Map<string, Promise<AsciiPlayback | null>>>(new Map());
  const [loadingPostSlug, setLoadingPostSlug] = useState<string | null>(null);
  const [post, setPost] = useState<{
    slug: string;
    content?: string;
    meta?: PostMeta;
    hasGif?: boolean;
    asciiData?: AsciiPlayback | null;
    error?: string;
  } | null>(null);
  const [exitingView, setExitingView] = useState<'blog' | 'post' | null>(null);
  const activeLayer = useRef<HTMLDivElement>(null);
  const exitingLayer = useRef<HTMLDivElement>(null);
  const windowSize = useWindowSize();
  const isDesktop = windowSize.width >= 900;
  const [screensaver, setScreensaver] = useState<'open' | 'closing' | null>(null);
  const showScreensaver = screensaver !== null;
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const galleryScroll = useRef(0);
  const previousCover = useRef<DOMRect | null>(null);
  const contentContainerRef = useRef<HTMLDivElement>(null);
  const edgesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSoundEnabled(window.innerWidth >= 600);
  }, []);

  useLayoutEffect(() => {
    soundRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => () => postRequest.current?.controller.abort(), []);

  useLayoutEffect(() => {
    for (const block of blocksRef.current) {
      block.render.fillStyle = darkMode ? '#ddd' : '#222';
      block.render.strokeStyle = darkMode ? '#eee' : '#444';
    }
    wakeSceneRef.current?.();
    // Aplicar estilos al body para eliminar márgenes blancos
    document.body.style.backgroundColor = darkMode ? '#1a1a1a' : '#f8fafc';
    document.body.style.margin = '0';
    document.body.style.padding = '0';
    document.body.style.overflow = 'hidden';

    // Aplicar clase para detectar modo oscuro a nivel global
    if (darkMode) {
      document.documentElement.classList.add('dark-mode');
    } else {
      document.documentElement.classList.remove('dark-mode');
    }
  }, [darkMode]);

  useEffect(() => {
    const timeoutId = window.setTimeout(prefetchArenaList, 250);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    void import("web-haptics").then(({ WebHaptics }) => {
      const haptics = new WebHaptics();
      if (cancelled) {
        haptics.destroy();
        return;
      }

      hapticsRef.current = haptics;
      setHapticsSupported(WebHaptics.isSupported);
    });

    return () => {
      cancelled = true;
      hapticsRef.current?.destroy();
      hapticsRef.current = null;
    };
  }, []);

  useEffect(() => {
    // Audio setup for block bounce sounds
    // Se crea como referencia para poder accederlo de manera lazy al interactuar con la página
    let audioContext: AudioContext | null = null;

    // Función para crear o resumir el contexto de audio (necesario para Safari)
    const getAudioContext = () => {
      if (!audioContext) {
        // Crear el contexto de audio si no existe
        audioContext = new (window.AudioContext)();
      }

      // En Safari y Chrome, el contexto inicialmente está en estado "suspended"
      if (audioContext.state === 'suspended') {
        audioContext.resume();
      }

      return audioContext;
    };

    // Función para tocar un sonido que funciona en Safari y móviles
    const playSound = (frequency: number) => {
      if (!soundRef.current) return;

      try {
        const ctx = getAudioContext();
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(frequency, ctx.currentTime);

        const gainNode = ctx.createGain();
        gainNode.gain.setValueAtTime(0.2, ctx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);

        osc.connect(gainNode).connect(ctx.destination);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.2);
      } catch (err) {
        console.log("Error reproduciendo sonido:", err);
      }
    };

    let width = window.innerWidth;
    let height = window.innerHeight;
    const blockSize = 40;
    const word = "leosan";
    const spacing = 5;

    // Setup Matter.js
    const Engine = Matter.Engine,
      Render = Matter.Render,
      Runner = Matter.Runner,
      Bodies = Matter.Bodies,
      Composite = Matter.Composite,
      Mouse = Matter.Mouse,
      MouseConstraint = Matter.MouseConstraint;

    const engine = Engine.create();

    const render = Render.create({
      element: sceneRef.current!,
      engine: engine,
      options: {
        width,
        height,
        wireframes: false,
        background: 'transparent',
      },
    });

    // Suelo invisible más abajo
    const ground = Bodies.rectangle(
      width / 2,
      height + 40, // más abajo para que no se vea
      width,
      80,
      {
        isStatic: true,
        render: { visible: false }, // invisible
      }
    );

    // Paredes invisibles laterales
    const leftWall = Bodies.rectangle(-20, height / 2, 40, height * 2, {
      isStatic: true,
      render: { visible: false },
    });
    const rightWall = Bodies.rectangle(width + 20, height / 2, 40, height * 2, {
      isStatic: true,
      render: { visible: false },
    });

    const titleWidth = word.length * (blockSize + spacing) - spacing;
    const getTitlePosition = (viewportWidth: number) => {
      const mobile = viewportWidth < 600;
      const rightMargin = mobile ? 40 : viewportWidth * 0.08 + 24;

      const available = viewportWidth - titleWidth;
      const left = Math.min(available - 5, Math.max(64, available - rightMargin));
      return {
        x: left + blockSize / 2,
        y: mobile ? 100 : 120,
      };
    };

    // Bloques de 'leosan' como estáticos en la parte superior derecha (más abajo)
    let titlePosition = getTitlePosition(width);
    const blocks: BouncingBlock[] = [];
    for (let i = 0; i < word.length; i++) {
      const block: BouncingBlock = Bodies.rectangle(
        titlePosition.x + i * (blockSize + spacing),
        titlePosition.y,
        blockSize,
        blockSize,
        {
          isStatic: true,
          render: {
            fillStyle: '#222',
            strokeStyle: '#444',
            lineWidth: 2,
          },
          label: word[i],
        }
      );
      block.noteFrequency = 261.63 * 2 ** (i / 12);
      blocks.push(block);
    }

    // Guardar referencia a los bloques para poder accederlos más tarde
    blocksRef.current = blocks;

    // Figuras dinámicas apiladas encima de los bloques
    const figures: Matter.Body[] = [
      Bodies.rectangle(titlePosition.x + 60, titlePosition.y - 60, 60, 30, { restitution: 0.5, render: { fillStyle: '#f59e42' } }),
      Bodies.circle(titlePosition.x + 120, titlePosition.y - 100, 20, { restitution: 0.8, render: { fillStyle: '#10b981' } }),
      Bodies.polygon(titlePosition.x + 180, titlePosition.y - 80, 3, 30, { restitution: 0.7, render: { fillStyle: '#fbbf24' } }),
      Bodies.rectangle(titlePosition.x + 200, titlePosition.y - 60, 30, 70, { restitution: 0.4, render: { fillStyle: '#6366f1' } }),
      Bodies.rectangle(titlePosition.x + 40, titlePosition.y - 120, 40, 40, { restitution: 0.8, render: { fillStyle: '#f43f5e' } }),
    ];

    Composite.add(engine.world, [ground, leftWall, rightWall, ...blocks, ...figures]);

    // Mouse control
    const mouse = Mouse.create(render.canvas);
    const mouseConstraint = MouseConstraint.create(engine, {
      mouse,
      constraint: {
        stiffness: 0.1,
        render: { visible: false },
      },
    });
    Composite.add(engine.world, mouseConstraint);

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const bounceBlock = (block: BouncingBlock, audible = true) => {
      if (block.bounceStart !== undefined) return;
      block.bounceStart = performance.now();
      wakeScene();
      if (audible) playSound(block.noteFrequency ?? 261.63);
    };

    const blockAt = (event: PointerEvent) => {
      const { offsetX: x, offsetY: y } = event;
      return blocks.find(({ position }) =>
        Math.abs(x - position.x) <= blockSize / 2 && Math.abs(y - position.y) <= blockSize / 2
      );
    };
    const pressBlock = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const block = blockAt(event);
      if (block) bounceBlock(block);
    };
    const pointAtBlock = (event: PointerEvent) => {
      render.canvas.style.cursor = blockAt(event) ? 'pointer' : '';
    };
    render.canvas.addEventListener('pointerdown', pressBlock);
    render.canvas.addEventListener('pointermove', pointAtBlock);

    // Usar el reloj de la escena evita un segundo bucle de animación por letra.
    Matter.Events.on(engine, 'beforeUpdate', () => {
      const now = performance.now();
      for (const block of blocks) {
        if (block.bounceStart === undefined) continue;
        const progress = Math.min((now - block.bounceStart) / 300, 1);
        const lift = reducedMotion.matches ? 4 : 40;
        Matter.Body.setPosition(block, {
          x: block.position.x,
          y: titlePosition.y - lift * 4 * progress * (1 - progress),
        });
        if (progress === 1) block.bounceStart = undefined;
      }
    });

    Matter.Events.on(render, "afterRender", () => {
      const ctx = render.context;
      ctx.save();
      ctx.font = "bold 28px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      // Letras de los bloques
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        ctx.fillStyle = b.render.fillStyle === "#ddd" ? "#333" : "#fff";
        ctx.fillText(b.label || '', b.position.x, b.position.y + 2);
      }
      ctx.restore();
    });

    let timers: number[] = [];
    const playWave = (audible: boolean) => {
      timers.forEach(window.clearTimeout);
      timers = blocks.map((block, index) => window.setTimeout(() => bounceBlock(block, audible), index * 100));
    };
    playAnimationRef.current = () => {
      if (window.AudioContext) getAudioContext();
      playWave(true);
    };
    if (!reducedMotion.matches) timers.push(window.setTimeout(() => playWave(false), 2000));

    // Con todo quieto cada cuadro sale igual: la escena se detiene y despierta con el puntero, un salto o un cambio de tamaño o color.
    const runner = Runner.create();
    let running = false;
    let stillUpdates = 0;
    const stopScene = () => {
      running = false;
      Render.stop(render);
      Runner.stop(runner);
    };
    function wakeScene() {
      stillUpdates = 0;
      if (running || document.hidden) return;
      running = true;
      Render.run(render);
      Runner.run(runner, engine);
    }
    Matter.Events.on(engine, 'afterUpdate', () => {
      const moving = Boolean(mouseConstraint.constraint.bodyB)
        || blocks.some((block) => block.bounceStart !== undefined)
        || figures.some((figure) => figure.speed > 0.05 || figure.angularSpeed > 0.005);
      stillUpdates = moving ? 0 : stillUpdates + 1;
      if (stillUpdates > 60) stopScene();
    });
    wakeSceneRef.current = wakeScene;
    render.canvas.addEventListener('pointerdown', wakeScene);
    wakeScene();

    // Pause/resume animation when tab visibility changes
    const handleVisibility = () => {
      if (document.hidden) stopScene();
      else wakeScene();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    // Redimensionar el canvas al cambiar el tamaño de la ventana
    const handleResize = () => {
      const previousWidth = width;
      const previousHeight = height;
      width = window.innerWidth;
      height = window.innerHeight;
      render.options.width = width;
      render.options.height = height;
      render.canvas.width = width;
      render.canvas.height = height;

      Matter.Body.scale(ground, width / previousWidth, 1);
      Matter.Body.setPosition(ground, { x: width / 2, y: height + 40 });
      Matter.Body.scale(leftWall, 1, height / previousHeight);
      Matter.Body.setPosition(leftWall, { x: -20, y: height / 2 });
      Matter.Body.scale(rightWall, 1, height / previousHeight);
      Matter.Body.setPosition(rightWall, { x: width + 20, y: height / 2 });

      const nextTitlePosition = getTitlePosition(width);
      const titleShift = {
        x: nextTitlePosition.x - titlePosition.x,
        y: nextTitlePosition.y - titlePosition.y,
      };

      for (const body of [...blocks, ...figures]) {
        Matter.Body.translate(body, titleShift);
      }
      titlePosition = nextTitlePosition;
      wakeScene();
    };
    window.addEventListener('resize', handleResize);

    // Limpieza
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('resize', handleResize);
      render.canvas.removeEventListener('pointerdown', pressBlock);
      render.canvas.removeEventListener('pointermove', pointAtBlock);
      timers.forEach(window.clearTimeout);
      render.canvas.removeEventListener('pointerdown', wakeScene);
      playAnimationRef.current = null;
      wakeSceneRef.current = null;
      void audioContext?.close();
      stopScene();
      Composite.clear(engine.world, false);
      Engine.clear(engine);
      if (render.canvas) render.canvas.remove();
    };
  }, []);

  // Función para obtener la lista de posts
  const fetchPosts = useCallback(async () => {
    if (postsFetchInFlightRef.current) return;
    postsFetchInFlightRef.current = true;
    setIsLoadingPosts(true);
    setErrorLoadingPosts(null);
    try {
      const response = await fetch('/api/posts');
      if (!response.ok) {
        throw new Error(`Error fetching posts: ${response.statusText}`);
      }
      const data = await response.json();
      if (data.error) {
        throw new Error(data.error);
      }
      setPosts(data.posts || []); // Asegurarse de que posts sea un array
      setHasLoadedPosts(true);
    } catch (error) {
      console.error("Failed to fetch posts:", error);
      setErrorLoadingPosts(error instanceof Error ? error.message : 'Unknown error occurred');
      setPosts([]); // Limpiar posts en caso de error
    } finally {
      postsFetchInFlightRef.current = false;
      setIsLoadingPosts(false);
    }
  }, []);

  // Prefetch blog list on mount so opening blog doesn't wait for a loading state
  useEffect(() => {
    void fetchPosts();
  }, [fetchPosts]);

  const fetchPostContent = useCallback((slug: string): Promise<CachedPostContent> => {
    const cached = postCacheRef.current.get(slug);
    if (cached) return Promise.resolve(cached);

    const existing = postInFlightRef.current.get(slug);
    if (existing) return existing;

    const promise = fetch(`/api/posts/${encodeURIComponent(slug)}`)
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || data.error) {
          throw new Error(data.error || response.statusText);
        }
        const entry: CachedPostContent = {
          slug,
          content: data.content,
          meta: data.meta,
          hasGif: Boolean(data.hasGif),
        };
        postCacheRef.current.set(slug, entry);
        return entry;
      })
      .finally(() => {
        postInFlightRef.current.delete(slug);
      });

    postInFlightRef.current.set(slug, promise);
    return promise;
  }, []);

  const fetchAsciiForSlug = useCallback((slug: string): Promise<AsciiPlayback | null> => {
    if (asciiCacheRef.current.has(slug)) {
      return Promise.resolve(asciiCacheRef.current.get(slug) ?? null);
    }

    const existing = asciiInFlightRef.current.get(slug);
    if (existing) return existing;

    const promise = fetch(`/api/posts/${encodeURIComponent(slug)}/ascii`)
      .then(async (response) => {
        if (!response.ok) return null;
        // Si la conexión se corta, queda lo que llegó y la siguiente vez se vuelve a pedir
        const ascii = await readAsciiAnimation(response, () => asciiCacheRef.current.delete(slug));
        asciiCacheRef.current.set(slug, ascii);
        return ascii;
      })
      .catch(() => null)
      .finally(() => {
        asciiInFlightRef.current.delete(slug);
      });

    asciiInFlightRef.current.set(slug, promise);
    return promise;
  }, []);

  const prefetchPost = useCallback((slug: string) => {
    void fetchPostContent(slug).catch(() => {});
    if (isDesktop) {
      void fetchAsciiForSlug(slug);
    }
  }, [fetchPostContent, fetchAsciiForSlug, isDesktop]);

  // Retry loading posts if entering blog after a failed or unfinished load
  useEffect(() => {
    if (viewMode === 'blog' && !hasLoadedPosts && !postsFetchInFlightRef.current) {
      void fetchPosts();
    }
  }, [viewMode, hasLoadedPosts, fetchPosts]);

  // Warm-import reader modules and prefetch visible posts so clicks open immediately
  useEffect(() => {
    if (viewMode !== 'blog') return;
    void import('./components/Typewriter');
    if (isDesktop) void import('./components/AsciiAnimation');
    for (const item of posts.slice(0, 4)) {
      prefetchPost(item.slug);
    }
  }, [viewMode, posts, isDesktop, prefetchPost]);

  // Load ASCII if viewport grows to desktop while reading a post
  useEffect(() => {
    if (viewMode !== 'post' || !isDesktop || !post?.hasGif || post.asciiData !== undefined) return;
    const slug = post.slug;
    void fetchAsciiForSlug(slug).then((asciiData) => {
      setPost((current) =>
        current && current.slug === slug ? { ...current, asciiData } : current
      );
    });
  }, [viewMode, isDesktop, post?.slug, post?.hasGif, post?.asciiData, fetchAsciiForSlug]);

  // Handler para la navegación
  const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement>, target: string) => {
    e.preventDefault();
    if (target === '/blog') {
      startTransition(() => setViewMode('blog'));
    } else if (target === '/about') {
      startTransition(() => setViewMode('about'));
      setSelectedBook(null);
    } else {
      prefetchArenaImages();
      setScreensaver('open');
    }
  };

  const closeScreensaver = () => {
    setScreensaver(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? null : 'closing');
  };

  useLayoutEffect(() => {
    const incoming = activeLayer.current;
    const outgoing = exitingLayer.current;
    if (!exitingView || !incoming || !outgoing) return;

    // Al invertir el recorrido a mitad del fundido, continuar desde la opacidad actual.
    const opacity = Number(getComputedStyle(outgoing).opacity);
    for (const layer of [incoming, outgoing]) {
      layer.getAnimations().forEach(animation => animation.cancel());
    }
    const options = { duration: 240 * opacity, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' };
    incoming.animate([{ opacity: 1 - opacity }, { opacity: 1 }], options);
    const fade = outgoing.animate([{ opacity }, { opacity: 0 }], { ...options, fill: 'forwards' });
    fade.onfinish = () => {
      setExitingView(null);
      if (exitingView === 'post') setPost(null);
    };
    return () => { fade.onfinish = null; };
  }, [exitingView]);

  const changeReaderView = (from: 'blog' | 'post') => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setExitingView(reduced ? null : from);
    setViewMode(from === 'blog' ? 'post' : 'blog');
    if (reduced && from === 'post') setPost(null);
  };

  const handlePostClick = async (e: React.MouseEvent<HTMLAnchorElement>, slug: string) => {
    e.preventDefault();
    // Clicking the same post while it's already opening should not cancel and restart the load.
    if (postRequest.current?.slug === slug) return;

    postRequest.current?.controller.abort();
    const controller = new AbortController();
    postRequest.current = { slug, controller };
    setLoadingPostSlug(slug);

    const attachAsciiIfNeeded = (entry: CachedPostContent) => {
      if (!isDesktop || !entry.hasGif) return;
      if (asciiCacheRef.current.has(slug)) return;
      void fetchAsciiForSlug(slug).then((asciiData) => {
        setPost((current) =>
          current && current.slug === slug ? { ...current, asciiData } : current
        );
      });
    };

    try {
      const cached = postCacheRef.current.get(slug);
      let entry: CachedPostContent;

      if (cached) {
        entry = cached;
      } else {
        const [loaded] = await Promise.all([
          fetchPostContent(slug),
          import('./components/Typewriter'),
          isDesktop && import('./components/AsciiAnimation'),
        ]);
        if (controller.signal.aborted) return;
        entry = loaded;
      }

      const cachedAscii = asciiCacheRef.current.get(slug);
      setPost({
        slug,
        content: entry.content,
        meta: entry.meta,
        hasGif: entry.hasGif,
        asciiData: cachedAscii,
      });
      attachAsciiIfNeeded(entry);
    } catch (error) {
      if (controller.signal.aborted) return;
      setPost({ slug, error: error instanceof Error ? error.message : 'No se pudo abrir el post.' });
    }

    if (postRequest.current?.controller === controller) {
      postRequest.current = null;
      setLoadingPostSlug(null);
    }
    changeReaderView('blog');
  };

  const triggerHapticFeedback = useCallback((pattern: GameHaptic, intensity = 0.45) => {
    if (hapticsRef.current) {
      void hapticsRef.current.trigger(pattern, { intensity });
      return;
    }

    navigator.vibrate?.(HAPTIC_FALLBACK_DURATION[pattern]);
  }, []);

  // Handler para volver (depende del viewMode)
  const handleGoBack = () => {
    if (viewMode === 'post') {
      changeReaderView('post');
    } else if (viewMode === 'book') {
      previousCover.current = contentContainerRef.current?.querySelector('.book-detail .book-cover')?.getBoundingClientRect() ?? null;
      setViewMode('books');
    } else if (viewMode === 'books') {
      startTransition(() => setViewMode('about'));
      setSelectedBook(null);
    } else if (viewMode === 'about') {
      startTransition(() => setViewMode('home'));
    } else if (viewMode === 'blog') {
      postRequest.current?.controller.abort();
      postRequest.current = null;
      setLoadingPostSlug(null);
      setExitingView(null);
      setPost(null);
      startTransition(() => setViewMode('home'));
      setErrorLoadingPosts(null);
    }
  };

  const handleBookClick = (book: Book, cover: DOMRect) => {
    galleryScroll.current = contentContainerRef.current?.scrollTop ?? 0;
    previousCover.current = cover;
    setSelectedBook(book);
    setViewMode('book');
  };

  const handleGoToBooks = () => {
    galleryScroll.current = 0;
    setSelectedBook(null);
    setViewMode('books');
  };

  useLayoutEffect(() => {
    const root = contentContainerRef.current;
    if (!root) return;
    root.scrollTop = viewMode === 'books' ? galleryScroll.current : 0;
    const from = previousCover.current;
    previousCover.current = null;
    if (!from || !selectedBook) return;

    // Medir después de restaurar el scroll y antes del primer repintado.
    const item = root.querySelector<HTMLElement>(viewMode === 'books'
      ? `.book-item[data-book-id="${selectedBook.id}"]`
      : '.book-detail-cover');
    const cover = item?.querySelector<HTMLElement>('.book-cover');
    if (!item || !cover) return;
    item.focus({ preventScroll: true });
    const bounds = root.getBoundingClientRect();
    const to = cover.getBoundingClientRect();
    if (from.bottom <= bounds.top || from.top >= bounds.bottom ||
        to.bottom <= bounds.top || to.top >= bounds.bottom ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    cover.parentElement?.animate([
      { zIndex: 10, transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})` },
      { zIndex: 10, transform: 'none' },
    ], { duration: 360, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  }, [viewMode, selectedBook]);

  useLayoutEffect(() => {
    const root = contentContainerRef.current;
    const edges = edgesRef.current;
    if (!root || !edges) return;

    const strength = (distance: number) => String(Math.min(1, Math.max(0, distance / 32)));
    const update = () => {
      const { scrollTop, scrollHeight, clientHeight } = root;
      edges.style.setProperty('--top', strength(scrollTop));
      edges.style.setProperty('--bottom', strength(scrollHeight - clientHeight - scrollTop));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(root);
    if (root.firstElementChild) observer.observe(root.firstElementChild);
    root.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      root.removeEventListener('scroll', update);
    };
  }, [viewMode]);

  const toggleSound = () => {
    if (!soundEnabled) playAnimationRef.current?.();
    setSoundEnabled(!soundEnabled);
  };

  // Estilo condicional para el contenedor principal
  const styleMainContainer = (mode: typeof viewMode): React.CSSProperties => ({
    position: 'fixed',
    top: '200px',
    textAlign: mode === 'home' ? 'center' : 'left',
    color: darkMode ? '#eee' : '#111',
    zIndex: 10,
    opacity: 1,
    maxWidth: '840px',
    maxHeight: 'calc(100vh - 240px)',
    ...(mode === 'post' && isDesktop
      ? {
        left: 'auto',
        right: '5vw',
        transform: 'none',
        width: '640px',
      }
      : {
        left: mode === 'home' ? '50%' : '80px',
        transform: mode === 'home' ? 'translateX(-50%)' : 'none',
        width: mode === 'home' ? '90%' : 'calc(100% - 80px)',
      }),
    ...(mode === 'about'
      ? {
        left: '50%',
        transform: 'translateX(-50%)',
        width: '90%',
        maxWidth: '740px',
      } : {}),
    ...(mode === 'books' || mode === 'book'
      ? {
        left: '50%',
        transform: 'translateX(-50%)',
        width: '95%',
        maxWidth: '1100px',
      } : {}),
    ...(mode === 'post'
      ? {
        bottom: '40px',
        borderRadius: '16px',
        backdropFilter: 'blur(8px)',
        boxShadow: `0 0 40px 40px ${darkMode ? 'rgba(26, 26, 26, 0.6)' : 'rgba(248, 250, 252, 0.6)'}`,
        background: darkMode
          ? 'radial-gradient(circle at center, rgba(26, 26, 26, 0.82) 0%, rgba(26, 26, 26, 0.7) 50%, rgba(26, 26, 26, 0.4) 80%, rgba(26, 26, 26, 0) 100%)'
          : 'radial-gradient(circle at center, rgba(248, 250, 252, 0.82) 0%, rgba(248, 250, 252, 0.7) 50%, rgba(248, 250, 252, 0.4) 80%, rgba(248, 250, 252, 0) 100%)',
      }
      : {
        backgroundColor: 'transparent',
        borderRadius: 0,
        backdropFilter: 'none',
        boxShadow: 'none',
        background: 'none',
      }),
  });

  const renderView = (mode: typeof viewMode) => {
    const active = mode === viewMode;
    return (
      <div
        ref={active ? activeLayer : exitingLayer}
        inert={!active || showScreensaver}
        style={!active ? { pointerEvents: 'none' } : undefined}
      >
        {mode === 'post' && isDesktop && !post?.error && (
          <AsciiAnimation
            key={post?.slug}
            darkMode={darkMode}
            asciiData={post?.asciiData}
            hasGif={post?.hasGif}
            postTitle={post?.slug}
          />
        )}
        <div className="main-content-frame" style={styleMainContainer(mode)} data-view={mode}>
          <div ref={active ? contentContainerRef : null} className="main-content-shell no-scrollbar">
            <div style={{ position: 'relative' }}>
              {mode === 'home' ? (
                // Vista Home: Navegación principal
                screensaver !== 'open' && <HomeNavigation darkMode={darkMode} onNavigate={handleNavClick} onScreensaverIntent={prefetchArenaImages} />
              ) : mode === 'about' ? (
                <AboutMe darkMode={darkMode} onGoToBooks={handleGoToBooks} />
              ) : mode === 'blog' ? (
                // Vista Blog: Lista de posts
                <div className="blog-list">
                  {errorLoadingPosts ? (
                    <p style={{ color: 'red' }}>Error: {errorLoadingPosts}</p>
                  ) : posts.length > 0 ? (
                    <MorphingHoverList
                      darkMode={darkMode}
                      items={posts.map((post) => ({
                        id: post.slug,
                        href: '#',
                        label: post.title,
                      }))}
                      onItemClick={(event, item) => handlePostClick(event, item.id)}
                      onItemHover={(item) => prefetchPost(item.id)}
                      loadingItemId={loadingPostSlug}
                      scrambleSpeed={25}
                      variant="blog"
                    />
                  ) : hasLoadedPosts && !isLoadingPosts ? (
                    <p style={{ color: darkMode ? '#ccc' : '#555' }}>No hay posts todavía.</p>
                  ) : null}
                </div>
              ) : mode === 'post' ? (
                post?.error ? (
                  <p style={{ color: 'red' }}>Error: {post.error}</p>
                ) : post?.content != null ? (
                  <Typewriter key={post.slug} text={post.content} scrollRef={contentContainerRef}>
                    {post.meta && !post.content.trimStart().startsWith('# ') ? (
                      <header className="post-header">
                        <h1 className="post-header__title">{post.meta.title}</h1>
                        {post.meta.date || post.meta.types.length > 0 ? (
                          <div className="post-header__meta">
                            {post.meta.date ? (
                              <time dateTime={post.meta.date}>{formatPostDate(post.meta.date)}</time>
                            ) : null}
                            {post.meta.types.map((type) => (
                              <span key={type} className="post-header__tag">
                                {type}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </header>
                    ) : null}
                  </Typewriter>
                ) : null
              ) : (
                <>
                  {/* Conservar las portadas ya cargadas durante la transición de vuelta en Safari. */}
                  <BookGallery hidden={mode === 'book'} darkMode={darkMode} onBookClick={handleBookClick} initialBookId={selectedBook?.id} />
                  {mode === 'book' && selectedBook && <BookDetail book={selectedBook} darkMode={darkMode} />}
                </>
              )}
            </div>
          </div>
          <div ref={active ? edgesRef : null} className="scroll-edges" aria-hidden="true">
            <div className="scroll-edge scroll-edge--top" />
            <div className="scroll-edge scroll-edge--bottom" />
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <style jsx global>{`
        html, body {
          margin: 0;
          padding: 0;
          overflow: hidden;
          width: 100%;
          height: 100%;
          background-color: ${darkMode ? '#1a1a1a' : '#f8fafc'};
        }
      `}</style>

      {/* Screensaver Component */}
      {showScreensaver ? (
        <Screensaver
          darkMode={darkMode}
          closing={screensaver === 'closing'}
          onClose={closeScreensaver}
          onExited={() => setScreensaver(null)}
        />
      ) : null}

      <div
        ref={sceneRef}
        className="fixed inset-0 w-full h-full min-h-screen z-0"
        style={{
          backgroundColor: darkMode ? '#1a1a1a' : '#f8fafc',
        }}
      />

      <MobileGameControls
        darkMode={darkMode}
        hapticsSupported={hapticsSupported}
        navigationEnabled={windowSize.width > 0 && windowSize.width < 600 && !showScreensaver}
        navigationKey={`${viewMode}:${selectedBook?.id ?? ''}:${showScreensaver}`}
        navigationRootRef={contentContainerRef}
        smoothScroll={
          viewMode === 'about' ||
          viewMode === 'post' ||
          viewMode === 'books' ||
          viewMode === 'book'
        }
        onBack={() => {
          if (showScreensaver) {
            closeScreensaver();
          } else {
            handleGoBack();
          }
        }}
        onHaptic={triggerHapticFeedback}
      />

      <SiteControls
        hidden={screensaver === 'open'}
        darkMode={darkMode}
        soundEnabled={soundEnabled}
        onToggleTheme={() => setDarkMode(!darkMode)}
        onToggleSound={toggleSound}
        onBack={viewMode === 'home' ? undefined : handleGoBack}
        onFeedback={() => triggerHapticFeedback('selection')}
      />

      {viewMode !== 'post' ? renderView(viewMode) : exitingView === 'blog' && renderView('blog')}
      {(viewMode === 'post' || exitingView === 'post') && renderView('post')}
    </>
  );
}
