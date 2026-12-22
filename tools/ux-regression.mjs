// Playwright checks. Supply a fresh page at the app root for each case.
// W07 uses a context where localStorage writes fail. Dismiss unexpected dialogs.
import assert from "node:assert/strict";

export const checks = {
  async W06(page) {
    await page.getByRole('button',{name:'추천 문제 풀기'}).click();
    const field = page.locator('#practice-answer');
    await field.fill('   ');
    await page.locator('.answer-submit').click();
    const warning = page.getByText('답안을 입력한 뒤 확인하세요.',{exact:true});
    const box = await warning.boundingBox();
    assert.ok(box.y >= 0 && box.y+box.height <= page.viewportSize().height);
    assert.equal(await field.getAttribute('aria-invalid'),'true');
    await field.fill('답안');
    assert.ok(!await warning.isVisible());
  },
  async W07(page) {
    await page.getByRole('button',{name:'추천 문제 풀기'}).click();
    await page.locator('#practice-answer').fill('테스트');
    await page.locator('.answer-submit').click();
    assert.match(await page.locator('.feedback').innerText(),/화면에만/);
    for (const route of ['review','settings']) {
      await page.locator('[data-route='+route+']').first().click();
      assert.match(await page.locator('#storage-mode').innerText(),/화면에만/);
      assert.match(await page.locator('#storage-notice').innerText(),/화면에만/);
    }
    assert.doesNotMatch(await page.locator('#content').innerText(),/이 브라우저에 저장됩니다/);
  },
  async W14(page) {
    await page.locator('[data-route=settings]').first().click();
    let confirmations = 0;
    page.on('dialog',()=>{ confirmations++; });
    await page.locator('#backup-file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{"broken":')});
    await page.waitForFunction(()=>!document.querySelector('#backup-file').value);
    assert.equal(confirmations,0);
    assert.match(await page.locator('#storage-notice').innerText(),/복원하지 않았습니다/);
  }
};
