import { test, expect } from "@playwright/test";
test.setTimeout(90_000);
for (const width of [1440, 375]) {
  test(`terminal truth boundaries and layout at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const hydrationErrors: Array<string> = [];
    page.on("pageerror", (error) => hydrationErrors.push(error.message));
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: /Protection console/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Connect wallet/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Close Position Now" }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: /Record Long Guard/ }),
    ).toBeDisabled();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    // Readability is a separate gate from touch target size. Never accept
    // miniature text just because the surrounding button is large enough.
    const miniatureText = await page.locator('.terminal-shell *').evaluateAll(elements => elements.filter(element => {
      const rect = element.getBoundingClientRect();
      return rect.width > 2 && rect.height > 2 && !element.closest('.sr-only') &&
        getComputedStyle(element).visibility !== 'hidden' &&
        [...element.childNodes].some(node => node.nodeType === 3 && node.textContent?.trim()) &&
        parseFloat(getComputedStyle(element).fontSize) < 14;
    }).map(element => element.textContent));
    expect(miniatureText).toEqual([]);
    expect(await page.locator('.refined-chart svg text').count()).toBe(0);
    await expect(page.getByRole('spinbutton', {name:'Model leverage'})).toHaveValue('5');
    await expect(page.locator('.ticket-input-grid input').first()).toHaveValue('1000');
    await expect(page.getByText('Waiting for a real anchor')).toHaveCount(0);
    if (width >= 1151) {
      const action = await page.locator('.ticket > .submit').boundingBox();
      expect(action).not.toBeNull();
      expect(action!.y + action!.height).toBeLessThanOrEqual(1000);
    }
    const undersized = await page.locator("button").evaluateAll((buttons) =>
      buttons
        .filter((button) => {
          const rect = button.getBoundingClientRect();
          return rect.width > 0 && (rect.height < 44 || rect.width < 44);
        })
        .map((button) => button.textContent),
    );
    expect(undersized).toEqual([]);
    await page.screenshot({
      path: `docs/screenshots/${width===1440?"desktop-1440":"mobile-375"}.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: /26.*Devnet receipts|26 Verified Devnet/ }).click();
    await expect(page.getByText("READ-ONLY REPLAY")).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Global Halt/ }),
    ).toBeDisabled();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(page.locator(".proof")).toHaveCount(26, { timeout: 60_000 });
    await expect(
      page.getByRole("heading", {
        name: /VERIFIED_DEVNET_REPLAY|PARTIAL_VERIFICATION|RECEIPTS_LOADED_RECHECK_PENDING/,
      }),
    ).toBeVisible({ timeout: 60_000 });
    await page.screenshot({
      path: `shots/02-replay-${width}.png`,
      fullPage: true,
    });
    expect(hydrationErrors).toEqual([]);
  });
}
