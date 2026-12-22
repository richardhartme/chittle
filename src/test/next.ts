import { vi } from "vitest";

/**
 * In-memory stand-ins for `next/headers` and `next/navigation`. Use from `vi.mock` factories:
 *
 *   vi.mock("next/headers", async () => (await import("@/test/next")).headersMock);
 *   vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);
 *   vi.mock("next/cache", async () => (await import("@/test/next")).cacheMock);
 */
export const cookieJar = new Map<string, { value: string; options?: Record<string, unknown> }>();
export const requestHeaders = new Map<string, string>();

export const cookieStore = {
  get: (name: string) => {
    const entry = cookieJar.get(name);
    return entry ? { name, value: entry.value } : undefined;
  },
  set: vi.fn((name: string, value: string, options?: Record<string, unknown>) => {
    cookieJar.set(name, { value, options });
  }),
  delete: vi.fn((name: string) => {
    cookieJar.delete(name);
  }),
};

export const headersMock = {
  cookies: async () => cookieStore,
  headers: async () => new Headers(Object.fromEntries(requestHeaders)),
};

/** Like the real `redirect`, throws so that code after it doesn't run. */
export class RedirectError extends Error {
  constructor(public readonly location: string) {
    super(`NEXT_REDIRECT ${location}`);
  }
}

export const redirect = vi.fn((location: string): never => {
  throw new RedirectError(location);
});

/** Like the real `notFound`, throws so that code after it doesn't run. */
export class NotFoundError extends Error {
  constructor() {
    super("NEXT_NOT_FOUND");
  }
}

export const notFound = vi.fn((): never => {
  throw new NotFoundError();
});

/** Stable across renders, like the real App Router instance: effects may depend on it. */
export const router = {
  push: vi.fn(),
  refresh: vi.fn(),
};

export const usePathname = vi.fn(() => "/");

export const navigationMock = {
  redirect,
  notFound,
  useRouter: () => router,
  usePathname,
};

/** `refresh()` only works inside a real Server Action request, so it's a no-op spy here. */
export const refresh = vi.fn();

export const cacheMock = { refresh };

/** Runs `fn` and returns the location it redirected to, or null if it didn't redirect. */
export async function redirectedTo(fn: () => unknown): Promise<string | null> {
  try {
    await fn();
  } catch (err) {
    if (err instanceof RedirectError) return err.location;
    throw err;
  }
  return null;
}

/**
 * Stand-in for `next/server`'s `after()`: callbacks run straight away, and `afterSettled()` waits for them.
 *
 *   vi.mock("next/server", async () => (await import("@/test/next")).serverMock);
 */
const afterTasks: Promise<unknown>[] = [];

export const after = vi.fn((task: () => unknown) => {
  afterTasks.push(Promise.resolve().then(task));
});

/** Outside a request there's nothing to wait for, so `connection()` resolves straight away. */
export const serverMock = { after, connection: async () => {} };

export async function afterSettled(): Promise<void> {
  while (afterTasks.length > 0) {
    await Promise.all(afterTasks.splice(0));
  }
}

export async function resetNextMocks(): Promise<void> {
  while (afterTasks.length > 0) {
    await Promise.allSettled(afterTasks.splice(0));
  }
  cookieJar.clear();
  requestHeaders.clear();
  cookieStore.set.mockClear();
  cookieStore.delete.mockClear();
  redirect.mockClear();
  notFound.mockClear();
  router.push.mockClear();
  router.refresh.mockClear();
  usePathname.mockReset().mockReturnValue("/");
  refresh.mockClear();
  after.mockClear();
}
