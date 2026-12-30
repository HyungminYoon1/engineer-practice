import { getQuestion } from './questions.js';
import { grade, scoreSession, CONFIDENCE, CAUSES } from './engine.js';
export const KEY='engineer-practice-v1', MAX_SIZE=1048576, MAX_ATTEMPTS=2048;
export const MAX_BACKUP_SIZE=MAX_SIZE*4;
const exact=(item,keys)=>item&&typeof item==='object'&&!Array.isArray(item)&&Object.keys(item).every(key=>keys.includes(key))&&keys.every(key=>Object.hasOwn(item,key));
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const date=value=>typeof value==='string'&&value.length===24&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
const calendarDate=value=>typeof value==='string'&&/^20\d\d-\d\d-\d\d$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const answer=value=>typeof value==='string'&&value.length<=1200;
// Version-1 backups may contain former SQL NFKC or X11 term-rubric grades.
// Preserve historical outcomes; only new submissions use the corrected rubric.
const formerGrade=(q,value,legacySql=false)=>grade(q.family==='X11'&&q.kind==='identifier'?{...q,kind:'term'}:q,legacySql&&q.kind==='tokens'?value.normalize('NFKC').replace(/\r\n?/g,'\n').trim():value).correct;
const recordedGradeValid=a=>{const q=getQuestion(a.code);return grade(q,a.answer).correct===a.correct||formerGrade(q,a.answer,true)===a.correct;};
const recordedScoreValid=s=>s.score===scoreSession(s).score||[false,true].some(legacySql=>s.score===s.codes.filter((code,i)=>formerGrade(getQuestion(code),s.answers[i],legacySql)).length*5);
export function emptyState(){return{version:1,settings:{minutes:30,target:'2026',examDate:''},attempts:[],bookmarks:[],sessions:[],active:null};}
export function validateState(value) {
  if(!exact(value,['version','settings','attempts','bookmarks','sessions','active'])||value.version!==1)throw new Error('지원하지 않는 기록 형식입니다. 백업을 확인하거나 기록을 삭제하세요.');
  if(!exact(value.settings,['minutes','target','examDate'])||![15,30,60].includes(value.settings.minutes)||value.settings.target!=='2026'||(value.settings.examDate!==''&&!calendarDate(value.settings.examDate)))throw new Error('학습 설정이 올바르지 않습니다.');
  if(!Array.isArray(value.attempts)||value.attempts.length>MAX_ATTEMPTS||!Array.isArray(value.bookmarks)||value.bookmarks.length>128||!Array.isArray(value.sessions)||value.sessions.length>20)throw new Error('기록 개수 제한을 초과했습니다.');
  const ids=new Set();
  for(const a of value.attempts){
    if(!exact(a,['id','code','answer','correct','hinted','confidence','elapsed','at','cause'])||!uuid(a.id)||ids.has(a.id)||!getQuestion(a.code)||!answer(a.answer)||typeof a.correct!=='boolean'||typeof a.hinted!=='boolean'||!CONFIDENCE.includes(a.confidence)||!Number.isInteger(a.elapsed)||a.elapsed<0||a.elapsed>86400000||!date(a.at)||!CAUSES.includes(a.cause)||!recordedGradeValid(a))throw new Error('문제 풀이 기록이 올바르지 않습니다.');ids.add(a.id);
  }
  if(new Set(value.bookmarks).size!==value.bookmarks.length||value.bookmarks.some(code=>!getQuestion(code)))throw new Error('표시한 문제 목록이 올바르지 않습니다.');
  const sessionIds=new Set();
  function codesValid(s){return Array.isArray(s.codes)&&s.codes.length===20&&new Set(s.codes).size===20&&s.codes.every(code=>getQuestion(code))&&Array.isArray(s.answers)&&s.answers.length===20&&s.answers.every(answer);}
  for(const s of value.sessions){
    if(!exact(s,['id','mode','endedAt','codes','answers','score','seconds'])||!uuid(s.id)||sessionIds.has(s.id)||!['mock','diagnostic'].includes(s.mode)||!date(s.endedAt)||!codesValid(s)||!Number.isInteger(s.seconds)||s.seconds<0||s.seconds>86400||!recordedScoreValid(s))throw new Error('시험 기록이 올바르지 않습니다.');sessionIds.add(s.id);
  }
  if(value.active!==null){const s=value.active;if(!exact(s,['id','mode','startedAt','deadline','codes','answers','flagged','index'])||!uuid(s.id)||sessionIds.has(s.id)||!['mock','diagnostic'].includes(s.mode)||!date(s.startedAt)||!codesValid(s)||!Number.isInteger(s.index)||s.index<0||s.index>=20||!Array.isArray(s.flagged)||s.flagged.length>20||new Set(s.flagged).size!==s.flagged.length||s.flagged.some(n=>!Number.isInteger(n)||n<0||n>=20)||(s.mode==='mock'?(s.deadline!==Date.parse(s.startedAt)+9000000):s.deadline!==null))throw new Error('진행 중 시험 기록이 올바르지 않습니다.');}
  return value;
}
export function parseState(raw){if(raw===null)return emptyState();if(typeof raw!=='string'||raw.length>MAX_SIZE)throw new Error('기록 파일 크기 제한을 초과했습니다.');return validateState(JSON.parse(raw));}
export function parseBackup(raw){
  if(typeof raw!=='string'||raw.length>MAX_BACKUP_SIZE)throw new Error('백업 파일 크기 제한을 초과했습니다.');
  const next=validateState(JSON.parse(raw));
  if(JSON.stringify(next).length>MAX_SIZE)throw new Error('백업의 기록이 저장 한도를 초과했습니다.');
  return next;
}
export function createStore(storage) {
  let state=emptyState(),available=true,error='',baseline,pending=false;
  function readLatest(){
    const raw=storage.getItem(KEY);
    const parsed=parseState(raw);
    baseline=raw;
    return parsed;
  }
  try{state=readLatest();}catch(e){available=false;error='기록을 읽지 못했습니다. 원본은 변경하지 않았습니다.';}
  function persist(next,replace=false){
    validateState(next);let raw=JSON.stringify(next);
    while(raw.length>MAX_SIZE&&next.attempts.length){next.attempts.shift();raw=JSON.stringify(next);}
    while(raw.length>MAX_SIZE&&next.sessions.length){next.sessions.shift();raw=JSON.stringify(next);}
    if(raw.length>MAX_SIZE)throw new Error('저장할 기록이 너무 큽니다.');
    if(!replace){
      state=next;
      pending=true;
      if(!available)return false;
    }
    try{storage.setItem(KEY,raw);if(storage.getItem(KEY)!==raw)throw new Error('write verification');state=next;baseline=raw;pending=false;available=true;error='';return true;}
    catch(e){available=false;error='브라우저에 저장하지 못했습니다. 이번 기록은 화면에만 유지됩니다.';return false;}
  }
  function mutate(update){let current=state;if(available)try{current=readLatest();}catch(e){available=false;error='기록이 변경되었거나 손상되어 덮어쓰지 않았습니다.';}const next=structuredClone(current);if(update(next)===false){state=current;return true;}return persist(next);}
  return {
    get pending(){return pending;},
    get canRetry(){return pending&&baseline!==undefined;},
    retry(){
      if(!pending||baseline===undefined)return false;
      try{
        if(storage.getItem(KEY)!==baseline){
          error='저장본이 바뀌어 덮어쓰지 않았습니다. 현재 답안을 백업한 뒤 최신 기록을 확인하세요.';
          return false;
        }
      }catch{error='저장본을 확인하지 못했습니다. 현재 답안을 백업하세요.';return false;}
      return persist(state,true);
    },
    get state(){return state;},get available(){return available;},get error(){return error;},
    append(a){return mutate(s=>{if(!s.attempts.some(item=>item.id===a.id))s.attempts.push(a);s.attempts=s.attempts.slice(-MAX_ATTEMPTS);});},
    classify(id,cause){if(!CAUSES.includes(cause))throw new TypeError('Invalid cause');return mutate(s=>{const a=s.attempts.find(a=>a.id===id);if(a)a.cause=cause;});},
    bookmark(code){if(!getQuestion(code))throw new TypeError('Invalid code');return mutate(s=>{s.bookmarks=s.bookmarks.includes(code)?s.bookmarks.filter(c=>c!==code):[...s.bookmarks,code].slice(-128);});},
    settings(values){return mutate(s=>{s.settings={...s.settings,...values};});},
    // Start only if the latest persisted record still has an empty exam slot.
    begin(session){return mutate(s=>{if(s.active)return false;s.active=session;});},
    active(session){return mutate(s=>{s.active=session;});},
    editExam(id,index,patch){
      let status='saved',latest;
      const saved=mutate(s=>{
        const exam=s.active;
        if(!exam || exam.id!==id){status='closed';return false;}
        if(!Number.isInteger(index)||index<0||index>=exam.codes.length)throw new RangeError('Invalid question');
        if('answer' in patch){
          latest=exam.answers[index];
          if(latest!==patch.expected && latest!==patch.answer){status='conflict';return false;}
          exam.answers[index]=patch.answer;
        }
        if('flag' in patch){
          const flags=new Set(exam.flagged);
          if(patch.flag)flags.add(index);else flags.delete(index);
          exam.flagged=[...flags];
        }
        if(patch.move)exam.index=index;
      });
      return {status,saved:status==='saved'&&saved,latest};
    },
    discard(expected){
      let changed=false;
      const saved=mutate(s=>{
        if(JSON.stringify(s.active)!==JSON.stringify(expected)){
          changed=true;
          return false;
        }
        s.active=null;
      });
      return {changed,saved};
    },
    finish(summary,attempts){
      return mutate(s=>{
        if(s.sessions.some(item=>item.id===summary.id)||!s.active||s.active.id!==summary.id)return false;
        if(s.active.answers.some((a,i)=>a!==summary.answers[i]||s.active.codes[i]!==summary.codes[i]))return false;
        s.sessions=[...s.sessions,summary].slice(-20);
        s.attempts=[...s.attempts,...attempts].slice(-MAX_ATTEMPTS);
        s.active=null;
      });
    },
    export(){return JSON.stringify(state,null,2);},
    restore(raw){const next=parseBackup(raw);return persist(structuredClone(next),true);},
    clear(){try{storage.removeItem(KEY);if(storage.getItem(KEY)!==null)throw new Error('delete verification');state=emptyState();baseline=null;pending=false;available=true;error='';return true;}catch{error='기록을 삭제하지 못했습니다. 브라우저 저장 설정을 확인하세요.';return false;}},
    refresh(){if(!available)return false;try{state=readLatest();error='';return true;}catch{available=false;error='변경된 기록을 읽지 못했습니다. 원본을 보존했습니다.';return false;}},
  };
}
