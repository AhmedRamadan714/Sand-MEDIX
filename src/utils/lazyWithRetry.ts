import React, { lazy } from 'react';

export function isChunkLoadError(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : String(error ?? '');
  return /ChunkLoadError|Loading chunk|Loading CSS chunk|Failed to fetch dynamically imported module|Failed to load module script|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(
    msg
  );
}

export interface RetryLoaderOptions {
  retries?: number;
  retryDelayMs?: number;
}

export async function loadWithRetry<T>(
  loader: () => Promise<T>,
  options: RetryLoaderOptions = {}
): Promise<T> {
  const retries = Math.max(0, options.retries ?? 2);
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? 350);

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await loader();
    } catch (err: unknown) {
      lastError = err;
      if (attempt < retries && (isChunkLoadError(err) || attempt === 0)) {
        if (retryDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, retryDelayMs * (attempt + 1)));
        }
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

export function lazyWithRetry<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T }>,
  options: RetryLoaderOptions = {}
): React.LazyExoticComponent<T> {
  return lazy(() => loadWithRetry(loader, options));
}
