import { navIntroScript } from '@/utils/navIntro';
import 'allo-font/friendly';
import './globals.css';
import { Nothing_You_Could_Do } from 'next/font/google';
import type { ReactNode } from 'react';

// Solo se usa en «sobre mí»: sin preload, la portada no la descarga.
const manuscrita = Nothing_You_Could_Do({
  weight: '400',
  subsets: ['latin'],
  variable: '--font-manuscrita',
  preload: false,
  adjustFontFallback: false,
});

export const metadata = {
  title: 'Sitio Personal | Leo Sanxyz',
  description: 'Portafolio de escritura, arte y software de Leo Sanxyz',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es">
      <body className={`${manuscrita.variable} bg-gray-50 text-gray-900 min-h-screen`}>
        <main className="container mx-auto px-4 py-8">{children}</main>
        <script dangerouslySetInnerHTML={{ __html: navIntroScript }} />
      </body>
    </html>
  );
} 