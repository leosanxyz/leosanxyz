"use client";
import { useEffect, useRef, useState, useCallback, startTransition, type CSSProperties, type ReactNode } from "react";
import Matter from "matter-js";
import dynamic from 'next/dynamic';
import { useWindowSize } from '@/hooks';
import { prefetchArenaImages } from '@/utils/arenaImages';
import Typewriter from './components/Typewriter';
import Screensaver from './components/Screensaver';
import HomeNavigation from './components/HomeNavigation';
import MorphingHoverList from './components/MorphingHoverList';
import MobileGameControls, { type GameHaptic } from './components/MobileGameControls';

// Lazy-load heavy optional components
const ReactMarkdown = dynamic(() => import('react-markdown'));
const AsciiAnimation = dynamic(() => import('./components/AsciiAnimation'), { ssr: false });
const AboutMe = dynamic(() => import('./components/AboutMe'));
const BookDetail = dynamic(() => import('./components/BookDetail'));

import BookGallery from './components/BookGallery';
import type { BookGalleryRef, BookClickData } from './components/BookGallery';

import type { Book } from '@/data/books';

// Define un tipo para las propiedades personalizadas de los bloques
interface BouncingBlock extends Matter.Body {
  originX?: number;
  originY?: number;
  isBouncing?: boolean;
  noteIndex?: number;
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

const CONTROL_BUTTON_PRESS_MS = 110;
type WebHapticsInstance = InstanceType<(typeof import("web-haptics"))["WebHaptics"]>;

const HAPTIC_FALLBACK_DURATION: Record<GameHaptic, number> = {
  selection: 8,
  medium: 25,
  rigid: 10,
};

interface ControlButtonProps {
  onPress: () => void;
  onFeedback?: () => void;
  className: string;
  style: CSSProperties;
  ariaLabel: string;
  children: ReactNode;
}

function ControlButton({ onPress, onFeedback, className, style, ariaLabel, children }: ControlButtonProps) {
  const [isPressed, setIsPressed] = useState(false);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const queuePress = useCallback(() => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
    }

    timeoutRef.current = window.setTimeout(() => {
      onPress();
      timeoutRef.current = null;
    }, CONTROL_BUTTON_PRESS_MS);
  }, [onPress]);

  const release = useCallback(() => {
    setIsPressed(false);
  }, []);

  return (
    <button
      type="button"
      onPointerDown={() => {
        onFeedback?.();
        setIsPressed(true);
      }}
      onPointerUp={() => {
        release();
        queuePress();
      }}
      onPointerLeave={release}
      onPointerCancel={release}
      onClick={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (!event.repeat) onFeedback?.();
          setIsPressed(true);
        }
      }}
      onKeyUp={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          release();
          queuePress();
        }
      }}
      className={className}
      style={{
        ...style,
        transform: isPressed ? 'scale(0.94)' : 'scale(1)',
      }}
      aria-label={ariaLabel}
    >
      {children}
    </button>
  );
}

export default function Home() {
  const sceneRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Matter.Engine | null>(null);
  const renderRef = useRef<Matter.Render | null>(null);
  const hapticsRef = useRef<WebHapticsInstance | null>(null);
  const [hapticsSupported, setHapticsSupported] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [audioInitialized, setAudioInitialized] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const blocksRef = useRef<Matter.Body[]>([]);
  const playAnimationRef = useRef<(() => void) | null>(null);
  const [viewMode, setViewMode] = useState<'home' | 'blog' | 'post' | 'about' | 'books' | 'book'>('home');
  const [posts, setPosts] = useState<Post[]>([]);
  const [hasLoadedPosts, setHasLoadedPosts] = useState(false);
  const [isLoadingPosts, setIsLoadingPosts] = useState(false);
  const [errorLoadingPosts, setErrorLoadingPosts] = useState<string | null>(null);
  const postsFetchInFlightRef = useRef(false);

  // State for selected post
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [postContent, setPostContent] = useState<string | null>(null);
  const [postMeta, setPostMeta] = useState<PostMeta | null>(null);
  const [isLoadingContent, setIsLoadingContent] = useState(false);
  const [errorLoadingContent, setErrorLoadingContent] = useState<string | null>(null);
  const [postTyped, setPostTyped] = useState(false);
  const [skipTypewriter, setSkipTypewriter] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const [asciiFrames, setAsciiFrames] = useState<string[] | null>(null);
  const [frameDelay, setFrameDelay] = useState<number>(100);
  const [showScreensaver, setShowScreensaver] = useState(false);
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [bookStartRect, setBookStartRect] = useState<DOMRect | null>(null);
  const [isExitingBook, setIsExitingBook] = useState(false);
  const [savedScrollPosition, setSavedScrollPosition] = useState(0);
  const [lastExitedBookId, setLastExitedBookId] = useState<string | null>(null);
  const [bookDetailPosition, setBookDetailPosition] = useState<{ 
    top: number; left: number; width: number; height: number;
    viewportTop: number; viewportLeft: number;
  } | null>(null);
  const contentContainerRef = useRef<HTMLDivElement>(null);
  const bookGalleryRef = useRef<BookGalleryRef>(null);
  const bookDetailCoverRef = useRef<HTMLDivElement | null>(null);
  
   const handleCoverRef = useCallback((el: HTMLDivElement | null) => {
     bookDetailCoverRef.current = el;
   }, []);

   // Get window size from hook
   const windowSize = useWindowSize();

   // Detectar si es móvil después del montaje para evitar error de hidratación
   useEffect(() => {
     // Establecer soundEnabled dependiendo del ancho de la pantalla
     const isMobile = windowSize.width < 600;
     setSoundEnabled(!isMobile); // Apagado en móviles, encendido en desktop
     setIsDesktop(windowSize.width >= 900);
   }, [windowSize.width]);

  // Aplicar cambios al body cuando cambia el modo oscuro
  useEffect(() => {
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
    const timeoutId = window.setTimeout(() => {
      prefetchArenaImages();
    }, 250);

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
        setAudioInitialized(true);
      }

      // En Safari y Chrome, el contexto inicialmente está en estado "suspended"
      if (audioContext.state === 'suspended') {
        audioContext.resume();
        setAudioInitialized(true);
      }

      return audioContext;
    };

    // Función para tocar un sonido que funciona en Safari y móviles
    const playSound = (frequency: number) => {
      if (!soundEnabled) return;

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
    engineRef.current = engine;

    const render = Render.create({
      element: sceneRef.current!,
      engine: engine,
      options: {
        width,
        height,
        wireframes: false,
        background: darkMode ? '#1a1a1a' : '#f8fafc',
      },
    });
    renderRef.current = render;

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

    // Palabra a mostrar
    const displayWord = word;
    const getTitlePosition = (viewportWidth: number) => {
      const mobile = viewportWidth < 600;
      const rightMargin = mobile
        ? Math.max(12, viewportWidth * 0.04)
        : Math.max(24, viewportWidth * 0.08);

      return {
        x: viewportWidth - displayWord.length * (blockSize + spacing) - rightMargin,
        y: mobile ? 100 : 120,
      };
    };

    // Bloques de 'leosan' como estáticos en la parte superior derecha (más abajo)
    let titlePosition = getTitlePosition(width);
    const blocks: Matter.Body[] = [];
    for (let i = 0; i < displayWord.length; i++) {
      const block = Bodies.rectangle(
        titlePosition.x + i * (blockSize + spacing),
        titlePosition.y,
        blockSize,
        blockSize,
        {
          isStatic: true,
          render: {
            fillStyle: darkMode ? '#ddd' : '#222',
            strokeStyle: darkMode ? '#eee' : '#444',
            lineWidth: 2,
          },
          label: displayWord[i],
        }
      );
      (block as BouncingBlock).originY = block.position.y; // dónde debe "volver"
      (block as BouncingBlock).originX = block.position.x; // posición original en X
      (block as BouncingBlock).isBouncing = false; // evita rebotes simultáneos
      (block as BouncingBlock).noteIndex = i;
      (block as BouncingBlock).noteFrequency = 261.63 * Math.pow(Math.pow(2, 1 / 12), i);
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

    const initializeCanvasAudio = () => {
      getAudioContext();
    };
    render.canvas.addEventListener('mousedown', initializeCanvasAudio);
    render.canvas.addEventListener('touchstart', initializeCanvasAudio, { passive: true });

    Matter.Events.on(render, "afterRender", () => {
      const ctx = render.context;
      ctx.save();
      ctx.font = "bold 28px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      // Letras de los bloques
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        ctx.fillStyle = darkMode ? "#333" : "#fff";
        ctx.fillText(b.label || '', b.position.x, b.position.y + 2);
      }
      ctx.restore();
    });

    // Función auxiliar para el efecto de rebote con interpolación
    const bounceBlock = (block: BouncingBlock) => {
      if (block.isBouncing) return;
      block.isBouncing = true;
      // Play bounce sound
      if (audioContext && soundEnabled) {
        const freq = block.noteFrequency ?? 261.63;
        playSound(freq);
      }
      const bounceHeight = 40; // stronger impulse
      const duration = 300;
      const half = duration / 2;
      const easeOutQuad = (t: number) => t * (2 - t);

      if (process.env.NODE_ENV !== 'production') {
        console.log(`-> bounceBlock: "${block.label}" bounceHeight=${bounceHeight}, duration=${duration}`);
      }

      const startTime = performance.now();
      function animateUp(time: number) {
        const elapsed = time - startTime;
        const progress = Math.min(elapsed / half, 1);
        const origX = block.originX ?? block.position.x;
        const origY = block.originY ?? block.position.y;
        const y = origY - bounceHeight * easeOutQuad(progress);
        Matter.Body.setPosition(block, { x: origX, y });
        if (progress < 1) {
          requestAnimationFrame(animateUp);
        } else {
          const downStart = performance.now();
          function animateDown(now: number) {
            const downElapsed = now - downStart;
            const downProgress = Math.min(downElapsed / half, 1);
            const origX = block.originX ?? block.position.x;
            const origY = block.originY ?? block.position.y;
            const y2 = origY - bounceHeight + bounceHeight * easeOutQuad(downProgress);
            Matter.Body.setPosition(block, { x: origX, y: y2 });
            if (downProgress < 1) {
              requestAnimationFrame(animateDown);
            } else {
              Matter.Body.setPosition(block, { x: origX, y: origY });
              block.isBouncing = false;
              if (process.env.NODE_ENV !== 'production') {
                console.log(`-> bounceBlock: "${block.label}" returned to origin`);
              }
            }
          }
          requestAnimationFrame(animateDown);
        }
      }
      requestAnimationFrame(animateUp);
    };

    // Añadir evento a la página completa para activar audio (necesario para Safari)
    document.addEventListener('click', () => {
      getAudioContext();
    }, { once: true });

    document.addEventListener('touchstart', () => {
      getAudioContext();
    }, { once: true });

    // Animación inicial tipo gusano para las letras tras 2s de carga
    const playWormAnimation = () => {
      blocks.forEach((blk, idx) => {
        setTimeout(() => {
          bounceBlock(blk as BouncingBlock);
        }, idx * 100);
      });
    };

    // Guardar referencia a la función de animación
    playAnimationRef.current = playWormAnimation;

    setTimeout(() => {
      // Intentamos iniciar el audio al lanzar la animación,
      // pero primero tenemos que esperar una interacción del usuario
      if (document.body.clientWidth) {
        getAudioContext();
      }
      playWormAnimation();
    }, 2000);

    Render.run(render);
    const runner = Runner.create();
    Runner.run(runner, engine);

    // Pause/resume animation when tab visibility changes
    const handleVisibility = () => {
      if (document.hidden) {
        Render.stop(render);
        Runner.stop(runner);
      } else {
        Render.run(render);
        Runner.run(runner, engine);
      }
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

      blocks.forEach((block, index) => {
        const bouncingBlock = block as BouncingBlock;
        const previousOriginY = bouncingBlock.originY ?? titlePosition.y;
        const bounceOffsetY = block.position.y - previousOriginY;
        const originX = nextTitlePosition.x + index * (blockSize + spacing);

        bouncingBlock.originX = originX;
        bouncingBlock.originY = nextTitlePosition.y;
        Matter.Body.setPosition(block, {
          x: originX,
          y: nextTitlePosition.y + bounceOffsetY,
        });
      });

      figures.forEach((figure) => {
        Matter.Body.translate(figure, titleShift);
      });
      titlePosition = nextTitlePosition;

    };
    window.addEventListener('resize', handleResize);

    // Limpieza
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('resize', handleResize);
      render.canvas.removeEventListener('mousedown', initializeCanvasAudio);
      render.canvas.removeEventListener('touchstart', initializeCanvasAudio);
      Render.stop(render);
      Runner.stop(runner);
      Composite.clear(engine.world, false);
      Engine.clear(engine);
      if (render.canvas) render.canvas.remove();
    };
  }, [darkMode, soundEnabled]); // Agregar soundEnabled como dependencia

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

  // Retry loading posts if entering blog after a failed or unfinished load
  useEffect(() => {
    if (viewMode === 'blog' && !hasLoadedPosts && !postsFetchInFlightRef.current) {
      void fetchPosts();
    }
  }, [viewMode, hasLoadedPosts, fetchPosts]);

  useEffect(() => {
    if (viewMode !== 'books' && viewMode !== 'book' && contentContainerRef.current) {
      contentContainerRef.current.scrollTop = 0;
    }
  }, [viewMode]);

  // Handler para la navegación
  const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement>, target: string) => {
    e.preventDefault();
    if (target === '/blog') {
      startTransition(() => setViewMode('blog'));
      // Clear selected post when going to blog list
      setSelectedSlug(null);
      setPostContent(null);
      setPostMeta(null);
    } else if (target === '/about') {
      startTransition(() => setViewMode('about')); setLastExitedBookId(null);
      setSelectedSlug(null);
      setPostContent(null);
      setPostMeta(null);
    } else {
      prefetchArenaImages();
      setShowScreensaver(true);
    }
  };

  // Handler for clicking a post title
  const handlePostClick = (e: React.MouseEvent<HTMLAnchorElement>, slug: string) => {
    e.preventDefault();
    setSelectedSlug(slug);
    startTransition(() => setViewMode('post')); // Switch to post view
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
      startTransition(() => setViewMode('blog'));
      setSelectedSlug(null);
      setPostContent(null);
      setPostMeta(null);
      setErrorLoadingContent(null);
      setAsciiFrames(null);
    } else if (viewMode === 'book') {
      if (bookDetailCoverRef.current) {
        const rect = bookDetailCoverRef.current.getBoundingClientRect();
        const containerRect = contentContainerRef.current?.getBoundingClientRect();
        
        // Get container padding to correctly offset position:fixed (which acts as absolute)
        let paddingTop = 0;
        let paddingLeft = 0;
        if (contentContainerRef.current) {
          const style = window.getComputedStyle(contentContainerRef.current);
          paddingTop = parseFloat(style.paddingTop);
          paddingLeft = parseFloat(style.paddingLeft);
        }

        setBookDetailPosition({ 
          top: containerRect ? rect.top - containerRect.top - paddingTop : 0, 
          left: containerRect ? rect.left - containerRect.left - paddingLeft : 0, 
          width: rect.width, 
          height: rect.height,
          viewportTop: rect.top,
          viewportLeft: rect.left,
        });
      }
      setIsExitingBook(true);
      
      const restoreScroll = () => {
        if (contentContainerRef.current) {
          contentContainerRef.current.scrollTop = savedScrollPosition;
        }
      };
      restoreScroll();
      requestAnimationFrame(restoreScroll);
      requestAnimationFrame(() => requestAnimationFrame(restoreScroll));
    } else if (viewMode === 'books') {
      startTransition(() => setViewMode('about')); setLastExitedBookId(null);
    } else if (viewMode === 'about') {
      startTransition(() => setViewMode('home'));
    } else if (viewMode === 'blog') {
      startTransition(() => setViewMode('home'));
      setErrorLoadingPosts(null);
    }
  };

  const handleBookClick = (data: BookClickData) => {
    const container = contentContainerRef.current;

    if (container) {
      setSavedScrollPosition(container.scrollTop);
    }
    setSelectedBook(data.book);
    setBookStartRect(data.rect);
    setViewMode('book');

    if (container && windowSize.width <= 900) {
      container.scrollTop = 0;
      requestAnimationFrame(() => {
        container.scrollTop = 0;
      });
    }
  };

  const handleGoToBooks = () => {
    setLastExitedBookId(null);
    setViewMode('books');
    requestAnimationFrame(() => {
      if (contentContainerRef.current) contentContainerRef.current.scrollTop = 0;
    });
  };

  const handleBookExitComplete = () => {
    const exitedBookId = selectedBook?.id || null;
    setLastExitedBookId(exitedBookId);
    startTransition(() => setViewMode('books'));
    setSelectedBook(null);
    setIsExitingBook(false);
    
    // Ensure scroll is preserved after switching back to main gallery
    requestAnimationFrame(() => {
      if (contentContainerRef.current) {
        contentContainerRef.current.scrollTop = savedScrollPosition;
      }
    });
  };

  const getExitTargetRect = useCallback(() => {
    if (!selectedBook || !bookGalleryRef.current) return null;
    return bookGalleryRef.current.getBookRect(selectedBook.id);
  }, [selectedBook]);

  // Efecto para cargar el contenido del post seleccionado
  useEffect(() => {
    if (selectedSlug) {
      const fetchPostContent = async () => {
        setIsLoadingContent(true);
        setErrorLoadingContent(null);
        setPostContent(null); // Clear previous content
        setPostMeta(null);
        setPostTyped(false); // Reset typing state when new content loads
        setSkipTypewriter(false); // Reset skip state for new posts
        try {
          const response = await fetch(`/api/posts/${encodeURIComponent(selectedSlug)}`);
          if (!response.ok) {
            const errorData = await response.json().catch(() => ({})); // Try to get error msg
            throw new Error(errorData.error || `Error ${response.status}: ${response.statusText}`);
          }
          const data = await response.json();
          if (data.error) {
            throw new Error(data.error);
          }
          setPostContent(data.content);
          setPostMeta(data.meta || null);
          setAsciiFrames(data.asciiFrames || null);
          setFrameDelay(data.frameDelay || 100);
        } catch (error) {
          console.error("Failed to fetch post content:", error);
          setErrorLoadingContent(error instanceof Error ? error.message : 'Unknown error loading content');
        } finally {
          setIsLoadingContent(false);
        }
      };
      fetchPostContent();
    }
  }, [selectedSlug]);

  // Toggle para cambiar entre modo claro y oscuro
  const toggleDarkMode = () => {
    setDarkMode(prev => !prev);
  };

  // Toggle para activar/desactivar sonido
  const toggleSound = () => {
    setSoundEnabled(prev => {
      const newState = !prev;
      if (newState && playAnimationRef.current) {
        // Si activamos el sonido, reproducir animación de gusano
        playAnimationRef.current();
      }
      return newState;
    });

    // Crear evento de interacción fingido para iniciar el audio si es necesario
    if (!audioInitialized) {
      const event = new Event('click');
      document.dispatchEvent(event);
      setAudioInitialized(true);
    }
  };

  // Estilo condicional para el contenedor principal
  const styleMainContainer: React.CSSProperties = {
    position: 'fixed',
    top: '200px',
    textAlign: viewMode === 'home' ? 'center' : 'left',
    color: darkMode ? '#eee' : '#111',
    zIndex: 10,
    opacity: 1,
    maxWidth: '800px',
    maxHeight: 'calc(100vh - 240px)',
    overflowY: 'auto',
    padding: '20px',
    ...(viewMode === 'post' && isDesktop
      ? {
        left: 'auto',
        right: '5vw',
        transform: 'none',
        width: '600px',
      }
      : {
        left: viewMode === 'home' ? '50%' : '80px',
        transform: viewMode === 'home' ? 'translateX(-50%)' : 'none',
        width: viewMode === 'home' ? '90%' : 'calc(100% - 120px)',
      }),
    ...(viewMode === 'about'
      ? {
        left: '50%',
        transform: 'translateX(-50%)',
        width: '90%',
        maxWidth: '700px',
      } : {}),
    ...(viewMode === 'books'
      ? {
        left: '50%',
        transform: 'translateX(-50%)',
        width: '95%',
        maxWidth: '1100px',
      } : {}),
    ...(viewMode === 'book'
      ? {
        left: '50%',
        transform: 'translateX(-50%)',
        width: '95%',
        maxWidth: '1100px',
        boxSizing: 'border-box',
        overflowX: 'hidden',
        overscrollBehaviorX: 'none',
      } : {}),
    ...(viewMode === 'post'
      ? {
        backgroundColor: 'transparent',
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
        <Screensaver darkMode={darkMode} onClose={() => setShowScreensaver(false)} />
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
        navigationKey={`${viewMode}:${selectedSlug ?? ''}:${selectedBook?.id ?? ''}:${showScreensaver}`}
        navigationRootRef={contentContainerRef}
        smoothScroll={
          viewMode === 'about' ||
          viewMode === 'post' ||
          viewMode === 'books' ||
          viewMode === 'book'
        }
        onBack={() => {
          if (showScreensaver) {
            setShowScreensaver(false);
          } else {
            handleGoBack();
          }
        }}
        onHaptic={triggerHapticFeedback}
      />

      {/* Dark Mode Switch */}
      <ControlButton
        onPress={toggleDarkMode}
        onFeedback={() => triggerHapticFeedback('selection')}
        ariaLabel={darkMode ? "Activar modo claro" : "Activar modo oscuro"}
        className="control-button fixed z-20 flex items-center justify-center rounded-full shadow-md hover:shadow-lg transition-all duration-300"
        style={{
          backgroundColor: darkMode ? '#333' : '#fff',
          color: darkMode ? '#fff' : '#333',
          top: '40px',         // Más arriba
          left: '24px',        // Cerca del margen izquierdo
          width: '48px',       // Tamaño grande
          height: '48px'       // Tamaño grande
        }}
      >
        {darkMode ? (
          // Luna
          <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
          </svg>
        ) : (
          // Sol
          <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="5"></circle>
            <line x1="12" y1="1" x2="12" y2="3"></line>
            <line x1="12" y1="21" x2="12" y2="23"></line>
            <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line>
            <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line>
            <line x1="1" y1="12" x2="3" y2="12"></line>
            <line x1="21" y1="12" x2="23" y2="12"></line>
            <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line>
            <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>
          </svg>
        )}
      </ControlButton>

      {/* Sound Toggle Button */}
      <ControlButton
        onPress={toggleSound}
        onFeedback={() => triggerHapticFeedback('selection')}
        ariaLabel={soundEnabled ? "Desactivar sonido" : "Activar sonido"}
        className="control-button fixed z-20 flex items-center justify-center rounded-full shadow-md hover:shadow-lg transition-all duration-300"
        style={{
          backgroundColor: darkMode ? '#333' : '#fff',
          color: darkMode ? '#fff' : '#333',
          top: '100px',        // Debajo del botón de modo oscuro
          left: '24px',        // Misma alineación horizontal
          width: '48px',       // Mismo tamaño
          height: '48px'       // Mismo tamaño
        }}
      >
        {soundEnabled ? (
          // Icono de volumen alto
          <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
          </svg>
        ) : (
          // Icono de volumen apagado
          <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
            <line x1="23" y1="9" x2="17" y2="15"></line>
            <line x1="17" y1="9" x2="23" y2="15"></line>
          </svg>
        )}
      </ControlButton>

      {/* Back Arrow Button - Visible in blog/post/about/books/book view */}
      {(viewMode === 'blog' || viewMode === 'post' || viewMode === 'about' || viewMode === 'books' || viewMode === 'book') ? (
        <ControlButton
          onPress={handleGoBack}
          onFeedback={() => triggerHapticFeedback('selection')}
          ariaLabel="Volver"
          className="control-button desktop-side-back fixed z-20 flex items-center justify-center rounded-full shadow-md hover:shadow-lg transition-all duration-300"
          style={{
            backgroundColor: darkMode ? '#333' : '#fff',
            color: darkMode ? '#fff' : '#333',
            top: '160px', // Position below sound button
            left: '24px', // Align with other buttons
            width: '48px',
            height: '48px',
            fontSize: '28px' // Adjust size of arrow
          }}
        >
          ←
        </ControlButton>
      ) : null}

      {/* ASCII Animation - only on desktop in post view */}
      {viewMode === 'post' && isDesktop ? (
        <AsciiAnimation
          darkMode={darkMode}
          customFrames={asciiFrames || undefined}
          postTitle={selectedSlug || undefined}
          frameDelay={frameDelay}
        />
      ) : null}

      {/* Contenido central (Navegación o Posts) */}
      <div
        ref={contentContainerRef}
        className="main-content-shell no-scrollbar transition-opacity duration-500 ease-in-out"
        style={styleMainContainer}
      >
        <div style={{ position: 'relative' }}>
          {viewMode === 'home' ? (
            // Vista Home: Navegación principal
            <HomeNavigation darkMode={darkMode} onNavigate={handleNavClick} />
          ) : viewMode === 'about' ? (
            <AboutMe darkMode={darkMode} onGoToBooks={handleGoToBooks} />
          ) : viewMode === 'blog' ? (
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
                  scrambleSpeed={25}
                  variant="blog"
                />
              ) : hasLoadedPosts && !isLoadingPosts ? (
                <p style={{ color: darkMode ? '#ccc' : '#555' }}>No hay posts todavía.</p>
              ) : null}
            </div>
          ) : viewMode === 'post' ? (
            <>
              {/* Fade effect at the top of scroll area - solo en modo post */}
              <div style={{
                position: 'sticky',
                top: '-30px',
                left: '-20px',
                right: '-20px',
                height: '40px',
                zIndex: 15,
                pointerEvents: 'none',
                background: darkMode
                  ? 'linear-gradient(to bottom, rgba(26, 26, 26, 0.95) 0%, rgba(26, 26, 26, 0.8) 30%, rgba(26, 26, 26, 0.4) 70%, rgba(26, 26, 26, 0) 100%)'
                  : 'linear-gradient(to bottom, rgba(248, 250, 252, 0.95) 0%, rgba(248, 250, 252, 0.8) 30%, rgba(248, 250, 252, 0.4) 70%, rgba(248, 250, 252, 0) 100%)',
                backdropFilter: 'blur(6px)',
                borderTopLeftRadius: '16px',
                borderTopRightRadius: '16px',
              }} />
              <div
                className="markdown-content"
                style={{
                  textAlign: 'left',
                  paddingBottom: '78px',
                  height: '100%',
                  overflowY: 'auto',
                  boxSizing: 'border-box',
                  // Desktop: alinea a la derecha
                  ...(isDesktop
                    ? {
                      marginLeft: 'auto',
                      marginRight: 0,
                      maxWidth: '600px',
                      paddingLeft: '120px', // grande a la izquierda
                      paddingRight: '24px', // pequeño a la derecha
                    }
                    : {
                      width: '100%',
                      paddingLeft: '12px',
                      paddingRight: '12px',
                    }),
                }}
              >
                {errorLoadingContent ? (
                  <p style={{ color: 'red' }}>Error: {errorLoadingContent}</p>
                ) : postContent !== null ? (
                  <>
                    {postMeta && !postContent.trimStart().startsWith('# ') ? (
                      <header className="post-header">
                        <h1 className="post-header__title">{postMeta.title}</h1>
                        {postMeta.date || postMeta.types.length > 0 ? (
                          <div className="post-header__meta">
                            {postMeta.date ? (
                              <time dateTime={postMeta.date}>{formatPostDate(postMeta.date)}</time>
                            ) : null}
                            {postMeta.types.map((type) => (
                              <span key={type} className="post-header__tag">
                                {type}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </header>
                    ) : null}
                    {!postTyped ? (
                      <>
                        {!skipTypewriter ? (
                          <div style={{
                            marginBottom: '20px',
                            display: 'flex',
                            justifyContent: 'flex-end'
                          }}>
                            <button
                              onClick={() => setSkipTypewriter(true)}
                              className="px-4 py-2 rounded-full shadow-md hover:shadow-lg transition-all duration-300"
                              style={{
                                backgroundColor: darkMode ? '#444' : '#fff',
                                color: darkMode ? '#fff' : '#333',
                                border: `2px solid ${darkMode ? '#666' : '#ddd'}`,
                                fontSize: '14px',
                                fontWeight: 'bold',
                              }}
                            >
                              Saltar →
                            </button>
                          </div>
                        ) : null}
                        <Typewriter
                          text={postContent}
                          speed={25}
                          onComplete={() => {
                            setPostTyped(true);
                            setSkipTypewriter(false);
                          }}
                          skip={skipTypewriter}
                          className="w-full break-words"
                        />
                      </>
                    ) : (
                      <ReactMarkdown
                        components={{
                          h1: ({ children, ...props }) => <h1 style={{ color: darkMode ? '#f59e42' : '#d97706', marginBottom: '1.5rem', marginTop: '2rem' }} {...props}>{children}</h1>,
                          h2: ({ children, ...props }) => <h2 style={{ color: darkMode ? '#eee' : '#111', borderBottom: `1px solid ${darkMode ? '#444' : '#ddd'}`, paddingBottom: '0.5rem', marginTop: '2.5rem', marginBottom: '1rem' }} {...props}>{children}</h2>,
                          p: ({ children, ...props }) => <p style={{ textAlign: 'justify', lineHeight: '1.7', marginBottom: '1.2rem' }} {...props}>{children}</p>,
                          a: ({ children, ...props }) => <a style={{ color: darkMode ? '#60a5fa' : '#2563eb' }} {...props}>{children}</a>,
                          li: ({ children, ...props }) => <li style={{ marginBottom: '0.5rem' }} {...props}>{children}</li>,
                          blockquote: ({ children, ...props }) => <blockquote style={{ borderLeft: `4px solid ${darkMode ? '#555' : '#ccc'}`, paddingLeft: '1rem', color: darkMode ? '#bbb' : '#555', fontStyle: 'italic', margin: '1.5rem 0' }} {...props}>{children}</blockquote>,
                          code: ({ inline, className, children, ...props }: { inline?: boolean; className?: string; children?: React.ReactNode }) =>
                            inline ? (
                              <code className={className} style={{ background: darkMode ? '#333' : '#eee', padding: '0.2em 0.4em', borderRadius: '3px' }} {...props}>{children}</code>
                            ) : (
                              <pre className={className} style={{ background: darkMode ? '#222' : '#f5f5f5', padding: '1rem', borderRadius: '5px', overflowX: 'auto' }} {...props}><code>{children}</code></pre>
                            ),
                        }}
                      >
                        {postContent}
                      </ReactMarkdown>
                    )}
                  </>
                ) : null}
              </div>
            </>
          ) : (viewMode === 'books' || viewMode === 'book') ? (
            <>
              <div
                style={{
                  display:
                    viewMode === 'books' ||
                    isExitingBook ||
                    (viewMode === 'book' && !selectedBook)
                      ? 'block'
                      : 'none',
                }}
              >
                <BookGallery 
                  ref={bookGalleryRef} 
                  darkMode={darkMode} 
                  onBookClick={handleBookClick}
                  excludeFromAnimation={
                    (isExitingBook && selectedBook ? selectedBook.id : lastExitedBookId) || undefined
                  }
                  hideBook={(viewMode === 'book' && selectedBook) ? selectedBook.id : undefined}
                  initialBookId={lastExitedBookId ?? undefined}
                />
              </div>
              {viewMode === 'book' && selectedBook ? (
                <BookDetail
                  key={selectedBook.id}
                  book={selectedBook}
                  darkMode={darkMode}
                  quotes={selectedBook.quotes || []}
                  isLoadingQuotes={false}
                  startRect={bookStartRect}
                  isExiting={isExitingBook}
                  onExitComplete={handleBookExitComplete}
                  getExitTargetRect={getExitTargetRect}
                  exitCoverPosition={isExitingBook ? bookDetailPosition : null}
                  onCoverRef={handleCoverRef}
                />
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}
