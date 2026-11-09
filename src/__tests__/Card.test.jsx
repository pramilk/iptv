// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Card from '../components/Card.jsx';

const movie = { name: 'Evangelion: 3.0+1.0 Thrice Upon a Time', stream_icon: 'http://img/p.jpg', rating_5based: 4.4 };

describe('Card', () => {
  it('shows title, proxied poster and a /10 rating badge', () => {
    const { container } = render(<Card x={movie} fav={false} onFav={() => {}} onClick={() => {}} />);
    expect(screen.getByText(movie.name)).toBeInTheDocument();
    expect(container.querySelector('img').getAttribute('src')).toBe('/p?i=1&u=' + encodeURIComponent('http://img/p.jpg'));
    expect(screen.getByText('★ 8.8')).toBeInTheDocument();
  });

  it('hides the badge when there is no rating', () => {
    render(<Card x={{ ...movie, rating_5based: 0 }} onFav={() => {}} onClick={() => {}} />);
    expect(screen.queryByText(/^★ \d/)).toBeNull();
  });

  it('clicking the star toggles favorite without opening the card', () => {
    const onFav = vi.fn(); const onClick = vi.fn();
    render(<Card x={movie} fav={false} onFav={onFav} onClick={onClick} />);
    fireEvent.click(screen.getByTitle('Favorite'));
    expect(onFav).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('clicking the card calls onClick', () => {
    const onClick = vi.fn();
    render(<Card x={movie} onFav={() => {}} onClick={onClick} />);
    fireEvent.click(screen.getByText(movie.name));
    expect(onClick).toHaveBeenCalled();
  });

  it('reflects favorite state on the star', () => {
    render(<Card x={movie} fav onFav={() => {}} onClick={() => {}} />);
    expect(screen.getByTitle('Favorite')).toHaveTextContent('★');
    expect(screen.getByTitle('Favorite')).toHaveClass('on');
  });

  it('falls back to a letter placeholder when the poster fails', () => {
    const { container } = render(<Card x={movie} onFav={() => {}} onClick={() => {}} />);
    fireEvent.error(container.querySelector('img'));
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.ph')).toHaveTextContent('E');
  });

  it('renders a watch-progress bar when progress is given', () => {
    render(<Card x={movie} progress={0.4} onFav={() => {}} onClick={() => {}} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
  });

  it('has no progress bar by default', () => {
    render(<Card x={movie} onFav={() => {}} onClick={() => {}} />);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});
