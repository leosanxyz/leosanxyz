import React from 'react';
import Image from 'next/image';
import { books } from '@/data/books';

interface BookStackProps {
  onGoToBooks?: () => void;
  darkMode: boolean;
}

const BookStack: React.FC<BookStackProps> = ({ onGoToBooks, darkMode }) => {
  const stackBooks = books.filter(b =>
    ['the-creative-act', 'make-something-wonderful', 'the-art-of-loving', 'walden'].includes(b.id)
  ).slice(0, 4);

  const displayBooks = stackBooks.length >= 3 ? stackBooks : books.slice(0, 4);

  return (
    <button
      type="button"
      className="book-stack-container"
      onClick={onGoToBooks}
      aria-label="Abrir mis recomendaciones de lectura"
      data-gamepad-center="true"
      data-gamepad-axis="vertical"
    >
      <span
        className="book-stack-label"
        style={{ color: darkMode ? '#bbb' : '#555' }}
      >
        mis recomendaciones de lectura
      </span>

      <span className="book-stack-wrapper">
        {displayBooks.map((book, index) => (
          <span
            key={book.id}
            className={`book-stack-item book-stack-item--${index}`}
            style={{ zIndex: 4 - index }}
          >
            <span className={`book-stack-cover ${darkMode ? 'book-stack-cover--dark' : ''}`}>
              <Image
                src={book.cover}
                alt={book.title}
                fill
                sizes="(max-width: 425px) 32vw, 136px"
                loading="eager"
                className="book-stack-img"
              />
              <span className="book-stack-spine" />
            </span>
          </span>
        ))}
      </span>
    </button>
  );
};

export default BookStack;
