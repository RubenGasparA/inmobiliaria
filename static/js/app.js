let offset = 0, limit = 12, total = 0;

async function cargarResumen(){
  const r = await (await fetch('/api/resumen')).json();
  document.getElementById('pb-ocupacion').style.width = r.porcentaje+'%';
  document.getElementById('pb-ocupacion').textContent = r.porcentaje+'%';
  document.getElementById('lbl-ocupacion').textContent = `${r.porcentaje}% (${r.ocupadas}/${r.total})`;
}

async function cargarHabitaciones(){
  const q = document.getElementById('buscar').value.trim();
  const params = new URLSearchParams({limit, offset, q});
  const data = await (await fetch('/api/habitaciones?'+params)).json();
  total = data.total;
  const cont = document.getElementById('lista-habitaciones');
  cont.innerHTML = data.items.map(h => `
    <div class="col-md-4">
      <div class="card">
        <div class="card-body">
          <h5>${h.direccion} - Hab ${h.numero}</h5>
          <p>Estado: ${h.estado==='ocupada' ? '🔴 Ocupada' : '🟢 Libre'}</p>
          <p>Inquilino: ${h.inquilino || '<em>Sin asignar</em>'}</p>
          <button class="btn btn-info btn-sm" onclick="verFicha(${h.id})">Ver ficha</button>
          ${h.estado==='ocupada' ?
            `<button class="btn btn-success btn-sm" onclick="cambiarEstado(${h.id}, 'libre')">Marcar libre</button>` :
            `<button class="btn btn-warning btn-sm" onclick="cambiarEstado(${h.id}, 'ocupada')">Marcar ocupada</button>`}
        </div>
      </div>
    </div>
  `).join('');
}

async function cambiarEstado(id, estado){
  const url = estado==='libre' ? '/api/liberar' : '/api/ocupar';
  await fetch(url, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({id_habitacion:id})});
  cargarHabitaciones();
  cargarResumen();
}

async function verFicha(id){
  const cont = document.getElementById('fichaContenido');
  cont.innerHTML = 'Cargando...';
  const data = await (await fetch(`/api/habitacion/${id}/inquilino`)).json();
  cont.innerHTML = data.existe ?
    `<p><strong>${data.nombre} ${data.apellido}</strong></p><p>${data.documento}</p>` :
    `<p>${data.mensaje}</p>`;
  new bootstrap.Modal(document.getElementById('modalFicha')).show();
}

document.getElementById('buscar').addEventListener('input', ()=>{offset=0; cargarHabitaciones();});
document.getElementById('prev').addEventListener('click', ()=>{ if(offset>0){ offset-=limit; cargarHabitaciones(); }});
document.getElementById('next').addEventListener('click', ()=>{ if(offset+limit<total){ offset+=limit; cargarHabitaciones(); }});

cargarResumen();
cargarHabitaciones();