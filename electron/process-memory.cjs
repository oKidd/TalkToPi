function parseWindowsProcessRows(raw){
  if(!String(raw||'').trim())return [];
  const parsed=JSON.parse(String(raw));
  const rows=Array.isArray(parsed)?parsed:[parsed];
  return rows.map(row=>({
    pid:Number(row.ProcessId??row.pid),
    parentPid:Number(row.ParentProcessId??row.parentPid),
    name:String(row.Name??row.name??'Proceso desconocido'),
    workingSetBytes:Number(row.WorkingSetSize??row.workingSetBytes),
  })).filter(row=>Number.isInteger(row.pid)&&row.pid>0&&Number.isInteger(row.parentPid)&&Number.isFinite(row.workingSetBytes)&&row.workingSetBytes>=0);
}

function processCategory(kind){
  if(kind==='electron')return 'electron';
  if(kind==='pi'||kind==='pi-utility'||kind==='pi-login')return 'pi';
  if(kind==='project')return 'projects';
  if(kind==='moonshine'||kind==='dictation')return 'voice';
  if(kind==='tts'||kind==='tts-oneshot')return 'tts';
  return 'auxiliary';
}

function measureProcessTree(rows,roots,excludedPids=[]){
  const byPid=new Map(rows.map(row=>[row.pid,row])),childrenByParent=new Map();
  for(const row of rows){const siblings=childrenByParent.get(row.parentPid)||[];siblings.push(row);childrenByParent.set(row.parentPid,siblings);}
  const excluded=new Set(excludedPids.map(Number)),owned=new Map(),queue=[];
  for(const root of roots){const pid=Number(root.pid);if(!Number.isInteger(pid)||pid<=0||excluded.has(pid))continue;if(!owned.has(pid)||root.kind==='electron')owned.set(pid,root.kind);queue.push(pid);}
  while(queue.length){const parentPid=queue.shift(),kind=owned.get(parentPid);for(const child of childrenByParent.get(parentPid)||[]){if(excluded.has(child.pid))continue;if(!owned.has(child.pid)){owned.set(child.pid,kind);queue.push(child.pid);}}}
  const missingPids=roots.map(root=>Number(root.pid)).filter(pid=>Number.isInteger(pid)&&pid>0&&!byPid.has(pid));
  const processes=[];
  for(const [pid,kind] of owned){const row=byPid.get(pid);if(!row)continue;processes.push({pid,parentPid:row.parentPid,name:row.name,kind,category:processCategory(kind),memoryMB:Math.round(row.workingSetBytes/1024/1024*10)/10});}
  processes.sort((a,b)=>b.memoryMB-a.memoryMB);
  const sums={electron:0,pi:0,projects:0,voice:0,tts:0,auxiliary:0};
  for(const item of processes)sums[item.category]+=item.memoryMB;
  const totalMB=Math.round(processes.reduce((sum,item)=>sum+item.memoryMB,0)*10)/10;
  return {totalMB,electronMemoryMB:Math.round(sums.electron*10)/10,childMemoryMB:Math.round((totalMB-sums.electron)*10)/10,byCategoryMB:Object.fromEntries(Object.entries(sums).map(([kind,value])=>[kind,Math.round(value*10)/10])),processes,missingPids:[...new Set(missingPids)]};
}

module.exports={parseWindowsProcessRows,measureProcessTree};
