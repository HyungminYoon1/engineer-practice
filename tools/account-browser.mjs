// Deterministic adapter UI checks; managed Auth / production RPC are verified separately.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {emptyState,KEY} from '../dist/src/store.js';
import {getQuestion} from '../dist/src/questions.js';
const userId='11111111-1111-4111-8111-111111111111';
const prefix=(await readFile('dist/src/cloud/neon.js','utf8')).split('export async function createNeonTransport')[0];
const stub=`${prefix}
import {emptyState} from '../store.js';
const initial={appId:'engineer-practice',userId:'${userId}',epoch:'22222222-2222-4222-8222-222222222222',revision:0,serverNow:Date.now(),state:emptyState()};
const f=window.__accountTest={user:JSON.parse(localStorage.getItem('__fixture_user')||'null'),cloud:JSON.parse(localStorage.getItem('__fixture_cloud')||'null')||initial,fail:false,signups:0};
export async function createNeonTransport(){return{
 session:async()=>f.user,
 rpc:async(name,r)=>{if(f.fail)throw new Error('OFFLINE');if(r.userId!==f.user?.id)throw{code:'AUTH_REQUIRED'};if(name==='engineer_pull')return structuredClone(f.cloud);
 if(r.epoch!==f.cloud.epoch)return{status:'epoch',cloud:structuredClone(f.cloud)};if(r.baseRevision!==f.cloud.revision)return{status:'conflict',cloud:structuredClone(f.cloud)};
 f.cloud={...f.cloud,revision:f.cloud.revision+1,...(name==='engineer_reset'?{epoch:crypto.randomUUID(),state:emptyState()}:{state:structuredClone(r.state)})};localStorage.setItem('__fixture_cloud',JSON.stringify(f.cloud));return{status:'ok',cloud:structuredClone(f.cloud)};
 }};}`;
let browser;const results=[],output=resolve('output/playwright');await mkdir(output,{recursive:true});
const server=spawn(process.execPath,['tools/serve.mjs','0'],{stdio:['ignore','pipe','pipe'],windowsHide:true});
const base=await new Promise((yes,no)=>{const timer=setTimeout(()=>no(new Error('Server timeout')),10000);server.stdout.on('data',v=>{const match=v.toString().match(/Local: (http:\/\/127\.0\.0\.1:\d+\/)/);if(match){clearTimeout(timer);yes(match[1]);}});server.on('error',no);});
async function check(name,run){const context=await browser.newContext({viewport:{width:390,height:844},locale:'ko-KR'});const page=await context.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));await context.route('**/src/cloud/neon.js',r=>r.fulfill({contentType:'text/javascript',body:stub}));page.on('dialog',d=>d.accept());
  try{await run(page,context);assert.deepEqual(errors,[]);console.log('PASS',name);results.push({name,status:'PASS'});}catch(e){console.log('FAIL',name,e.message);results.push({name,status:'FAIL',message:e.message});await page.screenshot({path:resolve(output,'fail-'+results.length+'.png')});}finally{await context.close();}}
const route=async(p,name)=>p.locator(`[data-route="${name}"]`).first().click();
async function login(p){
 await p.goto(base+'#account');await p.waitForFunction(()=>window.__accountTest);
 await p.evaluate(id=>{const user={id,email:'fixture@example.invalid',emailVerified:true};__accountTest.user=user;localStorage.setItem('__fixture_user',JSON.stringify(user));},userId);
 await p.getByRole('button',{name:'기존 WEB LAB 로그인 연결'}).click();await p.getByText(/동기화 완료 ·/).waitFor();
}
async function solve(p){await route(p,'practice');await p.getByLabel('직접 답안 작성').fill(getQuestion('C01.0').expected);await p.getByRole('button',{name:'정답 확인',exact:true}).click();}
try{browser=await chromium.launch({headless:true});
  await check('guest learning and existing version-1 data remain local',async p=>{await p.goto(base);await solve(p);const state=await p.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);assert.equal(state.attempts.length,1);assert.equal(await p.evaluate(()=>window.__accountTest?.user??null),null);});
  await check('login, explicit guest import, cloud save and reload preserve guest original',async p=>{await p.goto(base);await solve(p);const original=await p.evaluate(k=>localStorage.getItem(k),KEY);await login(p);assert.equal(await p.evaluate(()=>__accountTest.cloud.state.attempts.length),0);await p.getByRole('button',{name:'이 브라우저 기록 가져오기',exact:true}).click();await p.getByText(/동기화 완료 ·/).waitFor();assert.equal(await p.evaluate(()=>__accountTest.cloud.state.attempts.length),1);assert.equal(await p.evaluate(k=>localStorage.getItem(k),KEY),original);await p.reload();await p.getByText(/동기화 완료 ·/).waitFor();assert.equal(await p.evaluate(()=>__accountTest.cloud.state.attempts.length),1);});
  await check('offline queue survives reload and is sent only after reconnect',async p=>{await login(p);await p.evaluate(()=>__accountTest.fail=true);await solve(p);await route(p,'account');await p.getByRole('button',{name:'지금 동기화',exact:true}).click();assert.equal(await p.evaluate(()=>__accountTest.cloud.state.attempts.length),0);await p.reload();await p.getByText(/동기화 완료 ·/).waitFor();assert.equal(await p.evaluate(()=>__accountTest.cloud.state.attempts.length),1);});
  await check('mock answer focus and deadline survive sync acknowledgement and reload',async p=>{await login(p);await route(p,'exam');await p.getByRole('button',{name:'모의시험 시작',exact:true}).click();const input=p.getByLabel('답안 작성',{exact:true});await input.fill('답안 초안');await p.waitForFunction(()=>__accountTest.cloud.state.active?.answers[0]==='답안 초안');assert.equal(await input.inputValue(),'답안 초안');assert.equal(await input.evaluate(e=>document.activeElement===e),true);const deadline=await p.evaluate(()=>__accountTest.cloud.state.active.deadline);await p.reload();await p.waitForFunction(()=>document.querySelector('#account-sync-state')?.textContent.includes('동기화 완료'));await route(p,'exam');assert.equal(await p.getByLabel('답안 작성',{exact:true}).inputValue(),'답안 초안');assert.equal(await p.evaluate(()=>__accountTest.cloud.state.active.deadline),deadline);});
  await check('storage denial never reports a saved account attempt',async p=>{await login(p);await p.evaluate(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.startsWith('engineer-practice-account-v1:'))throw new Error('Quota');return original.call(this,k,v);};});await solve(p);assert.equal(await p.getByRole('button',{name:'정답 확인',exact:true}).isDisabled(),false);assert.equal(await p.evaluate(()=>__accountTest.cloud.state.attempts.length),0);await p.getByText(/기기에 안전하게 저장하지 못했습니다/).first().waitFor();});
  await check('conflicting settings pause and explicit resolution keeps chosen value',async p=>{await login(p);await route(p,'settings');await p.evaluate(()=>{__accountTest.cloud.revision++;__accountTest.cloud.state.settings.minutes=60;});await p.getByLabel('하루 학습 시간').selectOption('15');await route(p,'account');await p.getByRole('button',{name:'지금 동기화',exact:true}).click();await p.getByText('두 기기의 변경이 다릅니다').waitFor();await p.getByRole('button',{name:'계정의 값 유지',exact:true}).click();await p.getByText(/동기화 완료 ·/).waitFor();await route(p,'settings');assert.equal(await p.getByLabel('하루 학습 시간').inputValue(),'60');});
  await check('leaving sync clears account UI and restores independent guest history',async p=>{await login(p);await solve(p);await route(p,'account');await p.getByRole('button',{name:'지금 동기화',exact:true}).click();await p.getByRole('button',{name:'비로그인 학습으로 전환',exact:true}).click();await p.getByRole('link',{name:'WEB LAB 계정으로 로그인'}).waitFor();await route(p,'home');assert.equal(await p.locator('#content').getByText('0',{exact:true}).count()>0,true);assert.equal(await p.evaluate(k=>localStorage.getItem(k),KEY),null);});
  await check('320px account connection delegates credentials to the portal',async p=>{
    await p.setViewportSize({width:320,height:780});await p.goto(base+'#account');
    assert.equal(await p.getByRole('link',{name:'WEB LAB 계정으로 로그인'}).getAttribute('href'),'https://hyungminyoon1.github.io/web-lab-account/#from=engineer-practice');
    assert.equal(await p.locator('input[type=password]').count(),0);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await p.screenshot({path:resolve(output,'account-mobile.png'),fullPage:true});
  });
}finally{await browser?.close();server.kill();await writeFile(resolve(output,'account-ui-results.json'),JSON.stringify(results,null,2));}
if(results.some(r=>r.status!=='PASS'))process.exitCode=1;
