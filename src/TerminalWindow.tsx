import { ReactNode, useLayoutEffect, useRef } from 'react';
import { Circle, Terminal as TerminalIcon } from 'lucide-react';
import WindowBar from './WindowBar';
import CustomScrollbars from './CustomScrollbars';

export type TerminalLogEntry={id:string;time:number;stream:'stdout'|'stderr'|'system'|'activity'|'output'|'error';text:string};
type Props={title:string;subtitle:string;running:boolean;statusLabel:string;logs:TerminalLogEntry[];actions?:ReactNode;error?:string};
export default function TerminalWindow({title,subtitle,running,statusLabel,logs,actions,error}:Props){
  const output=useRef<HTMLDivElement|null>(null),followOutput=useRef(true);
  useLayoutEffect(()=>{if(followOutput.current&&output.current)output.current.scrollTop=output.current.scrollHeight;},[logs]);
  const visibleLogs=logs.slice(-1500);
  return <><main className="app-shell project-terminal-app"><WindowBar title={title}/><section className="project-terminal"><header className="project-terminal-heading"><div className="project-terminal-heading-icon"><TerminalIcon size={16}/></div><div className="project-terminal-heading-copy"><strong title={subtitle}>{title}</strong><small title={subtitle}>{subtitle}</small></div><span className={`project-terminal-status ${running?'active':''}`}><Circle size={7} fill="currentColor"/>{statusLabel}</span>{actions}</header><div ref={output} className="project-terminal-output" onScroll={event=>{const element=event.currentTarget;followOutput.current=element.scrollHeight-element.scrollTop-element.clientHeight<36;}} role="log" aria-label={`Registro de ${title}`} aria-live="off">{visibleLogs.length?visibleLogs.map(entry=><pre className={`project-terminal-log ${entry.stream}`} key={entry.id}><time>{new Date(entry.time).toLocaleTimeString('es',{hour:'2-digit',minute:'2-digit',second:'2-digit'})}</time><span>{entry.text}</span></pre>):<div className="project-terminal-empty">Esperando actividad…</div>}</div>{error&&<div className="project-terminal-error" role="alert">{error}</div>}</section></main><CustomScrollbars/></>;
}
