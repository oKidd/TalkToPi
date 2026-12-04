import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import json from 'highlight.js/lib/languages/json';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import bash from 'highlight.js/lib/languages/bash';
import yaml from 'highlight.js/lib/languages/yaml';
import ini from 'highlight.js/lib/languages/ini';
import { ChevronDown, ChevronRight, File, FilePlus2, Folder, FolderOpen, ImagePlus, RefreshCw, Save, X } from 'lucide-react';

type Entry={name:string;path:string;directory:boolean;size:number};
type Tab={path:string;content:string;saved:string;kind?:'text'|'image';preview?:string};
type Props={chatId?:string;project?:string};
hljs.registerLanguage('javascript',javascript);hljs.registerLanguage('typescript',typescript);hljs.registerLanguage('json',json);hljs.registerLanguage('xml',xml);hljs.registerLanguage('css',css);hljs.registerLanguage('bash',bash);hljs.registerLanguage('yaml',yaml);hljs.registerLanguage('ini',ini);
const invoke=(action:string,data:unknown)=>window.talk.invoke(action,data);
const languageFor=(path:string)=>{const filename=path.split('/').pop()?.toLowerCase()||'';if(filename.startsWith('.env'))return 'ini';const ext=filename.split('.').pop();return ({js:'javascript',jsx:'javascript',mjs:'javascript',cjs:'javascript',ts:'typescript',tsx:'typescript',json:'json',html:'xml',htm:'xml',xml:'xml',svg:'xml',css:'css',scss:'css',sh:'bash',bash:'bash',yml:'yaml',yaml:'yaml',env:'ini',toml:'ini',ini:'ini'} as Record<string,string>)[ext||'']||'';};
const basename=(path:string)=>path.split('/').pop()||path;
const imageFile=(path:string)=>/\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(path);
const escapeHtml=(value:string)=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

export default function FilesWorkspace({chatId,project}:Props){
  const [tree,setTree]=useState<Record<string,Entry[]>>({});
  const [expanded,setExpanded]=useState<Record<string,boolean>>({});
  const [tabs,setTabs]=useState<Tab[]>([]);
  const [active,setActive]=useState('');
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [dropTarget,setDropTarget]=useState('');
  const picker=useRef<HTMLInputElement>(null);
  const codePreview=useRef<HTMLPreElement>(null);
  const current=tabs.find(tab=>tab.path===active);
  const highlightedMarkup=current&&current.kind!=='image'?(()=>{const language=languageFor(current.path);return language&&current.content.length<250_000?hljs.highlight(current.content,{language,ignoreIllegals:true}).value:escapeHtml(current.content);})():'';
  const dirtyCount=tabs.filter(tab=>tab.kind!=='image'&&tab.content!==tab.saved).length;
  const refresh=useCallback(async(path='')=>{
    if(!chatId||!project){setTree({});return;}
    try{const entries=await invoke('projectFilesList',{id:chatId,path}) as Entry[];setTree(old=>({...old,[path]:entries}));setError('');}
    catch(e){setError(String(e));}
  },[chatId,project]);
  useEffect(()=>{setTree({});setExpanded({});void refresh('');},[chatId,project,refresh]);
  const openFile=async(path:string)=>{
    const existing=tabs.find(tab=>tab.path===path);if(existing){setActive(path);return;}
    setLoading(true);setError('');try{if(imageFile(path)){const preview=await invoke('projectImageRead',{id:chatId,path}) as string;setTabs(old=>[...old,{path,content:'',saved:'',kind:'image',preview}]);}else{const content=await invoke('projectFileRead',{id:chatId,path}) as string;setTabs(old=>[...old,{path,content,saved:content,kind:'text'}]);}setActive(path);}catch(e){setError(String(e));}finally{setLoading(false);}
  };
  const save=async(tab=current)=>{if(!tab||!chatId||tab.kind==='image')return;setLoading(true);try{await invoke('projectFileWrite',{id:chatId,path:tab.path,content:tab.content});setTabs(old=>old.map(item=>item.path===tab.path?{...item,saved:item.content}:item));await refresh(tab.path.includes('/')?tab.path.slice(0,tab.path.lastIndexOf('/')):'');setError('');}catch(e){setError(String(e));}finally{setLoading(false);}};
  useEffect(()=>{const onKey=(event:KeyboardEvent)=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'&&current&&current.kind!=='image'){event.preventDefault();void save();}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);});
  const createFile=async()=>{if(!chatId||!project)return;const name=window.prompt('Nombre del archivo (por ejemplo, .env):');if(!name?.trim())return;const path=name.trim().replace(/\\/g,'/').replace(/^\/+/, '');try{await invoke('projectFileWrite',{id:chatId,path,content:''});await refresh('');await openFile(path);}catch(e){setError(String(e));}};
  const importFiles=async(files:FileList|null,folder:string)=>{if(!files?.length||!chatId)return;setLoading(true);try{const payload=await Promise.all(Array.from(files).map(async file=>({name:file.name,data:await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file);})})));await invoke('projectFileImport',{id:chatId,path:folder,files:payload});await refresh(folder);setError('');}catch(e){setError(String(e));}finally{setLoading(false);if(picker.current)picker.current.value='';}};
  const toggleFolder=async(path:string)=>{const next=!expanded[path];setExpanded(old=>({...old,[path]:next}));if(next&&!tree[path])await refresh(path);};
  const renderEntries=(parent:string,depth=0)=>(tree[parent]||[]).map(entry=><div key={entry.path}>
    <button type="button" className={`file-tree-item ${entry.directory?'is-folder':''} ${active===entry.path?'active':''}`} style={{'--depth':depth} as React.CSSProperties} onClick={()=>entry.directory?void toggleFolder(entry.path):void openFile(entry.path)} onDragOver={event=>{if(entry.directory){event.preventDefault();setDropTarget(entry.path);}}} onDragLeave={()=>setDropTarget('')} onDrop={event=>{if(!entry.directory)return;event.preventDefault();setDropTarget('');void importFiles(event.dataTransfer.files,entry.path);}}>
      {entry.directory?(expanded[entry.path]?<ChevronDown size={13}/>:<ChevronRight size={13}/>):<span className="file-tree-spacer"/>}{entry.directory?(expanded[entry.path]?<FolderOpen size={14}/>:<Folder size={14}/>):<File size={14}/>}<span>{entry.name}</span>
    </button>
    {entry.directory&&expanded[entry.path]&&<div className={dropTarget===entry.path?'file-tree-drop':''}>{tree[entry.path]?renderEntries(entry.path,depth+1):<button className="file-tree-loading" onClick={()=>void refresh(entry.path)}>Cargar contenido…</button>}</div>}
  </div>);
  if(!project)return <div className="files-empty"><Folder size={22}/><strong>Sin proyecto asignado</strong><span>Asigna una carpeta al agente para explorar sus archivos.</span></div>;
  const editorHost=document.getElementById('files-editor-host');
  return <div className="files-workspace">
    <aside className="files-explorer"><header className="files-explorer-heading"><strong>EXPLORADOR</strong><span><button type="button" title="Nuevo archivo" aria-label="Nuevo archivo" onClick={()=>void createFile()}><FilePlus2 size={15}/></button><button type="button" title="Actualizar" aria-label="Actualizar" onClick={()=>void refresh('')}><RefreshCw size={14}/></button><button type="button" title="Añadir imágenes" aria-label="Añadir imágenes" onClick={()=>picker.current?.click()}><ImagePlus size={15}/></button></span></header><div className="files-project-name" title={project}><FolderOpen size={14}/><strong>{basename(project.replace(/[\\/]$/,''))}</strong></div><div className="files-tree" onDragOver={event=>{event.preventDefault();setDropTarget('');}} onDrop={event=>{event.preventDefault();void importFiles(event.dataTransfer.files,'');}}>{renderEntries('')}</div><input ref={picker} type="file" accept="image/*" multiple hidden onChange={event=>void importFiles(event.currentTarget.files,'')}/></aside>
    {editorHost&&createPortal(<section className="files-editor"><div className="files-tabs">{tabs.map(tab=><div className={`files-tab ${tab.path===active?'active':''}`} key={tab.path}><button type="button" onClick={()=>setActive(tab.path)}>{tab.kind!=='image'&&tab.content!==tab.saved&&<i/>}{basename(tab.path)}</button><button type="button" aria-label={`Cerrar ${basename(tab.path)}`} onClick={()=>{setTabs(old=>old.filter(item=>item.path!==tab.path));if(active===tab.path)setActive(tabs.find(item=>item.path!==tab.path)?.path||'');}}><X size={13}/></button></div>)}{current&&current.kind!=='image'&&<button className="files-save" type="button" disabled={current.content===current.saved||loading} onClick={()=>void save()} title="Guardar (Ctrl+S)" aria-label="Guardar"><Save size={15}/></button>}</div>{error&&<div className="files-error" role="alert">{error}<button onClick={()=>setError('')} aria-label="Cerrar"><X size={13}/></button></div>}{current?<div className="files-editor-body">{current.kind==='image'?<div className="files-image-preview"><img src={current.preview} alt={basename(current.path)}/><span>{current.path}</span></div>:<><div className="files-editor-path">{current.path}</div><div className="files-code-editor"><pre ref={codePreview} aria-hidden="true" className="files-code-highlight" dangerouslySetInnerHTML={{__html:highlightedMarkup+'\n'}}/><textarea spellCheck={false} autoCapitalize="off" autoCorrect="off" value={current.content} onChange={event=>setTabs(old=>old.map(item=>item.path===active?{...item,content:event.target.value}:item))} onScroll={event=>{if(codePreview.current){codePreview.current.scrollTop=event.currentTarget.scrollTop;codePreview.current.scrollLeft=event.currentTarget.scrollLeft;}}} aria-label={`Editor de ${current.path}`}/></div><div className="files-status"><span>{loading?'Guardando…':current.content===current.saved?'Guardado':'Cambios sin guardar'}</span><span>{current.content.split('\n').length} líneas · UTF-8</span></div></>}</div>:<div className="files-editor-placeholder"><File size={28}/><strong>Selecciona un archivo para editarlo</strong><span>Arrastra imágenes a una carpeta para copiarlas al proyecto.</span>{dirtyCount>0&&<small>{dirtyCount} archivo(s) con cambios sin guardar</small>}</div>}</section>,editorHost)}
  </div>;
}
