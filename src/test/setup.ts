import "@testing-library/jest-dom";

// Mock matchMedia for components that use media queries
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => {
      store[key] = value.toString();
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();
Object.defineProperty(window, "localStorage", { value: localStorageMock });

// Mock crypto.randomUUID
Object.defineProperty(crypto, "randomUUID", {
  value: () => "12345678-1234-4123-8123-123456789abc",
});

// Mock crypto.subtle for HMAC operations
const mockCryptoSubtle = {
  importKey: async () => ({ type: "secret" }),
  sign: async () => new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
};
Object.defineProperty(crypto, "subtle", { value: mockCryptoSubtle });
