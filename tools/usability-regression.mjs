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
};
