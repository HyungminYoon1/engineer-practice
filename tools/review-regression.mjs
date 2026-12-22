// Run each check with a fresh Playwright page at the app root.
import assert from "node:assert/strict";

export const checks = {
  async R09(page) {
    await page.locator("button[data-route=concepts]").first().click();
    await page.locator("button[data-route=practice]").first().click();
    await page.locator("#practice-answer").fill("작성 중인 답안");
    await page.goBack();
    assert.equal(new URL(page.url()).hash, "#concepts");
    await page.locator('[data-route=concepts][aria-current=page]').first().waitFor();
    await page.goForward();
    assert.equal(await page.locator("#practice-answer").inputValue(), "작성 중인 답안");
  },
};
