// Run each check on a freshly loaded app in an isolated Playwright context.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export const checks = {
  async H03(page) {
    const route = name => page.click('[data-route="' + name + '"]');
    const draft = page.locator("#practice-answer");
    const backup = async () => {
      const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", {name:"백업 내려받기"}).click()]);
      return readFile(await file.path());
    };
    await route("practice");
    await draft.fill("첫 답안");
    await page.click(".answer-submit");
    await route("settings");
    const buffer = await backup();
    assert.equal(JSON.parse(buffer).attempts.length, 1);
    const restore = () => page.locator("#backup-file").setInputFiles({ name:"study.json", mimeType:"application/json", buffer });
    page.removeAllListeners("dialog");
    page.on("dialog", d => d.accept());
    await page.getByRole("button", {name:"이 앱 기록 삭제"}).click();
    await route("practice");
    await draft.fill("아직 작성 중");
    await route("settings");
    // Limit the simulated storage failure to this page and the attempted restore.
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (...args) {
        if (this === localStorage) throw new DOMException("Full", "QuotaExceededError");
        return set.apply(this, args);
      };
      window.enableWrites = () => { Storage.prototype.setItem = set; };
    });
    await restore();
    await page.locator("#storage-notice").waitFor({state:"visible"});
    await page.evaluate(() => window.enableWrites());
    assert.equal(JSON.parse(await backup()).attempts.length, 0);
    await route("practice");
    assert.equal(await draft.inputValue(), "아직 작성 중");
    assert(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable:true }))));
    await route("settings");
    await restore();
    await page.waitForFunction(() => document.querySelector("#storage-notice").hidden);
    assert.equal(JSON.parse(await backup()).attempts.length, 1);
    await route("practice");
    assert.equal(await draft.inputValue(), "");
  },
  async I07(page) {
    await page.click("[data-route=exam]");
    await page.getByRole("button", {name:"진단평가 시작"}).click();
    const field = page.locator("#exam-answer");
    await field.fill("첫 답안");
    const other = await page.context().newPage();
    try {
      await other.goto(page.url());
      await other.locator("#exam-answer").waitFor();
      await page.bringToFront();
      await field.focus();
      await field.evaluate(el => el.setSelectionRange(1, 2));
      await other.bringToFront();
      await other.click('button[aria-label^="2번 문제"]');
      await other.fill("#exam-answer", "둘째 답안");
      await page.bringToFront();
      await page.locator('button[aria-label^="2번 문제, 답안 있음"]').waitFor();
      assert.equal(await page.innerText(".exam-map .current"), "01");
      assert.equal(await field.inputValue(), "첫 답안");
      assert.deepEqual(await field.evaluate(el => [el === document.activeElement, el.selectionStart, el.selectionEnd]), [true,1,2]);
      await page.check("#exam-flag");
      await other.locator('button[aria-label*="다시 볼 문제"]').waitFor();
      assert.equal(await other.innerText(".exam-map .current"), "02");
      await page.click('button[aria-label^="2번 문제"]');
      assert.equal(await field.inputValue(), "둘째 답안");
      other.once("dialog", d => d.accept());
      await other.getByRole("button", {name:"시험 제출",exact:true}).click();
      await field.waitFor({state:"detached"});
      assert.equal(await other.locator("#exam-answer").count(), 0);
    } finally {
      await other.close();
    }
  },
  async I12(page) {
    await page.click("[data-route=concepts]");
    const entries = page.locator(".concept-index button");
    const chosen = entries.nth(12);
    await chosen.press("Enter");
    assert(await chosen.evaluate(el => el === document.activeElement));
    await page.keyboard.press("Tab");
    assert(await entries.nth(13).evaluate(el => el === document.activeElement));
    await page.keyboard.press("Shift+Tab");
    assert(await chosen.evaluate(el => el === document.activeElement));
  },
};
