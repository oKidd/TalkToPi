const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');
const { promisify } = require('node:util');
const run=promisify(execFile);
const gitChildTracker=new AsyncLocalStorage();
function withGitChildTracker(tracker,action){return gitChildTracker.run(tracker,action);}
function trackGitChild(child){try{gitChildTracker.getStore()?.(child,'git');}catch(error){console.warn('No se pudo registrar el proceso Git:',error);}}

function gitRuntime(){
  if(process.env.TALKTOPI_GIT_PATH)return {command:process.env.TALKTOPI_GIT_PATH,env:process.env};
  const bundled=process.resourcesPath&&path.join(process.resourcesPath,'runtime','git','cmd','git.exe');
  if(bundled&&fs.existsSync(bundled)){
    const root=path.dirname(path.dirname(bundled));
    const bin=path.join(root,'mingw64','bin');
    return {command:bundled,env:{...process.env,PATH:[path.dirname(bundled),bin,process.env.PATH||''].join(path.delimiter),GIT_EXEC_PATH:path.join(root,'mingw64','libexec','git-core')}};
  }
  return {command:'git',env:process.env};
}

async function git(cwd, args, timeout = 8000) {
  const runtime=gitRuntime(),result=run(runtime.command,['-C',cwd,...args],{encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024,timeout,env:runtime.env});
  trackGitChild(result.child);const {stdout}=await result;return stdout;
}

async function repositoryRoot(projectPath) {
  try { return (await git(projectPath, ['rev-parse', '--show-toplevel'])).trim(); }
  catch (error) {
    if (error.code === 'ENOENT') throw new Error('No se encontró Git en este equipo. Instala Git para usar Control de código.');
    if (String(error.stderr || '').includes('not a git repository')) return null;
    throw new Error(String(error.stderr || error.message || 'No se pudo consultar Git').trim());
  }
}

const parseCommit = line => {
  const [hash, subject, author, date] = line.split('\x1f');
  return { hash, subject, author, date };
};
const parseHistoryCommit = line => {
  const [hash, shortHash, subject, author, date, decorations] = line.split('\x1f');
  return { hash, shortHash, subject, author, date, decorations };
};

async function readGitStatus(projectPath) {
  const root = await repositoryRoot(projectPath);
  if (!root) return { available: false, reason: 'Este proyecto todavía no tiene un repositorio Git.' };
  const [branchName, statusOutput, logOutput, branchOutput, remoteBranchesOutput, remotesOutput, stashOutput, graphOutput, historyOutput] = await Promise.all([
    git(root, ['branch', '--show-current']),
    git(root, ['status', '--porcelain=v1', '--branch', '--untracked-files=all', '-z']),
    git(root, ['log', '-8', '--format=%h%x1f%s%x1f%an%x1f%aI']).catch(error => {
      if (String(error.stderr || '').includes('does not have any commits yet')) return '';
      throw error;
    }),
    git(root, ['branch', '--format=%(refname:short)']).catch(() => ''),
    git(root, ['branch', '-r', '--format=%(refname:short)']).catch(() => ''),
    git(root, ['remote']).catch(() => ''),
    git(root, ['stash', 'list', '--format=%gd%x1f%gs']).catch(() => ''),
    git(root, ['log', '--all', '--graph', '--decorate', '--oneline', '-30']).catch(error => {
      if (String(error.stderr || '').includes('does not have any commits yet')) return '';
      throw error;
    }),
    git(root, ['log', '--all', '--date-order', '-40', '--format=%H%x1f%h%x1f%s%x1f%an%x1f%aI%x1f%D']).catch(error => {
      if (String(error.stderr || '').includes('does not have any commits yet')) return '';
      throw error;
    }),
  ]);
  const entries = statusOutput.split('\0').filter(Boolean);
  const changes=[];
  for(let i=1;i<entries.length;i++){
    const entry=entries[i],code=entry.slice(0,2),file=entry.slice(3);
    const kind=code.includes('?')?'untracked':code.includes('A')?'added':code.includes('D')?'deleted':code.includes('R')||code.includes('C')?'renamed':'modified';
    changes.push({path:file,code,kind,staged:code[0]!==' '&&code[0]!=='?',unstaged:code[1]!==' '});
    if(code.includes('R')||code.includes('C'))i++;
  }
  const commits = logOutput.trim().split(/\r?\n/).filter(Boolean).map(parseCommit);
  const history = historyOutput.trim().split(/\r?\n/).filter(Boolean).map(parseHistoryCommit);
  const header = entries[0] || '';
  const ahead = Number(header.match(/ahead (\d+)/)?.[1] || 0), behind = Number(header.match(/behind (\d+)/)?.[1] || 0);
  return {
    available: true, root, branch: branchName.trim() || '(HEAD separado)', branches: branchOutput.trim().split(/\r?\n/).filter(Boolean),
    remoteBranches: remoteBranchesOutput.trim().split(/\r?\n/).filter(line=>line&&!line.endsWith('/HEAD')), remotes: remotesOutput.trim().split(/\r?\n/).filter(Boolean),
    stashes: stashOutput.trim().split(/\r?\n/).filter(Boolean).map(line=>{const [ref,message]=line.split('\x1f');return {ref,message};}),
    ahead, behind, head: commits[0] || null, changes, commits, history, graph: graphOutput.trim().split(/\r?\n/).filter(Boolean),
  };
}

async function runGitAction(projectPath, action, payload = {}) {
  const root = await repositoryRoot(projectPath);
  if (!root) throw new Error('Este proyecto todavía no tiene un repositorio Git.');
  const status = await readGitStatus(root);
  const changedPaths = new Set(status.changes.map(change => change.path));
  const paths = Array.isArray(payload.paths) ? payload.paths : [];
  const validatePaths = () => {
    if (!paths.length || paths.length > 200 || paths.some(file => typeof file !== 'string' || file.length > 4096 || !changedPaths.has(file)))
      throw new Error('La selección de archivos cambió. Actualiza los cambios e inténtalo de nuevo.');
  };
  switch (action) {
    case 'stage': validatePaths(); await git(root, ['add', '--', ...paths], 30000); break;
    case 'stageAll': await git(root, ['add', '--all'], 30000); break;
    case 'unstage':
      validatePaths();
      if (paths.some(file => !status.changes.find(change => change.path === file)?.staged)) throw new Error('Solo puedes quitar del stage archivos preparados.');
      await git(root, ['restore', '--staged', '--', ...paths], 30000); break;
    case 'unstageAll': await git(root, ['restore', '--staged', '--', '.'], 30000).catch(async error => {
      if (!String(error.stderr || '').includes('could not resolve HEAD')&&!String(error.stderr || '').includes('ambiguous argument')) throw error;
      await git(root, ['rm', '--cached', '-r', '--ignore-unmatch', '.'], 30000);
    }); break;
    case 'commit': {
      const message = String(payload.message || '').trim();
      if (!message || message.length > 500) throw new Error('Escribe un mensaje de commit (máximo 500 caracteres).');
      if (!status.changes.some(change => change.staged)) throw new Error('Prepara al menos un archivo antes de confirmar el commit.');
      await git(root, ['commit', '-m', message], 60000); break;
    }
    case 'checkout': {
      const branch = String(payload.branch || '');
      if (!status.branches.includes(branch)) throw new Error('La rama ya no está disponible. Actualiza la lista de ramas.');
      await git(root, ['switch', branch], 30000); break;
    }
    case 'checkoutRemote': {
      const remoteBranch=String(payload.branch||'');
      if(!status.remoteBranches.includes(remoteBranch))throw new Error('La rama remota ya no está disponible. Ejecuta Fetch y vuelve a intentarlo.');
      const separator=remoteBranch.indexOf('/'),localBranch=remoteBranch.slice(separator+1);
      if(!localBranch)throw new Error('Nombre de rama remota no válido.');
      if(status.branches.includes(localBranch))await git(root,['switch',localBranch],30000);
      else await git(root,['switch','--track','-c',localBranch,remoteBranch],30000);
      break;
    }
    case 'createBranch': {
      const branch=String(payload.branch||'').trim();
      if(!branch||branch.length>120)throw new Error('Escribe un nombre de rama (máximo 120 caracteres).');
      await git(root,['check-ref-format','--branch',branch]);
      if(status.branches.includes(branch))throw new Error('Ya existe una rama con ese nombre.');
      await git(root,['switch','-c',branch],30000);break;
    }
    case 'commitAll': {
      const message=String(payload.message||'').trim();
      if(!message||message.length>500)throw new Error('Escribe un mensaje de commit (máximo 500 caracteres).');
      if(!status.changes.length)throw new Error('No hay cambios para confirmar.');
      await git(root,['add','--all'],30000);
      await git(root,['commit','-m',message],60000);break;
    }
    case 'stash':
      await git(root,['stash','push','--include-untracked','-m',String(payload.message||`TalkToPi · ${new Date().toLocaleString()}`)],60000);break;
    case 'stashPop':
      if(!status.stashes?.length)throw new Error('No hay cambios guardados en stash.');
      await git(root,['stash','pop'],60000);break;
    case 'addRemote': {
      const name=String(payload.name||'origin').trim(),url=String(payload.url||'').trim();
      if(!/^[\w.-]{1,64}$/.test(name))throw new Error('Nombre de remoto no válido.');
      if(!url||url.length>2048||/[\r\n]/.test(url))throw new Error('URL de remoto no válida.');
      if(status.remotes.includes(name))throw new Error(`Ya existe el remoto «${name}».`);
      await git(root,['remote','add',name,url],30000);break;
    }
    case 'fetch':
      if (!status.remotes.length) throw new Error('Este repositorio no tiene un remoto configurado.');
      await git(root, ['fetch', '--all', '--prune'], 120000); break;
    case 'pull':
      if (!status.remotes.length) throw new Error('Este repositorio no tiene un remoto configurado.');
      await git(root, ['pull', '--ff-only'], 120000); break;
    case 'push':
      if (!status.remotes.length) throw new Error('Este repositorio no tiene un remoto configurado.');
      await git(root, ['push'], 120000); break;
    default: throw new Error('Operación de Git no permitida.');
  }
  return readGitStatus(root);
}

function splitDiffPatchesByPath(output){
  const patches=new Map(),sections=output.split(/(?=^diff --git )/m);
  for(const patch of sections){
    if(!patch.startsWith('diff --git '))continue;
    const newPath=patch.match(/^\+\+\+ b\/(.+)$/m)?.[1],oldPath=patch.match(/^--- a\/(.+)$/m)?.[1],filePath=newPath||oldPath;
    if(filePath)patches.set(filePath.replace(/\\/g,'/'),patch);
  }
  return patches;
}

async function readGitChangeSummary(projectPath) {
  const root = await repositoryRoot(projectPath);
  if (!root) throw new Error('Este proyecto todavía no tiene un repositorio Git.');
  const status = await readGitStatus(root);
  if (!status.changes.length) throw new Error('No hay cambios para resumir.');
  const changes=status.changes;
  const [stagedDiff,workingDiff]=await Promise.all([
    git(root,['-c','core.quotepath=false','diff','--cached','--no-ext-diff','--no-color','--unified=0']),
    git(root,['-c','core.quotepath=false','diff','--no-ext-diff','--no-color','--unified=0']),
  ]);
  const stagedPatches=splitDiffPatchesByPath(stagedDiff),workingPatches=splitDiffPatchesByPath(workingDiff);
  const manifest=changes.map(change=>`${change.kind==='untracked'?'Nuevo':change.kind==='deleted'?'Eliminado':change.kind==='added'?'Añadido':change.kind==='renamed'?'Renombrado':'Modificado'} · ${change.path}${change.staged&&change.unstaged?' (preparado y sin preparar)':change.staged?' (preparado)':change.unstaged?' (sin preparar)':''}`).join('\n');
  const maxChars=28000,header=`Rama: ${status.branch}\nArchivos cambiados (${changes.length}):\n${manifest}\n\nDiff compacto, separado por archivo (solo líneas modificadas):\n`;
  const budgetPerFile=Math.max(0,Math.floor((maxChars-header.length-500)/changes.length)-70);
  const details=changes.map(change=>{
    let detail='';
    if(change.kind==='untracked'){
      const absolute=path.resolve(root,change.path),relative=path.relative(root,absolute);
      if(!relative.startsWith('..')&&!path.isAbsolute(relative))try{
        const stat=fs.lstatSync(absolute);
        if(stat.isSymbolicLink())detail=`Enlace simbólico a: ${fs.readlinkSync(absolute)}`;
        else if(!stat.isFile()||stat.size>12000)detail='[Contenido omitido: archivo binario o mayor a 12 KB]';
        else {const data=fs.readFileSync(absolute);detail=data.includes(0)?'[Contenido binario omitido]':data.toString('utf8');}
      }catch{detail='[No se pudo leer el contenido del archivo]';}
    }else{
      detail=[change.staged?stagedPatches.get(change.path):'',change.unstaged?workingPatches.get(change.path):''].filter(Boolean).join('\n');
    }
    const label=`\n### ${change.path}\n`;
    return label+(detail?detail.slice(0,budgetPerFile):'[Sin diff textual disponible]')+(detail.length>budgetPerFile?'\n[Detalle de este archivo resumido por límite de contexto]':'');
  });
  const summary=(header+details.join('\n')).slice(0,maxChars);
  return {root,branch:status.branch,files:changes.map(change=>({path:change.path,kind:change.kind,staged:change.staged,unstaged:change.unstaged})),diff:summary};
}

async function readGitDiff(projectPath, filePath) {
  const root = await repositoryRoot(projectPath);
  if (!root) throw new Error('Este proyecto todavía no tiene un repositorio Git.');
  const status = await readGitStatus(root);
  const change = status.changes.find(item => item.path === filePath);
  if (!change) throw new Error('El archivo ya no tiene cambios. Actualiza la lista.');
  const [working, staged] = await Promise.all([
    change.unstaged ? git(root, ['diff', '--no-ext-diff', '--no-color', '--', filePath]).catch(error => { throw new Error(String(error.stderr || error.message)); }) : Promise.resolve(''),
    change.staged ? git(root, ['diff', '--cached', '--no-ext-diff', '--no-color', '--', filePath]).catch(error => { throw new Error(String(error.stderr || error.message)); }) : Promise.resolve(''),
  ]);
  return { path: filePath, working, staged, untracked: change.kind === 'untracked' };
}

module.exports = { readGitStatus, runGitAction, readGitDiff, readGitChangeSummary, withGitChildTracker };
