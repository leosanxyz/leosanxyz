import Image from 'next/image';
import type { Book } from '@/data/books';

export default function BookDetail({ book, darkMode }: { book: Book; darkMode: boolean }) {
  const subTextColor = darkMode ? '#bbb' : '#555';

  return (
    <div className="book-detail">
      <div
        className="book-detail-cover"
        data-book-id={book.id}
        data-gamepad-target="true"
        data-gamepad-default="true"
        data-gamepad-scroll-top="true"
        data-gamepad-axis="vertical"
        tabIndex={-1}
      >
        <div className="book-detail-cover-wrapper">
          <div className={`book-cover ${darkMode ? 'book-cover--dark' : ''}`}>
            <Image src={book.cover} alt={book.title} fill sizes="(max-width: 500px) 190px, 280px" style={{ objectFit: 'cover' }} priority />
            <div className="book-spine" />
          </div>
        </div>
        <div className="book-detail-info">
          <h2 className="book-detail-title">{book.title}</h2>
          <p className="book-detail-author" style={{ color: subTextColor }}>{book.author}</p>
        </div>
      </div>
      <div className="book-detail-quotes">
        <h3 className="book-detail-quotes-title" style={{ color: subTextColor }}>Quotes</h3>
        <div className="book-detail-quotes-list">
          {book.quotes.length ? book.quotes.map((quote) => (
            <blockquote
              key={quote}
              className="book-detail-quote"
              data-gamepad-target="true"
              data-gamepad-center="true"
              data-gamepad-axis="vertical"
              tabIndex={-1}
              style={{ borderLeftColor: darkMode ? '#444' : '#ddd' }}
            >
              {quote}
            </blockquote>
          )) : (
            <p className="book-detail-quotes-empty" style={{ color: subTextColor }}>No hay quotes todavía</p>
          )}
        </div>
      </div>
    </div>
  );
}
