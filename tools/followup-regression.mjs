// Run each check from the app root in a fresh Playwright browser context.
import assert from "node:assert/strict";

export const checks = {
  async N05(page) {
    await page.locator('button[data-route=practice]').first().click();
    const input = page.locator("#practice-answer");
    const guarded = () => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", {cancelable:true})));
    assert.equal(await guarded(), false);
    await input.fill("SELECT name FROM enrollment WHERE grade > 60");
    assert.equal(await guarded(), true);
    await page.locator('button[data-route=concepts]').first().click();
    await page.goBack();
    assert.match(await input.inputValue(), /SELECT name/);
    await input.fill("   ");
    assert.equal(await guarded(), false);
    await input.fill("자료구조");
    await input.evaluate(el => el.form.requestSubmit());
    await page.waitForFunction(() => document.querySelector("#practice-answer")?.disabled);
    assert.equal(await guarded(), false);
  },
  async N13(page) {
    await page.locator("button[data-route=practice]").first().click();
    const input = page.locator("#practice-answer");
    await input.fill("내가 작성하던 SQL 답안");
    await input.evaluate(el => el.setSelectionRange(2, 6));
    const peer = await page.context().newPage();
    await peer.goto(page.url());
    await peer.getByRole("button", {name:"문제 표시",exact:true}).first().click();
    await page.bringToFront();
    await page.waitForTimeout(300);
    assert.deepEqual(await input.evaluate(el => [document.activeElement === el, el.selectionStart, el.selectionEnd, el.value]), [true, 2, 6, "내가 작성하던 SQL 답안"]);
  },
  async F07(page) {
    await page.locator("[data-route=exam]").first().click();
    await page.getByRole("button",{name:"진단평가 시작"}).click();
    const answer=page.locator("#exam-answer");
    await answer.fill("ABCXDE");
    await answer.evaluate(el => el.setSelectionRange(4,4));
    const peer=await page.context().newPage();
    await peer.goto(page.url());
    await peer.locator("#exam-flag").check();
    await page.bringToFront();
    await page.waitForFunction(() => document.querySelector("#exam-flag")?.checked);
    await page.keyboard.type("Y");
    assert.equal(await answer.inputValue(), "ABCXYDE");
    await answer.dispatchEvent("compositionstart");
    await peer.locator("#exam-flag").uncheck();
    await page.waitForTimeout(150);
    assert.ok(await answer.evaluate(el => el===document.activeElement));
    await answer.dispatchEvent("compositionend");
    await page.waitForFunction(() => !document.querySelector("#exam-flag")?.checked);
    assert.equal(await answer.inputValue(), "ABCXYDE");
  },
  async G03(page) {
    // Disposable browser context only. Fill until the next write cannot grow.
    const fillStorage = () => page.evaluate(() => {
      window.testPads = [];
      for (let n = 131072; n > 1; n = Math.floor(n / 2)) {
        for (let j = 0; j < 60; j++) {
          const key = "regression-pad-" + n + "-" + j;
          try { localStorage.setItem(key, "x".repeat(n)); window.testPads.push(key); }
          catch { break; }
        }
      }
    });
    const releaseSpace = () => page.evaluate(() => {
      for (const key of window.testPads) localStorage.removeItem(key);
    });
    const guarded = () => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", {cancelable:true})));
    await page.locator("[data-route=exam]").first().click();
    await page.getByRole("button", {name:"진단평가 시작"}).click();
    const field = page.locator("#exam-answer"), message = page.locator(".answer-help");
    const answer = "답안".repeat(300);
    await field.fill("저장본 A");
    assert.equal(await guarded(), false);
    await fillStorage();
    await field.fill(answer);
    assert.match(await message.innerText(), /저장하지 못/);
    await page.getByRole("button", {name:"다음 →"}).click();
    await page.getByRole("button", {name:"← 이전"}).click();
    assert.equal(await field.inputValue(), answer);
    assert.match(await message.innerText(), /저장하지 못/);
    assert.equal(await guarded(), true);
    await page.locator("#exam-flag").check();
    await releaseSpace();
    await page.getByRole("button", {name:"다시 저장", exact:true}).click();
    await page.waitForFunction(() => document.querySelector(".answer-help").textContent.includes("저장됨"));
    assert.equal(await guarded(), false);
    await page.reload();
    assert.equal(await field.inputValue(), answer);
    assert.ok(await page.locator("#exam-flag").isChecked());
  },
};
