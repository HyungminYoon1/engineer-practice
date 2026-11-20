import {emptyState} from '../store.js';
import {createNeonTransport,publicError} from './neon.js';
import {createCloudSession} from './session.js';
import {watchAuthChange} from './auth-events.js';
export const MODE_KEY='engineer-practice-account-mode-v1';
export function createAccountController({storage,guest,onChange,onIdentity,download,confirm=message=>window.confirm(message)}){
  let cloud=null,clientPromise=null,generation=0,checking=false;
  const client=()=>clientPromise??=createNeonTransport();
  const auth={mode:'guest',busy:false,error:'',message:'',user:null};
  const loading={state:emptyState(),available:false,error:'계정 기록을 먼저 불러와 주세요.',export:()=>JSON.stringify(emptyState()),...Object.fromEntries(['append','classify','bookmark','settings','active','finish','restore','clear','refresh'].map(k=>[k,()=>false]))};
  function remember(mode){try{storage.setItem(MODE_KEY,mode);}catch{/* Durable account writes independently check storage. */}}
  function leave(message){generation++;auth.busy=false;auth.error='';cloud?.stop();cloud=null;auth.user=null;auth.mode='guest';auth.message=message;guest.refresh();onIdentity();onChange(true);}
  async function connect(expectedId=null){
    if(auth.busy)return;
    const attempt=++generation;
    auth.busy=true;auth.error='';auth.message='';onChange(true);
    try{
      const transport=await client(), user=await transport.session();
      if(attempt!==generation)return;
      if(!user?.emailVerified || (expectedId && user.id!==expectedId)){
        leave('WEB LAB 계정에서 로그인하고 사용할 계정을 다시 연결해 주세요. 현재 화면은 비로그인 기록입니다.');
        return;
      }
      cloud?.stop();auth.user=user;auth.mode='account';
      cloud=createCloudSession({storage,user,transport,onChange:changed=>{if(attempt===generation)onChange(changed);}});
      remember('account:'+user.id);onIdentity();onChange(true);await cloud.start();
    }catch(error){if(attempt===generation)auth.error=publicError(error);}
    finally{if(attempt===generation){auth.busy=false;onChange(true);}}
  }
  const api={auth,get session(){return cloud;},get store(){return cloud?(cloud.state?cloud:loading):guest;},
    useExisting:()=>connect(),
    async restore(){
      try{
        const selected=storage.getItem(MODE_KEY);
        if(selected==='account'){auth.message='기존 기록은 보관했습니다. 기존 WEB LAB 로그인 연결을 선택해 주세요.';onChange(true);}
        else if(/^account:[0-9a-f-]{36}$/i.test(selected||''))await connect(selected.slice(8));
      }catch{/* Guest mode remains usable. */}
    },
    useGuest(){if(cloud?.pendingCount&&!confirm('대기 기록을 보관하고 비로그인 학습으로 전환할까요?'))return;remember('guest');leave('이 앱에서 비로그인 학습으로 전환했습니다. WEB LAB 로그인 세션은 유지됩니다.');},
    async sync(){if(cloud?.state)await cloud.flush({pull:true});else if(auth.user)await connect(auth.user.id);onChange(true);},
    async importGuest(){guest.refresh();if(!guest.available){auth.error=guest.error;onChange(true);return;}if(!cloud?.state||!confirm(`비로그인 풀이 ${guest.state.attempts.length}건과 완료 시험 ${guest.state.sessions.length}회를 계정에 합칠까요? 원본은 남고, 계정 설정과 진행 중 시험은 유지합니다.`))return;try{cloud.importState(guest.state);await cloud.flush();}catch(e){auth.error=e.message;}onChange(true);},
    backupPending(){if(cloud)download(cloud.pendingBackup(),'engineer-practice-pending.json');},
    backupRemote(){if(cloud?.remote)download(JSON.stringify(cloud.remote,null,2),'engineer-practice-account-copy.json');},
    async recover(){if(!cloud||!confirm('이 기기의 대기 기록 원본을 내려받은 뒤 최신 계정 기록으로 다시 연결할까요? 내려받은 파일을 보관해 주세요.'))return;api.backupPending();await cloud.recover();onIdentity();onChange(true);},
    async resolve(choice){if(!cloud||!confirm('충돌한 항목에 '+(choice==='local'?'이 기기':'계정')+'의 값을 적용할까요? 양쪽 기록 원본을 먼저 내려받습니다.'))return;api.backupPending();api.backupRemote();try{await cloud.resolve(choice);}catch(e){auth.error=e.message;}onChange(true);},
    async checkIdentity(){if(!cloud||checking||auth.busy)return;checking=true;const prior=cloud,token=generation;try{const user=await(await client()).session();if(token!==generation)return;if(!user?.emailVerified||user.id!==prior.user.id){leave('WEB LAB 로그인 상태가 바뀌었습니다. 대기 기록은 이전 계정에 보관했고 비로그인 화면으로 돌아왔습니다.');}}catch{/* Failed network checks cannot prove logout. Writes independently verify identity. */}finally{checking=false;}},
    changedAuth(){
      if(cloud||auth.busy)leave('WEB LAB 로그인 상태가 바뀌었습니다. 기존 대기 기록은 보관했습니다. 사용할 계정을 다시 연결해 주세요.');
    },
  };
  watchAuthChange(()=>api.changedAuth());return api;
}
