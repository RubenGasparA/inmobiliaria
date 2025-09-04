// ===== app-ficha-locks.js =====
// Ficha de habitación, contratos (crear/liberar/prorrogar), locks, sockets, sidebar bloqueos y mapa

(function(){
  const S = window.state;

  // --- Utilidades auxiliares ---
  function daysUntil(dateStr){
    if (!dateStr) return null;
    const t = new Date(); t.setHours(0,0,0,0);
    const d = new Date(dateStr); d.setHours(0,0,0,0);
    return Math.round((d - t) / (1000*60*60*24));
  }

  // --- Ficha ---
  window.verFicha = async function(id_habitacion, opciones = {}){
    S.habitacionSeleccionada = id_habitacion;
    const modal = new bootstrap.Modal($('#modalFicha'));
    modal.show();
    await cargarEstadoHabitacion(id_habitacion, opciones);
  };

  window.cargarEstadoHabitacion = async function(id_habitacion, { forzarModo } = {}){
    const estadoDiv   = $('#estadoActual');
    const formulario  = $('#formularioContrato');
    const btnFinalizar= $('#btn-finalizar-contrato');
    const historialDiv= $('#historial-contratos');

    estadoDiv.innerHTML = `<div class="text-center"><div class="spinner-border" role="status"></div><div>Cargando información...</div></div>`;
    historialDiv.innerHTML = '';

    try{
      // Inquilino + piso
      const r1 = await fetch(`/api/habitacion/${id_habitacion}/inquilino`);
      if (!r1.ok) throw new Error(`HTTP ${r1.status}`);
      const data = await r1.json();
      const piso = data.id_piso;
      if (piso && String(piso) !== String(S.pisoFichaActual)){
        if (S.pisoFichaActual) socket.emit('leave_piso', { id_piso: String(S.pisoFichaActual) });
        socket.emit('join_piso', { id_piso: String(piso) });
        S.pisoFichaActual = String(piso);
      }

      const habitacion = encontrarHabitacionEnCache(id_habitacion);
      const numeroHab  = habitacion?.numero || id_habitacion;
      const direccion  = habitacion?.direccion || 'Dirección no disponible';
      $('#modalTitle').textContent = `Habitación ${numeroHab} - ${direccion}`;

      // Historial contratos
      const r2 = await fetch(`/api/habitacion/${id_habitacion}/contratos`);
      if (!r2.ok) throw new Error(`HTTP ${r2.status}`);
      const contratosHist = await r2.json();
      pintarHistorialContratos(historialDiv, contratosHist);

      // tras obtener `contratosHist` y `data`:
const hoy = new Date(); hoy.setHours(0,0,0,0);
const contratoActivo = Array.isArray(contratosHist) && contratosHist.some(c => c.activo);
const ultimo = Array.isArray(contratosHist) && contratosHist.length ? contratosHist[0] : null;
const caducado = !!(ultimo && ultimo.fecha_fin && new Date(ultimo.fecha_fin) < hoy);

// ✅ Ocupada si: API dice ocupada, o hay contrato activo, o el último está caducado
const ocupada = (data.existe === true) || contratoActivo || caducado;

if (forzarModo === 'ocupar'){ pintarHabitacionLibre(estadoDiv, formulario, btnFinalizar); configurarFormulario(); return; }
if (forzarModo === 'liberar'){ await pintarHabitacionOcupada(estadoDiv, formulario, btnFinalizar, id_habitacion, contratosHist, data); return; }
if (ocupada){ await pintarHabitacionOcupada(estadoDiv, formulario, btnFinalizar, id_habitacion, contratosHist, data); }
else { pintarHabitacionLibre(estadoDiv, formulario, btnFinalizar); configurarFormulario(); }

    }catch(err){
      estadoDiv.innerHTML = '<div class="alert alert-danger">Error cargando información de la habitación</div>';
    }
  };

  function pintarHabitacionLibre(estadoDiv, formulario, btnFinalizar){
    estadoDiv.innerHTML = `
      <div class="text-center mb-3">
        <div class="display-1 text-success">🟢</div>
        <h4 class="text-success">Libre</h4>
        <p class="text-muted">Disponible para alquilar</p>
      </div>`;
    formulario.classList.remove('d-none');
    btnFinalizar.classList.add('d-none');
    configurarFormulario();
    const f = $('#fecha-inicio'); if (f) f.value = new Date().toISOString().split('T')[0];
  }

  async function pintarHabitacionOcupada(estadoDiv, formulario, btnFinalizar, id_habitacion, contratosHist, dataInq){
    const contratoActivo = Array.isArray(contratosHist) ? (contratosHist.find(c=>c.activo) || contratosHist[0] || null) : null;
    const nom=(dataInq?.nombre||'').trim(); const ape=(dataInq?.apellido||'').trim(); const doc=(dataInq?.documento||'').trim();
    const fechaFinActual = contratoActivo?.fecha_fin || '';
    const diasRestantes  = fechaFinActual ? daysUntil(fechaFinActual) : null;
    const caducado = (typeof diasRestantes === 'number' && diasRestantes < 0);

    estadoDiv.innerHTML = `
      <div class="text-center mb-3">
        <div class="display-1 ${caducado ? 'text-warning' : 'text-danger'}">${caducado ? '🟡' : '🔴'}</div>
        <h4 class="${caducado ? 'text-warning' : 'text-danger'}">${caducado ? 'Contrato caducado' : 'Ocupada'}</h4>
      </div>
      <div class="card">
        <div class="card-header"><strong>Contrato actual</strong></div>
        <div class="card-body">
          <div class="row g-3">
            <div class="col-md-6">
              <h5 class="mb-1">${escapeHtml(nom)} ${escapeHtml(ape)}</h5>
              <p class="text-muted mb-1">${escapeHtml(doc)}</p>
            </div>
            <div class="col-md-6">
              <small class="text-muted d-block"><strong>Inicio:</strong> ${dataInq?.fecha_inicio || 'No registrado'}</small>
              <div class="mt-2">
                <small class="${caducado ? 'text-danger' : 'text-muted'} d-block mb-1"><strong>Fecha fin</strong></small>
                <div class="input-group input-group-sm">
                  <input type="date" class="form-control" id="nueva-fecha-fin" value="${fechaFinActual}">
                  ${contratoActivo ? `<button class="btn btn-primary" type="button" id="btn-guardar-fecha-fin" data-idc="${contratoActivo.id_contrato}" data-idh="${id_habitacion}">Guardar</button>` : ``}
                </div>
                <div class="form-text">Deja vacío para duración indefinida (no guardará cambios).</div>
              </div>
            </div>
          </div>
        </div>
      </div>`;
    formulario.classList.add('d-none');
    btnFinalizar.classList.remove('d-none');
    btnFinalizar.textContent = caducado ? 'Finalizar contrato caducado' : 'Liberar habitación';
    btnFinalizar.className = caducado ? 'btn btn-warning' : 'btn btn-danger';

    const btnGuardar = document.getElementById('btn-guardar-fecha-fin');
    if (btnGuardar){
      btnGuardar.addEventListener('click', async ()=>{
        if (!ensureAuth('crear contratos')) return;
        const idc = btnGuardar.getAttribute('data-idc');
        const idh = btnGuardar.getAttribute('data-idh');
        const nueva = document.getElementById('nueva-fecha-fin').value.trim();
        if (!nueva) return notify('warning','Introduce una fecha (YYYY-MM-DD).');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(nueva)) return notify('warning','Formato inválido. Usa YYYY-MM-DD.');

        // Validaciones básicas frente a hoy y a fecha actual
        const hoy = new Date(); hoy.setHours(0,0,0,0);
        const nv  = new Date(nueva); nv.setHours(0,0,0,0);
        if (isNaN(nv.getTime())) return notify('warning','Fecha inválida.');
        if (nv < hoy) return notify('warning','La fecha no puede ser pasada.');
        if (fechaFinActual){
          const act = new Date(fechaFinActual); act.setHours(0,0,0,0);
          if (nv < act) return notify('warning','No puede ser menor que la actual.');
        }

        try{
          btnGuardar.disabled = true; btnGuardar.textContent = 'Guardando...';
          const r = await fetch(`/api/contratos/${idc}/prorrogar`, {
            method:'PUT', headers:{'Content-Type':'application/json'},
            body: JSON.stringify({ fecha_fin: nueva })
          });
          const j = await r.json();
          if (!r.ok || !j.success){
            const mapa = { missing_fecha_fin:'Falta la fecha.', bad_format:'Formato inválido.', fecha_pasada:'Fecha pasada.', fecha_menor_que_actual:'Menor que la actual.', contrato_not_found:'Contrato no encontrado.', database_error:'Error de base de datos.' };
            return notify('danger','No se pudo guardar: ' + (mapa[j.error] || 'Error'));
          }
          notify('success','Fecha fin actualizada a ' + j.fecha_fin + '.');
          await cargarProximos(30);
          await cargarCaducados();
          await refreshOpenPisos();
          await cargarEstadoHabitacion(idh, {});
        }catch(e){
          notify('danger','Error de conexión.');
        }finally{
          btnGuardar.disabled = false; btnGuardar.textContent = 'Guardar';
        }
      });
    }
  }

  function pintarHistorialContratos(container, contratos){
    if (!Array.isArray(contratos) || contratos.length === 0){
      container.innerHTML = `<div class="alert alert-light border">Sin contratos previos para esta habitación.</div>`;
      return;
    }
    const items = contratos.map(c => `
      <li class="list-group-item d-flex justify-content-between align-items-center">
        <div>
          <strong>${escapeHtml(c.inquilino.nombre)} ${escapeHtml(c.inquilino.apellido)}</strong>
          <div class="small text-muted">Inicio: ${c.fecha_inicio} · ${c.fecha_fin ? `Fin: ${c.fecha_fin}` : 'Indefinido'}</div>
        </div>
        ${c.activo ? '<span class="badge text-bg-success">ACTIVO</span>' : '<span class="badge text-bg-secondary">Finalizado</span>'}
      </li>`).join('');
    container.innerHTML = `<div class="mt-4"><h6 class="mb-2">Historial de contratos</h6><ul class="list-group">${items}</ul></div>`;
  }

  window.configurarFormulario = function(){
    const formWrap = $('#formularioContrato');
    formWrap.innerHTML = `
      <div class="alert alert-primary">
        <h6 class="mb-2">Crear nuevo contrato</h6>
        <p class="mb-0 small">Rellena los datos del inquilino:</p>
      </div>
      <form id="form-contrato">
        <div class="mb-3">
          <label class="form-label">DNI/NIE/Pasaporte *</label>
          <input type="text" class="form-control form-control-lg" id="documento" required placeholder="Ej: 12345678A" maxlength="15">
          <div class="form-text">Al escribir se buscará si ya existe</div>
        </div>
        <div class="alert alert-success d-none" id="inquilino-encontrado"><strong>¡Inquilino encontrado!</strong> Se han rellenado los datos automáticamente</div>
        <div class="mb-3">
          <label class="form-label">Nombre completo *</label>
          <input type="text" class="form-control form-control-lg" id="nombre" required placeholder="Nombre y apellidos">
        </div>
        <div class="mb-3">
          <label class="form-label">Teléfono</label>
          <input type="tel" class="form-control form-control-lg" id="telefono" placeholder="Número de contacto">
        </div>
        <div class="mb-3">
          <label class="form-label">Fecha de entrada *</label>
          <input type="date" class="form-control form-control-lg" id="fecha-inicio" required>
        </div>
        <div class="mb-3">
          <label class="form-label">Fecha fin (opcional)</label>
          <input type="date" class="form-control form-control-lg" id="fecha-fin">
        </div>
        <div class="d-grid">
          <button type="submit" class="btn btn-success btn-lg" id="btn-crear-contrato">Crear contrato</button>
        </div>
      </form>`;
    $('#fecha-inicio').value = new Date().toISOString().split('T')[0];

    let timeout;
    $('#documento').addEventListener('input', (e)=>{
      clearTimeout(timeout);
      const doc = e.target.value.trim();
      if (doc.length >= 8) timeout = setTimeout(()=> buscarInquilino(doc), 500);
      else $('#inquilino-encontrado').classList.add('d-none');
    });

    $('#form-contrato').addEventListener('submit', crearContratoSimple);

    const isLectura = S.currentUser && String(S.currentUser.rol).toLowerCase() === 'lectura';
    if (isLectura) $('#btn-crear-contrato').disabled = true;

    formWrap.classList.remove('d-none');
  };

  async function buscarInquilino(documento){
    try{
      const r = await fetch(`/api/inquilinos/buscar/${encodeURIComponent(documento)}`);
      const d = await r.json();
      if (d.encontrado){
        $('#nombre').value   = `${d.nombre} ${d.apellido}`;
        $('#telefono').value = d.telefono || '';
        $('#inquilino-encontrado').classList.remove('d-none');
      } else {
        $('#inquilino-encontrado').classList.add('d-none');
      }
    }catch(e){}
  }
  window.buscarInquilino = buscarInquilino;

  window.crearContratoSimple = async function(e){
    e.preventDefault();
    if (!ensureAuth('crear contratos')) return;
    const isLectura = S.currentUser && String(S.currentUser.rol).toLowerCase() === 'lectura';
    if (isLectura) return notify('warning','Tu rol es de lectura.');

    const btn = $('#btn-crear-contrato');
    const documento  = $('#documento').value.trim();
    const nombreFull = $('#nombre').value.trim();
    const telefono   = $('#telefono').value.trim();
    const fechaInicio= $('#fecha-inicio').value;
    const fechaFin   = ($('#fecha-fin')?.value || '').trim();

    if (!documento || !nombreFull || !fechaInicio) return notify('warning','Completa los campos obligatorios.');
    if (documento.length < 8) return notify('warning','Documento demasiado corto.');

    const partes = nombreFull.split(' ');
    const nombre = partes[0];
    const apellidos = partes.slice(1).join(' ') || nombre;

    const datos = {
      id_habitacion: S.habitacionSeleccionada,
      documento: documento.toUpperCase(),
      nombre, apellidos, telefono,
      fecha_inicio: fechaInicio
    };
    if (fechaFin) datos.fecha_fin = fechaFin;

    try{
      btn.textContent = 'Creando...'; btn.disabled = true;
      const r = await fetch('/api/contratos', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify(datos)
      });
      const j = await r.json();
      if (j.success){
        notify('success','Contrato creado correctamente.');
        await loadResumen();
        await cargarProximos(30);
        await cargarCaducados();
        await refreshOpenPisos();
        bootstrap.Modal.getInstance($('#modalFicha')).hide();
      } else {
        const msgs = { habitacion_ocupada:'Esta habitación ya está ocupada', missing_fields:'Faltan campos obligatorios', database_error:'Error en la base de datos' };
        notify('danger', msgs[j.error] || 'Error creando contrato.');
      }
    }catch(e){
      notify('danger','Error de conexión.');
    }finally{
      btn.textContent = 'Crear contrato'; btn.disabled = false;
    }
  };

  // Liberar desde ficha
  document.addEventListener('click', (e)=>{
    if (e.target && e.target.id === 'btn-finalizar-contrato') onFinalizar();
  });

  async function onFinalizar(){
    if (!ensureAuth('liberar habitaciones')) return;
    try{
      const r = await fetch(`/api/habitacion/${S.habitacionSeleccionada}/contratos`);
      const contratos = await r.json();
      const activo = contratos.find(c => c.activo);
      if (!activo) return notify('danger', 'No se encontró contrato activo');

      let msg = `¿Finalizar este contrato?\n\nInquilino: ${activo.inquilino.nombre} ${activo.inquilino.apellido}\nDoc: ${activo.inquilino.documento}\nInicio: ${activo.fecha_inicio}\n`;
      msg += activo.fecha_fin ? `Vencimiento: ${activo.fecha_fin}` : 'Duración: Indefinida';

      if (!(await confirmar(msg, { okText:'Liberar', title:'Finalizar contrato' }))) return;

      const r2 = await fetch(`/api/contratos/${activo.id_contrato}/finalizar`, {
        method:'PUT', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ fecha_fin: new Date().toISOString().split('T')[0] })
      });
      const j2 = await r2.json();
      if (j2.success){
        notify('success','Habitación liberada correctamente.');
        await loadResumen();
        await cargarProximos(30);
        await cargarCaducados();
        await refreshOpenPisos();
        bootstrap.Modal.getInstance($('#modalFicha')).hide();
      } else {
        notify('danger','No se pudo finalizar el contrato.');
      }
    }catch(e){
      notify('danger','Error de conexión.');
    }
  }

  window.encontrarHabitacionEnCache = function(id_habitacion){
    for (const [pid, arr] of S.cacheHab){
      const h = arr.find(x => String(x.id) === String(id_habitacion));
      if (h) return h;
    }
    return null;
  };

  // --- Locks: acciones y modal ---
  document.addEventListener('click', async (e)=>{
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;

    e.preventDefault(); e.stopPropagation();

    const chip = actionEl.closest('.hab-chip'); if (!chip) return;
    const idh = chip.getAttribute('data-idh');
    const idp = chip.getAttribute('data-piso');
    const action = actionEl.getAttribute('data-action');

    if (action === 'ficha')   return window.verFicha(idh);
    if (action === 'ocupar')  return window.verFicha(idh, { forzarModo:'ocupar' });
    if (action === 'liberar') return window.verFicha(idh, { forzarModo:'liberar' });

    if (action === 'lock'){
      if (!ensureAuth('bloquear habitaciones')) return;
      $('#lock-id-hab').value = idh;
      new bootstrap.Modal('#modalBloqueo').show();
      return;
    }
    if (action === 'unlock'){
      if (!ensureAuth('desbloquear')) return;
      await fetch(`/api/lock/habitacion/${idh}`, { method:'DELETE' });
      S.locksMap.delete(String(idh));
      pintarHabitaciones(idp);
      renderMisBloqueos();
      return;
    }
    if (action === 'force-unlock'){
      if (!ensureAuth('forzar desbloqueo')) return;
      if (!(await confirmar('¿Forzar desbloqueo de la habitación?', { okText:'Forzar'}))) return;
      await fetch(`/api/lock/habitacion/${idh}?force=1`, { method:'DELETE' });
      S.locksMap.delete(String(idh));
      pintarHabitaciones(idp);
      renderMisBloqueos();
      return;
    }
  });

  // Confirmar lock desde modal
  document.addEventListener('click', async (e)=>{
    if (!(e.target && e.target.id === 'btn-confirm-lock')) return;
    const idh = document.getElementById('lock-id-hab').value;
    const ttl = parseInt(document.getElementById('lock-ttl').value, 10) || 15;
    try{
      const r = await fetch('/api/lock/habitacion', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ id_habitacion: idh, ttl_min: ttl })
      });
      const j = await r.json();
      if (!r.ok || j.ok === false){
        if (j.error === 'locked' && j.locked_by){
          notify('warning', `Ya está bloqueada por ${j.locked_by.user_name} hasta ${j.locked_by.until}`);
        } else {
          notify('warning','No se pudo bloquear');
        }
        return;
      }
      S.locksMap.set(String(j.lock.id_habitacion), j.lock);
      bootstrap.Modal.getInstance(document.getElementById('modalBloqueo')).hide();
      pintarHabitaciones(String(j.lock.id_piso));
      renderMisBloqueos();
    }catch(e){
      notify('danger','Error de conexión');
    }
  });

  // --- Sidebar: Mis bloqueos ---
  window.cargarMisBloqueos = async function(){
    if (!S.currentUser) return;
    try{
      const pisos = await (await fetch('/api/pisos')).json();
      const ids = (Array.isArray(pisos)?pisos:[]).map(p=>p.id);
      const promises = ids.map(id=> fetch(`/api/locks?id_piso=${id}`).then(r=>r.json()).catch(()=>[]));
      const results = await Promise.all(promises);
      // Limpiar y recargar locks globales
      S.locksMap.clear();
      results.forEach((arr, ix) => {
        const idp = ids[ix];
        (arr || []).forEach(l => S.locksMap.set(String(l.id_habitacion), { ...l, id_piso: idp }));
      });
    }catch(e){ /* noop */ }
    renderMisBloqueos();
  };

  window.renderMisBloqueos = function(){
    const box = $('#mis-bloqueos'); if (!box) return;
    const my = [...S.locksMap.values()].filter(l => String(l.user_id) === String(S.currentUser?.id));
    if (!my.length){ box.textContent = 'Sin bloqueos activos.'; return; }
    my.sort((a,b)=> String(a.until).localeCompare(String(b.until)));
    box.innerHTML = my.map(l=>{
      const hour = String(l.until || '').slice(11,16);
      return `<div class="d-flex justify-content-between align-items-center border rounded px-2 py-1 mb-1"><span>Hab. ${l.id_habitacion}</span><span class="text-muted">hasta ${hour}</span></div>`;
    }).join('');
  };

  // --- Mapa ---
  window.cargarMapa = async function(){
    try{
      const res = await fetch('/api/mapa'); if(!res.ok) return;
      const pisos = await res.json();
      let html = '<h5 class="mt-3">Mapa de Ocupación</h5><div class="row">';
      for (const p of pisos){
        let color='bg-success'; if (p.estado==='ocupado') color='bg-danger'; else if (p.estado==='parcial') color='bg-warning';
        html += `
          <div class="col-md-3 mb-3">
            <div class="card text-white ${color}">
              <div class="card-body">
                <h6 class="card-title">${escapeHtml(p.direccion)}</h6>
                <p class="card-text">${p.estado.toUpperCase()}</p>
              </div>
            </div>
          </div>`;
      }
      html += '</div>';
      $('#mapa').innerHTML = html;
    }catch(e){}
  };

  // --- Sockets ---
  socket.on('habitacion_actualizada', async (payload = {})=>{
    await cargarProximos(30);
    await cargarCaducados();
    if (payload.id_piso && state.abiertos.has(String(payload.id_piso))){
      await cargarHabitaciones(String(payload.id_piso));
      pintarHabitaciones(String(payload.id_piso));
    } else {
      await refreshOpenPisos();
    }
    if (S.habitacionSeleccionada && String(payload.id_habitacion || '') === String(S.habitacionSeleccionada)){
      await cargarEstadoHabitacion(S.habitacionSeleccionada, {});
    }
    renderMisBloqueos();
  });

  socket.on('resumen_actualizado', ()=>{ loadResumen(); cargarCaducados(); });
  socket.on('mapa_actualizado',    ()=>{ cargarMapa(); });
  socket.on('connect', ()=>{ state.abiertos.forEach(id=>socket.emit('join_piso',{id_piso:id})); if (S.pisoFichaActual) socket.emit('join_piso',{id_piso:S.pisoFichaActual}); });

  // --- Lanzar init cuando el DOM esté listo y todos los módulos cargados ---
  document.addEventListener('DOMContentLoaded', ()=> {
    window.appInit && window.appInit();
  });

})();
