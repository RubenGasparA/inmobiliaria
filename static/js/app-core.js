// ===== app-core.js =====
// Utils, estado global, sesión, resumen, pisos/habitaciones base

// Helpers cortos
window.$  = (s, r = document) => r.querySelector(s);
window.$$ = (s, r = document) => [...r.querySelectorAll(s)];
window.debounce = (fn, wait = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), wait); }; };
window.escapeHtml = (s) => !s ? '' : String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;').replace(/'/g,'&#39;');
window.normEstado = (s) => String(s || '').toLowerCase().trim();
window.telLinks = (telefono) => {
  const tel = (telefono || '').trim(); if (!tel) return { telHref: '', waHref: '' };
  const plain = tel.replace(/[^\d+]/g, ''); const wa = tel.replace(/[^\d]/g, '');
  return { telHref: `tel:${plain}`, waHref: `https://wa.me/${wa}` };
};

// Estado global
window.state = {
  abiertos: new Set(),
  cacheHab: new Map(),    // id_piso -> [habitaciones]
  locksMap: new Map(),    // id_habitacion -> lock
  proximosMap: new Map(), // id_habitacion -> { dias_restantes, fecha_fin }
  proximosList: [],
  caducadosList: [],
  habitacionSeleccionada: null,
  pisoFichaActual: null,
  currentUser: null,
};

// Socket global
window.socket = io();

// Notificaciones (Bootstrap toasts)
window.notify = function(type, message, opts = {}) {
  const { title = '', delay = 3500 } = opts;
  const host = document.getElementById('toast-host'); if (!host) return;
  const el = document.createElement('div');
  el.className = `toast align-items-center text-bg-${type} border-0`;
  el.setAttribute('role','alert'); el.setAttribute('aria-live','assertive'); el.setAttribute('aria-atomic','true');
  el.innerHTML = `<div class="d-flex"><div class="toast-body">${title?`<strong class="me-2">${escapeHtml(title)}</strong>`:''}${escapeHtml(message)}</div><button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Cerrar"></button></div>`;
  host.appendChild(el);
  const t = new bootstrap.Toast(el, { delay, autohide: true });
  el.addEventListener('hidden.bs.toast', () => el.remove()); t.show(); return t;
};

// Confirm genérico (modal o confirm nativo)
window.confirmar = function(msg, { title = 'Confirmar acción', okText = 'Aceptar', cancelText = 'Cancelar' } = {}) {
  const modalEl = document.getElementById('modalConfirm');
  if (!modalEl) return Promise.resolve(window.confirm(msg));
  return new Promise((resolve) => {
    $('#confirmTitle').textContent = title;
    $('#confirmMsg').textContent   = msg;
    $('#confirmOk').textContent    = okText;
    $('#confirmCancel').textContent= cancelText;
    const bsModal = new bootstrap.Modal(modalEl);
    const okBtn = $('#confirmOk');
    const onOk  = () => { cleanup(); bsModal.hide(); resolve(true); };
    const onHide= () => { cleanup(); resolve(false); };
    function cleanup(){ okBtn.removeEventListener('click', onOk); modalEl.removeEventListener('hidden.bs.modal', onHide); }
    okBtn.addEventListener('click', onOk, { once:true });
    modalEl.addEventListener('hidden.bs.modal', onHide, { once:true });
    bsModal.show();
  });
};

// Sesión
window.ensureAuth = function(accion) {
  if (state.currentUser) return true;
  notify('warning', 'Debes iniciar sesión' + (accion ? ` para ${accion}` : ''));
  location.href = '/login?next=' + encodeURIComponent(location.pathname);
  return false;
};

window.checkSession = async function(){
  try{
    const r = await fetch('/api/me', { cache:'no-store' });
    const j = await r.json();
    if (j.auth){
      state.currentUser = j.user;
      if (j.auth){
  state.currentUser = j.user;
  const lbl = $('#lbl-user'); if (lbl) lbl.textContent = `${state.currentUser.nombre} (${state.currentUser.rol})`;
  const r = (state.currentUser.rol || '').toLowerCase();
  const btnEq = document.getElementById('btn-encargado');
  if (btnEq && (r === 'encargado' || r === 'admin')) btnEq.classList.remove('d-none'); // 👈
} else {
  location.href = '/login?next=' + encodeURIComponent(location.pathname);
}

      const lbl = $('#lbl-user'); if (lbl) lbl.textContent = `${state.currentUser.nombre} (${state.currentUser.rol})`;
    } else {
      location.href = '/login?next=' + encodeURIComponent(location.pathname);
    }
  }catch(e){
    location.href = '/login?next=' + encodeURIComponent(location.pathname);
  }
};

// Resumen global
window.loadResumen = async function(){
  try{
    const r = await (await fetch('/api/resumen')).json();
    $('#pb-ocupacion').style.width = r.porcentaje + '%';
    $('#pb-ocupacion').textContent = r.porcentaje + '%';
    $('#lbl-ocupacion').textContent = `${r.porcentaje}% (${r.ocupadas}/${r.total})`;
    $('#kpi-porc').textContent = r.porcentaje + '%';
    $('#kpi-det').textContent  = `${r.ocupadas}/${r.total} ocupadas`;
  }catch(e){}
};

// Pisos: búsqueda + render
window.buscarPisos = async function(){
  const q = $('#calle')?.value?.trim() || '';
  try{
    const res = await fetch(`/api/pisos?calle=${encodeURIComponent(q)}`);
    const pisos = await res.json();
    renderPisos(Array.isArray(pisos) ? pisos : []);
    $('#lbl-ultimo-update').textContent = new Date().toLocaleTimeString();
  }catch(e){
    $('#lista-pisos').innerHTML = '<div class="alert alert-danger">No se pudo cargar la lista de pisos.</div>';
  }
};

window.renderPisos = function(pisos){
  const cont = $('#lista-pisos'); cont.innerHTML = '';
  if(!pisos.length){ cont.innerHTML = '<div class="alert alert-info">No se han encontrado pisos.</div>'; return; }
  cont.innerHTML = pisos.map(p=>`
    <div class="card mb-2 shadow-sm" data-card data-id="${p.id}">
      <div class="card-body d-flex justify-content-between align-items-center piso-card" data-id="${p.id}">
        <div>
          <h6 class="m-0">${escapeHtml(p.direccion)}</h6>
          <small class="text-muted">Click para ver habitaciones</small>
        </div>
        <span class="badge text-bg-light">ID ${p.id}</span>
      </div>
      <div class="expansion p-2" id="exp-${p.id}" style="display:none" data-filtro="">
        <div class="d-flex gap-2 mb-2">
          <button type="button" class="btn btn-outline-secondary btn-sm" data-filtro data-val=""        data-p="${p.id}">Todas</button>
          <button type="button" class="btn btn-outline-success   btn-sm" data-filtro data-val="libre"   data-p="${p.id}">Libres</button>
          <button type="button" class="btn btn-outline-danger    btn-sm" data-filtro data-val="ocupada" data-p="${p.id}">Ocupadas</button>
          <button type="button" class="btn btn-outline-primary   btn-sm" data-filtro data-val="vence"   data-p="${p.id}">Vence ≤30d</button>
        </div>
        <div class="hab-list" id="hab-${p.id}"></div>
      </div>
    </div>
  `).join('');
};

// Locks y habitaciones (fetch + cache)
window.cargarLocks = async function(id_piso){
  try{
    const r = await fetch(`/api/locks?id_piso=${id_piso}`, { cache:'no-store' });
    const arr = await r.json();
    // Limpiamos los locks del piso y reponemos
    for (const [k,v] of state.locksMap) { if (String(v.id_piso) === String(id_piso)) state.locksMap.delete(k); }
    (arr || []).forEach(l => state.locksMap.set(String(l.id_habitacion), { ...l, id_piso }));
  }catch(e){ /* noop */ }
};

window.cargarHabitaciones = async function(id_piso){
  try{
    const res = await fetch(`/api/habitaciones?id_piso=${id_piso}&flat=1`);
    const data = await res.json();
    const arr = Array.isArray(data) ? data : (data.items || []);
    const norm = (h) => ({
      id: h.id ?? h.id_habitacion,
      numero: h.numero ?? h.numero_habitacion,
      estado: String(h.estado || '').trim(),
      banio: h.banio ?? h.banio_asignado ?? '',
      direccion: h.direccion
    });
    state.cacheHab.set(String(id_piso), arr.map(norm));
  }catch(e){
    state.cacheHab.set(String(id_piso), []);
  }
};

// Render de cada chip de habitación (usa proximosMap y locksMap)
window.renderHabitacionChip = function(h, id_piso){
  const esOcup = normEstado(h.estado).startsWith('ocupad');

  // Badge vencimiento
  let badgeVence = '';
  const prox = state.proximosMap.get(String(h.id));
  if (esOcup && prox && Number.isFinite(prox.dias_restantes) && prox.dias_restantes >= 0){
    const label = prox.dias_restantes === 0 ? 'Vence hoy' : `Vence en ${prox.dias_restantes}d`;
    const klass = prox.dias_restantes === 0 ? 'text-bg-danger' : (prox.dias_restantes <= 7 ? 'text-bg-warning' : 'text-bg-info');
    badgeVence = `<span class="badge ${klass} ms-2">${label}</span>`;
  }

  // Lock info
  const lock = state.locksMap.get(String(h.id));
  const now = new Date();
  const untilDate = lock ? new Date(String(lock.until || '').replace(' ', 'T')) : null;
  const locked = !!lock && untilDate && (untilDate > now);
  const lockedByMe = locked && state.currentUser && String(lock.user_id) === String(state.currentUser.id);
  const isAdmin = ((state.currentUser && state.currentUser.rol) ? state.currentUser.rol : '').toLowerCase() === 'admin';

  let lockBadge = '';
  if (locked){
    const hour = String(lock.until || '').slice(11,16);
    lockBadge = `<span class="badge text-bg-dark ms-2" title="Bloqueada por ${escapeHtml(lock.user_name)} hasta ${lock.until}">🔒 ${escapeHtml(lock.user_name)} · ${hour}</span>`;
  }

  const isLectura = state.currentUser && String(state.currentUser.rol).toLowerCase() === 'lectura';
  const disabledByRole = isLectura ? 'disabled' : '';
  const disabledByLock = (locked && !lockedByMe && !isAdmin) ? 'disabled' : '';
  const disabledAttr = (disabledByRole || disabledByLock) ? 'disabled' : '';

  const btnEstado = esOcup
    ? `<button type="button" class="btn btn-success" data-action="liberar" ${disabledAttr}>Liberar</button>`
    : `<button type="button" class="btn btn-warning" data-action="ocupar"  ${disabledAttr}>Ocupar</button>`;

  let btnLock = '';
  if (!isLectura){
    if (!locked){ btnLock = `<button type="button" class="btn btn-outline-dark"    data-action="lock">Bloquear</button>`; }
    else if (lockedByMe){ btnLock = `<button type="button" class="btn btn-outline-secondary" data-action="unlock">Desbloquear</button>`; }
    else if (isAdmin){   btnLock = `<button type="button" class="btn btn-outline-danger"   data-action="force-unlock">Forzar</button>`; }
  }

  return `
    <div class="d-flex justify-content-between align-items-center hab-chip mb-1" data-idh="${h.id}" data-piso="${id_piso}">
      <div>
        <strong>Hab. ${escapeHtml(h.numero || '')}</strong>
        ${esOcup ? '<span class="ms-2 pill-ocupada">Ocupada</span>' : '<span class="ms-2 pill-libre">Libre</span>'}
        ${badgeVence || ''} ${lockBadge}
        <div class="small text-muted">${escapeHtml(h.banio ? ('Baño ' + h.banio) : '')}</div>
      </div>
      <div class="btn-group btn-group-sm">
        <button type="button" class="btn btn-outline-info" data-action="ficha">Ficha</button>
        ${btnEstado} ${btnLock}
      </div>
    </div>
  `;
};

window.pintarHabitaciones = function(id_piso){
  const key = String(id_piso);
  const list = document.getElementById(`hab-${id_piso}`); if (!list) return;
  const filtro = (document.getElementById(`exp-${id_piso}`).dataset.filtro || '').toLowerCase().trim();
  let habs = state.cacheHab.get(key) || [];
  if (filtro === 'libre') habs = habs.filter(h => normEstado(h.estado) === 'libre');
  else if (filtro === 'ocupada') habs = habs.filter(h => normEstado(h.estado).startsWith('ocupad'));
  else if (filtro === 'vence'){
    habs = habs.filter(h => {
      const esOcup = normEstado(h.estado).startsWith('ocupad');
      const prox = state.proximosMap.get(String(h.id));
      return esOcup && prox && typeof prox.dias_restantes === 'number' && prox.dias_restantes >= 0;
    });
  }
  if (!habs.length){ list.innerHTML = '<div class="alert alert-light border m-0">No hay habitaciones para este filtro</div>'; return; }
  list.innerHTML = habs.map(h => renderHabitacionChip(h, id_piso)).join('');
};

window.refreshOpenPisos = async function(){
  for (const id of Array.from(state.abiertos)){
    await cargarLocks(id);
    await cargarHabitaciones(id);
    pintarHabitaciones(id);
  }
};

// Interacciones básicas (piso-card, filtros, buscador, logout)
window.coreWireEvents = function(){
  // Toggle abrir/cerrar un piso
  document.addEventListener('click', async (e) => {
    const header = e.target.closest('.piso-card');
    if (header){
      const id  = String(header.dataset.id);
      const exp = document.getElementById(`exp-${id}`);
      const abierto = exp.style.display === 'block';
      if (abierto){
        exp.style.display='none'; state.abiertos.delete(id); socket.emit('leave_piso', { id_piso:id });
      } else {
        exp.style.display='block'; state.abiertos.add(id); socket.emit('join_piso', { id_piso:id });
        await Promise.all([cargarLocks(id), cargarHabitaciones(id)]);
        pintarHabitaciones(id);
      }
      return;
    }

    // Filtro por estado dentro del piso
const filtroBtn = e.target.closest('[data-filtro]');
if (filtroBtn){
  const id  = filtroBtn.getAttribute('data-p');
  const val = filtroBtn.getAttribute('data-val') || '';
  const expEl = document.getElementById(`exp-${id}`);
  if (!expEl) return;                  // <- evita el null
  expEl.dataset.filtro = val;
  pintarHabitaciones(id);
  return;
}


    // Quick filters (sidebar) -> aplica al primer piso abierto
    const qf = e.target.closest('[data-quick-filter]');
if (qf){
  const v  = qf.getAttribute('data-quick-filter');
  const id = Array.from(state.abiertos)[0];
  if (!id) { notify('info','Abre un piso para filtrar.'); return; }
  const map = { todas:'', libres:'libre', ocupadas:'ocupada', vence:'vence' };
  const expEl = document.getElementById(`exp-${id}`);
  if (!expEl) return;                  // <- evita el null
  expEl.dataset.filtro = map[v] || '';
  pintarHabitaciones(id);
  return;
}

  });

  // Buscador por calle (debounced)
  document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'calle') debounce(buscarPisos, 300)();
  });

  // Logout
  const btnLogout = $('#btn-logout');
  if (btnLogout) {
    btnLogout.addEventListener('click', async ()=>{
      try{ await fetch('/api/logout', { method:'POST' }); }catch(e){}
      location.href = '/login';
    });
  }
};

// Init global (pero NO lo ejecutes aquí; lo llamará el tercer archivo cuando todo exista)
// --- Init global (tolerante si falta algún módulo) ---
window.appInit = async function(){
  // Limpia restos de modales
  document.querySelectorAll('.modal-backdrop').forEach(el=>el.remove());
  document.body.classList.remove('modal-open');
  document.body.style.removeProperty('overflow');

  await checkSession();
  coreWireEvents && coreWireEvents();

  // Cargas iniciales (solo si existen)
  await loadResumen?.();
  await buscarPisos?.();

  if (typeof window.cargarMapa === 'function')         { await window.cargarMapa(); }         else { console.warn('cargarMapa no disponible (¿falta app-ficha-locks.js?)'); }
  if (typeof window.cargarProximos === 'function')     { await window.cargarProximos(30); }   else { console.warn('cargarProximos no disponible (¿falta app-vencimientos.js?)'); }
  if (typeof window.cargarCaducados === 'function')    { await window.cargarCaducados(); }    else { console.warn('cargarCaducados no disponible'); }
  if (typeof window.cargarMisBloqueos === 'function')  { await window.cargarMisBloqueos(); }  else { console.warn('cargarMisBloqueos no disponible'); }
};

// Fallback por si otro módulo no lanza el init
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { try { window.appInit && window.appInit(); } catch(e){ console.error(e); } });
} else {
  try { window.appInit && window.appInit(); } catch(e){ console.error(e); }
}

// --- Evitar doble cableado de eventos ---
(function () {
  const _orig = window.coreWireEvents;
  window.coreWireEvents = function () {
    if (window.__coreWired) return;      // ya cableado
    window.__coreWired = true;
    return _orig && _orig();
  };
})();

// --- Fallback: garantiza que los clics queden activos aunque otro módulo no invoque appInit ---
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    try { window.coreWireEvents && window.coreWireEvents(); } catch (e) { console.error(e); }
  });
} else {
  try { window.coreWireEvents && window.coreWireEvents(); } catch (e) { console.error(e); }
}

// ===== Inactividad en cliente: aviso a 29' y logout a 30' =====
(function(){
  const IDLE_LIMIT_MS = 30 * 60 * 1000;   // 30 min
  const WARN_AT_MS    = 29 * 60 * 1000;   // aviso 1 min antes
  let idleT = null, warnT = null;

  function resetIdleTimers(){
    clearTimeout(idleT); clearTimeout(warnT);
    // aviso a 29'
    warnT = setTimeout(() => {
      try { notify('warning', 'Inactividad: se cerrará la sesión en 1 minuto.'); } catch(_) {}
    }, WARN_AT_MS);
    // logout a 30'
    idleT = setTimeout(async () => {
      try { await fetch('/api/logout', { method: 'POST' }); } catch(_) {}
      location.href = '/login?next=' + encodeURIComponent(location.pathname) + '&timeout=1';
    }, IDLE_LIMIT_MS);
  }

  // eventos que “resetean” la inactividad
  ['click','mousemove','keydown','scroll','touchstart','wheel'].forEach(ev => {
    window.addEventListener(ev, resetIdleTimers, { passive:true });
  });

  // keepalive cada 10 min si la pestaña está activa (renueva el sliding del server)
  setInterval(() => { fetch('/api/me', { cache:'no-store' }).catch(()=>{}); }, 10 * 60 * 1000);

  // arrancar
  resetIdleTimers();
})();

