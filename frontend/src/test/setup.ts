import '@testing-library/jest-dom/vitest';

import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();

  return {
    get length(): number {
      return data.size;
    },

    clear(): void {
      data.clear();
    },

    getItem(key: string): string | null {
      return data.get(String(key)) ?? null;
    },

    setItem(key: string, value: string): void {
      data.set(String(key), String(value));
    },

    removeItem(key: string): void {
      data.delete(String(key));
    },

    key(index: number): string | null {
      return Array.from(data.keys())[index] ?? null;
    },
  };
}

const localStorageMock = createMemoryStorage();
const sessionStorageMock = createMemoryStorage();

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  writable: true,
  value: localStorageMock,
});

Object.defineProperty(globalThis, 'sessionStorage', {
  configurable: true,
  writable: true,
  value: sessionStorageMock,
});

Object.defineProperty(window, 'localStorage', {
  configurable: true,
  writable: true,
  value: localStorageMock,
});

Object.defineProperty(window, 'sessionStorage', {
  configurable: true,
  writable: true,
  value: sessionStorageMock,
});

afterEach(() => {
  cleanup();

  localStorageMock.clear();
  sessionStorageMock.clear();
});
