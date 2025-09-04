const $=(s,r=document)=>r.querySelector(s); const $$=(s,r=document)=>[...r.querySelectorAll(s)];
const socket = io();
let S={ limit:25, offset:0, estado:'', q:'' };

async function loadResumen(){
  const r = await (await fetch('/api/resumen')).json();
  $('#pb-ocupacion').style.width=r.porcentaje+'%';
  $('#pb-ocupacion').textContent=r.porcentaje+'%';
  $('#lbl-ocupacion').textContent=`${r.porcentaje}% (${r.ocupadas}/${r.total})`;
}

function pill(estado){ return estado==='ocupada' ? '🔴 Ocupada' : '🟢 Libre'; }

async function loadLista(append=false){
  const params = new URLSearchParams({ limit:S.limit, offset:S.offset, estado:S.estado, q:S.q });
  const res = await fetch('/api/habitaciones?'+params.toString());
  const data = await res.json();
  const html = data.items.map(it=>`
    <div class="vitem" data-idh="${it.id}" data-idp="${it.id_piso}">
      <div class="vitem-head">
        <div>
          <div class="vitem-title">Hab. ${it.numero} · ${pill(it.estado)}</div>
          <div class="vitem-sub">${it.direccion}</div>
          <div class="vitem-sub">Inquilino: ${it.inquilino || '—'}</div>
        </div>
        <div class="btn-group vitem-actions">
          <button class="btn btn-outline-info btn-sm" data-ficha>Ficha</button>
          ${it.estado==='ocupada'
            ? '<button class="btn btn-success btn-sm" data-liberar>Liberar</button>'
            : '<button class="btn btn-warning btn-sm" data-ocupar>Ocupar</button>'}
        </div>
      </div>
    </div>`).join('');
  if(!append) $('#lista').innerHTML = html; else $('#lista').insertAdjacentHTML('beforeend', html);
  $('#btn-mas').disabled = !(data.has_more);

  // handlers
  $$('#lista [data-ficha]').forEach(b=>b.onclick=()=>ficha(b.closest('.vitem').dataset.idh));
  $$('#lista [data-ocupar]').forEach(b=>b.onclick=()=>cambiarEstado(b.closest('.vitem').dataset.idh,'ocupada'));
  $$('#lista [data-liberar]').forEach(b=>b.onclick=()=>cambiarEstado(b.closest('.vitem').dataset.idh,'libre'));
}

async function cambiarEstado(idh, nuevo){
  const url = nuevo==='libre'?'/api/liberar':'/api/ocupar';
  await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id_habitacion:idh})});
  // refresca solo
}

async function ficha(idh){
  const cont = $('#fichaContenido'); cont.textContent='Cargando…';
  const d = await (await fetch(`/api/habitacion/${idh}/inquilino`)).json();
  cont.innerHTML = !d.existe ? `<div class="alert alert-success">${d.mensaje}</div>` : `
    <div class="mb-2"><strong>Inquilino:</strong> ${d.nombre} ${d.apellido}</div>
    <div class="mb-2"><strong>Documento:</strong> ${d.documento}</div>
    <div class="mb-2"><strong>Inicio contrato:</strong> ${d.fecha_inicio}</div>
    <div class="mb-2"><strong>Fecha firma:</strong> ${d.fecha_firma}</div>`;
  new bootstrap.Modal($('#modalFicha')).show();
}

// UI
$('#btn-buscar').onclick=()=>{ S.q=$('#q').value.trim(); S.offset=0; loadLista(); };
$('#q').addEventListener('keydown',e=>{ if(e.key==='Enter'){ $('#btn-buscar').click(); }});
$$('.btn-filter').forEach(b=>b.onclick=()=>{ $$('.btn-filter').forEach(x=>x.classList.remove('active')); b.classList.add('active'); S.estado=b.dataset.estado; S.offset=0; loadLista(); });
$('#btn-mas').onclick=()=>{ S.offset+=S.limit; loadLista(true); };

// sockets: refresco simple
socket.on('resumen_actualizado', ()=>{ loadResumen(); });
socket.on('mapa_actualizado', ()=>{ S.offset=0; loadLista(); });
socket.on('habitacion_actualizada', ()=>{ S.offset=0; loadLista(); });

// inicio
loadResumen();
loadLista();