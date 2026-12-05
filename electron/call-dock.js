const rows=document.getElementById('rows'),more=document.getElementById('more');
const icons={voice:'<path d="M2 10v4m4-7v10m4-14v18m4-15v12m4-8v4"/>',mic:'<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-4 0h8"/>',muted:'<path d="M2 2l20 20M9 9v3a3 3 0 0 0 5.12 2.12M15 9V5a3 3 0 0 0-5.83-.91M5 10v2a7 7 0 0 0 11.8 5.1M19 10v2m-7 7v3m-4 0h8"/>',work:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9A7 7 0 0 1 17 6l3 6M4 12l3 6a7 7 0 0 0 11.4-3"/>'};
function icon(name){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.8');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.classList.add('row-icon');svg.innerHTML=icons[name];return svg;}
function avatar(person){const node=document.createElement('span');node.className='avatar';node.style.backgroundColor=/^#[0-9a-f]{6}$/i.test(person.color||'')?person.color:'#7254c8';const photo=String(person.photo||'');if(/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(photo)){const img=document.createElement('img');img.src=photo;img.alt='';node.append(img);}else node.textContent=(person.name||'?').trim().charAt(0).toUpperCase()||'?';return node;}
function addRow(person,iconName,text,kind=''){const row=document.createElement('div');row.className=`row ${kind}`;row.append(avatar(person),icon(iconName));const label=document.createElement('span');label.textContent=text;row.append(label);rows.append(row);}
function update(data){if(!data||!data.connected)return;rows.replaceChildren();more.hidden=true;
  if(data.speaker)addRow(data.speaker,'voice',`${data.speaker.name} está hablando`);
  const self=data.self||{name:'Tú',color:'#7254c8'};let micText,micKind='';
  if(data.muted){micText='Micrófono silenciado';micKind='paused';}
  else if(data.micPaused){micText=data.speaker?`En pausa · habla ${data.speaker.name}`:'En pausa · agente trabajando';micKind='paused';}
  else if(Number(data.level)>.008){micText='Te estoy escuchando';micKind='active';}
  else{micText='Escuchando';}
  addRow(self,data.muted?'muted':'mic',micText,micKind);
  const active=Array.isArray(data.working)?data.working:[];
  active.slice(0,1).forEach(agent=>addRow(agent,'work',`${agent.name} · ${agent.activity&&agent.activity!=='Listo'?agent.activity:'Trabajando'}`,'working'));
  if(active.length>1){more.textContent=`+${active.length-1} más trabajando`;more.hidden=false;}
}
window.talk?.on('call-dock:update',update);
window.talk?.on('call-dock:visibility',visible=>document.body.classList.toggle('visible',!!visible));
