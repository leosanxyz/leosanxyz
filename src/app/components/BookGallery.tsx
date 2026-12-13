import Image from 'next/image';
import { books, type Book } from '@/data/books';

interface BookGalleryProps {
  darkMode: boolean;
  hidden: boolean;
  onBookClick: (book: Book, cover: DOMRect) => void;
  initialBookId?: string;
}

export default function BookGallery({ darkMode, hidden, onBookClick, initialBookId }: BookGalleryProps) {
  const subTextColor = darkMode ? '#bbb' : '#555';

  return (
    <div className="book-gallery" hidden={hidden}>
      <div className="book-gallery-heading">
        <p style={{ color: subTextColor, marginBottom: '0.5rem' }}>
          Mis recomendaciones personales de lectura
        </p>
        <h1 style={{ fontSize: 'clamp(3rem, 8vw, 5rem)', fontWeight: 700, margin: 0, letterSpacing: '-0.03em' }}>
          Libros
        </h1>
      </div>
      <div className="book-grid" data-gamepad-grid="true">
        {books.map((book, index) => (
          <button
            key={book.id}
            type="button"
            className="book-item"
            onClick={(event) => {
              const cover = event.currentTarget.querySelector('.book-cover');
              if (cover) onBookClick(book, cover.getBoundingClientRect());
            }}
            data-book-id={book.id}
            data-gamepad-grid-index={index}
            data-gamepad-default={book.id === (initialBookId ?? books[0]?.id) ? 'true' : undefined}
            data-gamepad-scroll-top={index < 2 ? 'true' : undefined}
            data-gamepad-center="true"
            aria-label={`Abrir ${book.title}, de ${book.author}`}
            style={initialBookId ? { animation: 'none' } : { animationDelay: `${Math.min(index, 4) * 38}ms` }}
          >
            <span className="book-cover-wrapper">
              <span className={`book-cover ${darkMode ? 'book-cover--dark' : ''}`}>
                <Image src={book.cover} alt={book.title} fill sizes="(max-width: 500px) 190px, 280px" style={{ objectFit: 'cover' }} />
                <span className="book-spine" />
              </span>
            </span>
            <span className="book-info">
              <span className="book-title">{book.title}</span>
              <span className="book-author" style={{ color: subTextColor }}>{book.author}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
