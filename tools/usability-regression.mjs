// Run each check on a freshly loaded app in an isolated Playwright context.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

async function checkSettingsConflict(page, action) {
  const key = "engineer-practice-v1";
  const read = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  await page.click("[data-route=exam]");
  await page.getByRole("button", {name:"진단평가 시작"}).click();
  await page.fill("#exam-answer", "첫 답안");
  await page.click("[data-route=settings]");
  const first = await read();
  const trigger = () => action === "clear"
    ? page.getByRole("button", {name:"이 앱 기록 삭제"}).click()
    : page.locator("#backup-file").setInputFiles({
        name:"exam.json", mimeType:"application/json", buffer:Buffer.from(JSON.stringify(first))
      });
  await page.evaluate(k => {
    window.confirm = () => {
      const next = JSON.parse(localStorage.getItem(k));
      next.active.answers[1] = "확인 중 작성";
      localStorage.setItem(k, JSON.stringify(next));
      return true;
    };
  }, key);
  await trigger();
  await page.waitForFunction(k => !JSON.parse(localStorage.getItem(k))?.active?.answers[1] ||
    document.body.innerText.includes("기록이 바뀌어"), key);
  assert.equal((await read())?.active?.answers[1], "확인 중 작성");
  // A native prompt can defer the other tab's storage event until after the guard.
  await page.evaluate(k => window.dispatchEvent(new StorageEvent("storage", {key:k})), key);
  assert.match(await page.innerText("#storage-notice"), /기록이 바뀌어/);
  await page.reload();
  await page.click("[data-route=settings]");
  assert.equal((await read()).active.answers[1], "확인 중 작성");
  await page.evaluate(() => { window.confirm = () => true; });
  await trigger();
  await page.waitForFunction(k => !JSON.parse(localStorage.getItem(k))?.active?.answers[1], key);
  assert.deepEqual(await read(), action === "clear" ? null : first);
}

export const checks = {
  async U02Conflict(page) {
    await page.click("[data-route=exam]");
    await page.getByRole("button", {name:"진단평가 시작"}).click();
    const field = page.locator("#exam-answer");
    await field.waitFor();
    const key = "engineer-practice-v1";
    for (const accept of [false,true]) {
      const latest = accept ? "다시 변경" : "다른 탭의 답";
      // A persisted answer can change before this tab receives its storage event.
      await page.evaluate(([key,value])=>{
        const state=JSON.parse(localStorage.getItem(key));
        state.active.answers[0]=value;
        localStorage.setItem(key,JSON.stringify(state));
      }, [key,latest]);
      const confirmed = page.waitForEvent("dialog").then(async d=>{
        const message=d.message();
        if(accept)await d.accept();else await d.dismiss();
        return message;
      });
      await field.fill("내 답안");
      assert.match(await confirmed,/같은 문항/);
      const expected = accept ? "내 답안" : latest;
      await page.waitForFunction(([key,value])=>
        JSON.parse(localStorage.getItem(key)).active.answers[0]===value &&
        document.querySelector("#exam-answer").value===value, [key,expected]);
    }
  },
  async U02(page) {
    await page.click("[data-route=exam]");
    await page.getByRole("button", {name:"진단평가 시작"}).click();
    const other = await page.context().newPage();
    try {
      await other.goto(page.url());
      await other.click('button[aria-label^="2번 문제"]');
      for (const tab of [page, other]) await tab.focus("#exam-answer");
      await Promise.all([page.keyboard.insertText("첫째"), other.keyboard.insertText("둘째")]);
      await page.waitForFunction(() => {
        const answers = JSON.parse(localStorage.getItem("engineer-practice-v1")).active.answers;
        return answers[0] === "첫째" && answers[1] === "둘째";
      }, null, {timeout:3000});
      await Promise.all([page.check("#exam-flag"), other.check("#exam-flag")]);
      await page.waitForFunction(() => JSON.parse(localStorage.getItem("engineer-practice-v1")).active.flagged.length === 2);
      await page.reload();
      for (const [n, value] of [[1, "첫째"], [2, "둘째"]]) {
        await page.click('button[aria-label^="' + n + '번 문제"]');
        assert.equal(await page.inputValue("#exam-answer"), value);
        assert(await page.isChecked("#exam-flag"));
      }
    } finally { await other.close(); }
  },
  async S01(page) {
    await page.click("[data-route=practice]");
    await page.fill("#practice-answer","정리 중인 답안");
    const prompts = [];
    page.removeAllListeners("dialog");
    page.on("dialog",d => { prompts.push(d.message()); return d.dismiss(); });
    for (const id of ["practice-language","practice-group","practice-difficulty","practice-family","practice-variant"]) {
      const field = page.locator("#"+id);
      if (await field.locator("option").count() < 2) continue;
      const previous = await field.inputValue();
      const count = prompts.length;
      await field.focus();
      await field.selectOption({index:1});
      assert.equal(prompts.length,count+1);
      assert.equal(await field.inputValue(),previous);
      assert.equal(await field.evaluate(n=>document.activeElement===n),true);
      assert.equal(await page.inputValue("#practice-answer"),"정리 중인 답안");
    }
    const other = page.getByRole("button",{name:"다른 유형",exact:true});
    await other.press("Enter");
    assert.equal(await other.evaluate(n=>n===document.activeElement),true);
    assert.equal(await page.inputValue("#practice-answer"),"정리 중인 답안");
    page.removeAllListeners("dialog");
    page.on("dialog", d=>d.accept());
    await page.selectOption("#practice-language","python");
    assert.equal(await page.inputValue("#practice-language"),"python");
    assert.equal(await page.inputValue("#practice-answer"),"");
  },
  async R07(page) {
    await page.click("[data-route=practice]");
    await page.fill("#practice-answer", "임시 답안");
    await page.click("[data-route=concepts]");
    const entries = page.locator(".concept-layout > :first-child button");
    await entries.nth(5).click();
    const item = await page.innerText(".concept-layout .selected");
    const start = page.getByRole("button", {name:"이 개념 문제 풀기"});
    const prompts = [];
    page.removeAllListeners("dialog");
    page.on("dialog", d => { prompts.push(d.message()); return prompts.length === 1 ? d.dismiss() : d.accept(); });
    await start.click();
    assert.equal(prompts.length, 1);
    assert.equal(await page.getAttribute("[data-route][aria-current=page]", "data-route"), "concepts");
    assert.equal(await page.innerText(".concept-layout .selected"), item);
    assert.equal(await start.evaluate(el => el === document.activeElement), true);
    await page.click("[data-route=practice]");
    assert.equal(await page.inputValue("#practice-answer"), "임시 답안");
    await page.click("[data-route=concepts]");
    await start.click();
    assert.equal(await page.inputValue("#practice-answer"), "");
  },
  async R01(page) {
    const key = "engineer-practice-v1";
    const button = name => page.getByRole("button", { name, exact:true });
    await page.click("[data-route=exam]");
    await button("진단평가 시작").click();
    await page.fill("#exam-answer", "다른 탭의 진단 답안");
    const record = await page.evaluate(k => localStorage.getItem(k), key);
    await page.evaluate(() => { window.confirm = () => true; });
    await button("시험 중단").click();
    await button("모의시험 시작").waitFor();
    await page.evaluate(([k, value]) => {
      window.confirm = () => {
        // Storage changes can be deferred until the prompt has closed.
        setTimeout(() => localStorage.setItem(k, value), 0);
        return true;
      };
    }, [key, record]);
    await button("모의시험 시작").click();
    await page.waitForFunction(k => JSON.parse(localStorage.getItem(k))?.active?.answers[0], key);
    assert.equal(await page.inputValue("#exam-answer"), "다른 탭의 진단 답안");
    await page.reload();
    await page.click("[data-route=exam]");
    assert.equal(await page.inputValue("#exam-answer"), "다른 탭의 진단 답안");
  },
  async L01(page) {
    await checkSettingsConflict(page, "clear");
  },
  async L02(page) {
    await checkSettingsConflict(page, "restore");
  },
  async K01(page) {
    await page.click("[data-route=exam]");
    await page.getByRole("button", {name:"진단평가 시작"}).click();
    await page.fill("#exam-answer", "첫 답안");
    const stop = page.getByRole("button", {name:"시험 중단"});
    const read = () => page.evaluate(() => JSON.parse(localStorage.getItem("engineer-practice-v1")).active);
    const first = await read();
    await page.evaluate(() => {
      window.confirm = () => {
        const key = "engineer-practice-v1", state = JSON.parse(localStorage.getItem(key));
        state.active.id = crypto.randomUUID();
        state.active.answers[1] = "새 시험의 답안";
        localStorage.setItem(key, JSON.stringify(state));
        return true;
      };
    });
    await stop.click();
    await page.waitForFunction(id => !document.querySelector("#exam-answer") ||
      !!document.querySelector('button[aria-label^="2번 문제, 답안 있음"]'), first.id);
    assert.equal((await read())?.answers[1], "새 시험의 답안");
    assert.notEqual((await read()).id, first.id);
    await page.evaluate(() => {
      window.confirm = () => {
        const key = "engineer-practice-v1", state = JSON.parse(localStorage.getItem(key));
        state.active.answers[2] = "추가 답안";
        localStorage.setItem(key, JSON.stringify(state));
        return true;
      };
    });
    await stop.click();
    await page.locator('button[aria-label^="3번 문제, 답안 있음"]').waitFor();
    assert.equal((await read()).answers[2], "추가 답안");
    await page.evaluate(() => { window.confirm = () => true; });
    await stop.click();
    await stop.waitFor({state:"detached"});
    assert.equal(await read(), null);
  },
  async J01(page) {
    await page.click("[data-route=exam]");
    await page.getByRole("button", {name:"진단평가 시작"}).click();
    await page.fill("#exam-answer", "첫 답안");
    // A second tab saves a correct response while the native prompt blocks the first tab.
    const answer = await page.evaluate(async () => {
      const key = "engineer-practice-v1";
      const latest = JSON.parse(localStorage.getItem(key));
      const question = (await import("./src/questions.js")).getQuestion(latest.active.codes[1]);
      const value = String(question.expected);
      latest.active.answers[1] = value;
      window.submissionPrompts = [];
      window.confirm = message => {
        window.submissionPrompts.push(message);
        if (window.submissionPrompts.length === 1) localStorage.setItem(key, JSON.stringify(latest));
        return window.submissionPrompts.length !== 2;
      };
      return value;
    });
    const submit = page.getByRole("button", {name:"시험 제출"});
    await submit.click();
    // The browser gets a task to refresh its storage cache after the first prompt.
    // Wait for either the updated prompt or an erroneous early submission.
    await page.waitForFunction(() =>
      window.submissionPrompts.length > 1 || !!document.querySelector(".exam-result-score"));
    const questions = await page.evaluate(() => window.submissionPrompts);
    assert.equal(questions.length, 2, "Reconfirm the updated answer count");
    assert.match(questions[1], /18문항/);
    assert.ok(await submit.isVisible());
    await submit.click();
    assert.equal(await page.innerText(".exam-result-score"), "5");
    await page.reload();
    await page.getByRole("button", {name:"결과 보기"}).click();
    const row = page.locator(".result-item").nth(1);
    await row.locator("summary").click();
    assert.equal((await row.locator(".expected-answer").first().textContent()).trim(), answer.trim());
    assert.equal(await page.locator(".result-item").count(), 20);
  },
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
