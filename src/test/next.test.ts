import { describe, expect, it } from "vitest";

import {
  after,
  afterSettled,
  navigationMock,
  notFound,
  NotFoundError,
  resetNextMocks,
  router,
  usePathname,
} from "./next";

describe("Next test mocks", () => {
  it("drains nested after() callbacks in afterSettled()", async () => {
    const order: string[] = [];
    after(() => {
      order.push("outer");
      after(() => {
        order.push("inner");
      });
    });

    await afterSettled();

    expect(order).toEqual(["outer", "inner"]);
  });

  it("drains queued after() tasks and resets navigation spies in resetNextMocks()", async () => {
    let settled = false;
    after(async () => {
      await Promise.resolve();
      settled = true;
    });

    router.push("/library");
    router.refresh();
    usePathname.mockReturnValue("/stories");
    expect(() => notFound()).toThrow(NotFoundError);

    await resetNextMocks();

    expect(settled).toBe(true);
    expect(router.push).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
    expect(notFound).not.toHaveBeenCalled();
    expect(usePathname()).toBe("/");
  });

  it("returns a stable router object across useRouter() calls", () => {
    expect(navigationMock.useRouter()).toBe(router);
    expect(navigationMock.useRouter()).toBe(navigationMock.useRouter());
  });
});
