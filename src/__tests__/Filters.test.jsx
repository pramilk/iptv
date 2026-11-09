// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Filters from '../components/Filters.jsx';
import { DEFAULT_FILTERS } from '../filters.js';

const setup = (over = {}, props = {}) => {
  const setF = vi.fn(); const onContent = vi.fn(); const onPin = vi.fn();
  render(<Filters f={{ ...DEFAULT_FILTERS, ...over }} setF={setF} onContent={onContent} onPin={onPin} locked={false} {...props} />);
  return { setF, onContent, onPin };
};

describe('Filters', () => {
  it('offers 9+ and 10 in the rating list', () => {
    setup();
    const opts = [...screen.getByLabelText('Minimum rating').querySelectorAll('option')].map((o) => o.textContent);
    expect(opts).toEqual(['Any rating', '★ 5+', '★ 6+', '★ 7+', '★ 8+', '★ 9+', '★ 10']);
  });

  it('changing language / year / rating / sort calls setF with that field', async () => {
    const { setF } = setup();
    await userEvent.selectOptions(screen.getByLabelText('Language'), 'tamil');
    expect(setF).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, lang: 'tamil' });
    await userEvent.selectOptions(screen.getByLabelText('Year'), '2025');
    expect(setF).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, year: '2025' });
    await userEvent.selectOptions(screen.getByLabelText('Minimum rating'), '9');
    expect(setF).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, rating: 9 });
    await userEvent.selectOptions(screen.getByLabelText('Sort'), 'rating');
    expect(setF).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, sort: 'rating' });
  });

  it('toggles Hide CAM', async () => {
    const { setF } = setup();
    await userEvent.click(screen.getByLabelText('Hide CAM'));
    expect(setF).toHaveBeenCalledWith({ ...DEFAULT_FILTERS, hideCam: false });
  });

  it('shows Reset only when something changed, and Reset keeps the content restriction', async () => {
    const { setF } = setup({ content: 'kids' });
    expect(screen.queryByText('Reset')).toBeNull();
    // re-render dirty
    const s2 = setup({ content: 'kids', year: '2024' });
    await userEvent.click(screen.getByText('Reset'));
    expect(s2.setF).toHaveBeenCalledWith({ ...DEFAULT_FILTERS, content: 'kids' });
    expect(setF).not.toHaveBeenCalled();
  });

  it('content select goes through onContent (so the PIN can gate it)', async () => {
    const { onContent, setF } = setup();
    await userEvent.selectOptions(screen.getByLabelText('Content restriction'), 'no18');
    expect(onContent).toHaveBeenCalledWith('no18');
    expect(setF).not.toHaveBeenCalled();
  });

  it('PIN button reflects locked state and calls onPin', async () => {
    const { onPin } = setup({}, { locked: true });
    await userEvent.click(screen.getByText('🔒 PIN'));
    expect(onPin).toHaveBeenCalled();
  });
});
