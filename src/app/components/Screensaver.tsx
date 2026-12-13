"use client";
import { useEffect, useLayoutEffect, useState, useRef, type CSSProperties } from "react";
import { useWindowSize } from '@/hooks';
import {
  getReadyArenaImages,
  loadReadyArenaImages,
  pickNextReadyArenaImage,
} from '@/utils/arenaImages';

interface ScreensaverProps {
  darkMode: boolean;
  onClose?: () => void;
}

interface BouncingImage {
  id: number;
  initialIndex: number;
  imageUrl: string;
  position: { x: number; y: number };
}

const TRAIL_STEP = 20;

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

export default function Screensaver({ darkMode, onClose }: ScreensaverProps) {
  const [bouncingImages, setBouncingImages] = useState<BouncingImage[]>([]);
  const animationRef = useRef<number>(0);
  const velocityRef = useRef({ x: 3, y: 2 });
  const positionHistory = useRef<{ x: number; y: number }[]>([]);
  const currentPosition = useRef({ x: 100, y: 100 });

  const windowSize = useWindowSize();
  const isMobile = windowSize.width < 768;

  const initializeBouncingImages = (images: string[], viewportWidth: number, viewportHeight: number) => {
    const mobileLayout = viewportWidth < 768;
    const bouncing: BouncingImage[] = [];
    const numImages = mobileLayout ? Math.min(5, images.length) : Math.min(15, images.length);
    const imageSize = mobileLayout ? 150 : 250;
    const maxX = Math.max(0, viewportWidth - imageSize);
    const maxY = Math.max(0, viewportHeight - imageSize);
    const initialX = Math.random() * maxX;
    const initialY = Math.random() * maxY;
    const speedMultiplier = mobileLayout ? 3 : 6;
    const nextVelocity = {
      x: (Math.random() - 0.5) * speedMultiplier || 1.5,
      y: (Math.random() - 0.5) * speedMultiplier || 1,
    };

    currentPosition.current = { x: initialX, y: initialY };
    velocityRef.current = nextVelocity;
    positionHistory.current = Array.from({ length: numImages * TRAIL_STEP }, (_, index) => ({
      x: clamp(initialX - nextVelocity.x * index, 0, maxX),
      y: clamp(initialY - nextVelocity.y * index, 0, maxY),
    }));

    for (let i = 0; i < numImages; i++) {
      bouncing.push({
        id: i,
        initialIndex: i,
        imageUrl: images[i % images.length],
        position: positionHistory.current[i * TRAIL_STEP] || { x: initialX, y: initialY },
      });
    }

    setBouncingImages(bouncing);
  };

  useLayoutEffect(() => {
    let isActive = true;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const targetCount = viewportWidth < 768 ? 5 : 15;
    const readyNow = getReadyArenaImages(targetCount);

    if (readyNow && readyNow.length > 0) {
      initializeBouncingImages(readyNow, viewportWidth, viewportHeight);
      return () => {
        isActive = false;
      };
    }

    const initializeScreensaver = async () => {
      try {
        const images = await loadReadyArenaImages(targetCount);
        if (!isActive || images.length === 0) return;
        initializeBouncingImages(images, viewportWidth, viewportHeight);
      } catch (error) {
        console.error('Error:', error);
      }
    };

    void initializeScreensaver();

    return () => {
      isActive = false;
    };
  }, []);

  useEffect(() => {
    if (bouncingImages.length === 0) return;

    const animate = () => {
      const prev = currentPosition.current;
      const currentVelocity = velocityRef.current;
      let newX = prev.x + currentVelocity.x;
      let newY = prev.y + currentVelocity.y;
      let newVelX = currentVelocity.x;
      let newVelY = currentVelocity.y;

      const imageSize = isMobile ? 150 : 250;
      let bounced = false;
      if (newX <= 0 || newX >= windowSize.width - imageSize) {
        newVelX = -newVelX;
        newX = Math.max(0, Math.min(newX, windowSize.width - imageSize));
        bounced = true;
      }
      if (newY <= 0 || newY >= windowSize.height - imageSize) {
        newVelY = -newVelY;
        newY = Math.max(0, Math.min(newY, windowSize.height - imageSize));
        bounced = true;
      }

      if (bounced) {
        setBouncingImages((prevImages) => {
          if (prevImages.length < 2) return prevImages;

          const rotatedImages = [...prevImages];
          const firstImage = rotatedImages.shift();
          if (firstImage) {
            const currentUrls = new Set(rotatedImages.map((img) => img.imageUrl));
            const nextUrl = pickNextReadyArenaImage(currentUrls) ?? firstImage.imageUrl;

            rotatedImages.push({
              ...firstImage,
              imageUrl: nextUrl,
            });
          }

          return rotatedImages;
        });
      }

      velocityRef.current = { x: newVelX, y: newVelY };
      currentPosition.current = { x: newX, y: newY };

      positionHistory.current.unshift({ x: newX, y: newY });
      if (positionHistory.current.length > bouncingImages.length * TRAIL_STEP) {
        positionHistory.current.pop();
      }

      setBouncingImages((prevImages) =>
        prevImages.map((img, index) => ({
          ...img,
          position: positionHistory.current[index * TRAIL_STEP] || { x: newX, y: newY },
        }))
      );

      animationRef.current = requestAnimationFrame(animate);
    };

    animationRef.current = requestAnimationFrame(animate);

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [bouncingImages.length, isMobile, windowSize.width, windowSize.height]);

  useEffect(() => {
    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, []);

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: darkMode ? '#000' : '#fff',
        zIndex: 9999,
        overflow: 'hidden',
        cursor: onClose ? 'pointer' : 'default',
      }}
      onClick={onClose}
    >
      {/* Fixed text in center */}
      <div
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          textAlign: 'center',
          zIndex: 10000,
          pointerEvents: 'none',
        }}
      >
        <h1
          style={{
            fontSize: '3rem',
            marginBottom: '1rem',
            color: darkMode ? '#fff' : '#000',
            fontFamily: 'monospace',
            textShadow: darkMode
              ? '0 0 30px rgba(255, 255, 255, 0.8), 0 0 60px rgba(255, 255, 255, 0.4)'
              : '0 0 30px rgba(0, 0, 0, 0.4)',
            letterSpacing: '0.05em',
          }}
        >
          sitio aún en construcción :)
        </h1>

        <p
          style={{
            color: darkMode ? '#888' : '#666',
            fontSize: '1rem',
            fontStyle: 'italic',
            opacity: 0.8,
          }}
        >
          Haz clic para cerrar
        </p>
      </div>

      {/* Train of images */}
      {bouncingImages.map((img, index) => (
        <div
          key={img.id}
          style={{
            position: 'absolute',
            transform: `translate3d(${img.position.x}px, ${img.position.y}px, 0)`,
            width: isMobile ? '150px' : '250px',
            height: isMobile ? '150px' : '250px',
            transition: 'none',
            zIndex: 9998 - index,
            willChange: 'transform',
          }}
        >
          <div
            className="screensaver-card"
            style={{
              '--card-index': img.initialIndex,
              boxShadow: darkMode
                ? '0 15px 40px rgba(255, 255, 255, 0.3)'
                : '0 15px 40px rgba(0, 0, 0, 0.3)',
            } as CSSProperties}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={img.imageUrl}
              alt={`Arena image ${img.id}`}
              draggable={false}
              decoding="async"
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                display: 'block',
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
