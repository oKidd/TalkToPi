import path from 'node:path';
import fs from 'node:fs';

const riskyCommands = [
  /\b(?:rm|rmdir|del|erase|format|diskpart)\b/i,
  /\b(?:remove-item|clear-item|stop-computer|restart-computer|shutdown)\b/i,
  /\b(?:sudo|runas)\b/i,
  /\breg(?:\.exe)?\s+(?:delete|add)\b/i,
  /\bgit\s+(?:reset\s+--hard|clean\s+-[^\n]*f)/i,
  /\b(?:curl|wget|invoke-webrequest)\b[^\n]*(?:\||;|&&)\s*(?:iex|bash|sh|python|node)\b/i,
  /\b(?:start-process\b[^\n]*-verb\s+runas|set-executionpolicy)\b/i,
];

function outsideProject(target, cwd) {
  if (typeof target !== 'string' || !target.trim()) return false;
  const project = path.resolve(cwd || process.cwd());
  const absolute = path.resolve(project, target);
  const relative = path.relative(project, absolute);
  return relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
}

function alwaysAllowSensitiveActions() {
  const settingsPath=process.env.TALKTOPI_APP_SETTINGS_FILE;
  if(!settingsPath)return false;
  try{return JSON.parse(fs.readFileSync(settingsPath,'utf8')).allowSensitiveActionsAlways===true;}catch{return false;}
}

export default function registerPermissionGate(pi) {
  pi.on('tool_call', async (event, ctx) => {
    let title = '';
    let details = '';
    if (event.toolName === 'bash') {
      const command = String(event.input?.command || '');
      if (riskyCommands.some(pattern => pattern.test(command))) {
        title = '¿Permitir esta acción de terminal?';
        details = command;
      }
    } else if (['write', 'edit'].includes(event.toolName)) {
      const target = String(event.input?.path || event.input?.filePath || '');
      if (outsideProject(target, ctx.cwd)) {
        title = '¿Permitir modificar un archivo fuera del proyecto?';
        details = path.resolve(ctx.cwd || process.cwd(), target);
      }
    }
    if (!title) return undefined;
    if (alwaysAllowSensitiveActions()) return undefined;
    if (!ctx.hasUI) return { block: true, reason: 'Acción sensible bloqueada porque no hay interfaz para pedir autorización.' };
    const confirmed = await ctx.ui.confirm(title, `${event.toolName}\n\n${details}`);
    return confirmed ? undefined : { block: true, reason: 'Acción rechazada por el usuario.' };
  });
}
