import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

if (typeof window !== 'undefined') {
  // jsdom lacks these browser APIs
  globalThis.IntersectionObserver = class {
    observe() {} unobserve() {} disconnect() {}
  };
  window.HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve());
  window.HTMLMediaElement.prototype.pause = vi.fn();
  window.HTMLMediaElement.prototype.load = vi.fn();
  window.HTMLElement.prototype.scrollBy = vi.fn();
}
