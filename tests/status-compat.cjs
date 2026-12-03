const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');

const source=fs.readFileSync(path.join(__dirname,'../src/status-compat.ts'),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const api={};vm.runInNewContext(compiled,{exports:api});
const {normalizeStatus,normalizeMessages}=api;

test('la vista de llamada acepta estados de procesos anteriores sin listas nuevas',()=>{
  const defaults={chats:[],groups:[],promptQueue:[],activePrompts:[],participantIds:[],deafenedIds:[],inputDevices:[],activity:'Listo'};
  const legacy={chats:[{id:'uno',name:'Luna'}],groups:[{id:'grupo',memberIds:['uno'],busy:true}],participantIds:['uno'],activity:'En llamada'};
  const value=normalizeStatus(legacy,defaults);
  assert.equal(value.groups[0].busyMemberIds.length,0);
  assert.equal(value.promptQueue.length,0);
  assert.equal(value.activePrompts.length,0);
  assert.equal(value.deafenedIds.length,0);
  assert.equal(value.participantIds[0],'uno');
  assert.equal(value.activity,'En llamada');
  assert.equal(normalizeStatus(null,defaults).chats.length,0);
});

test('mensajes antiguos incompletos no rompen la vista de llamada',()=>{
  const messages=normalizeMessages('grupo',[null,{id:'x',who:'pi',name:undefined,text:undefined,time:undefined,images:{bad:true}}]);
  assert.equal(messages.length,1);
  assert.equal(messages[0].name,'Pi');
  assert.equal(messages[0].text,'');
  assert.ok(Number.isFinite(messages[0].time));
  assert.equal(messages[0].images,undefined);
});
