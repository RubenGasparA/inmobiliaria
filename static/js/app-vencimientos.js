// ===== app-vencimientos.js =====
// Próximos vencimientos y caducados (render + acciones)

(function(){
  const S = window.state;

  window.cargarProximos = async function(dias = 30){
    try{
      document.querySelectorAll('[data-vdias]').forEach(b=>{
        const on = String(b.getAttribute('data-vdias')) === String(dias);
        b.classList.toggle('btn-primary', on);
        b.classList.toggle('btn-outline-secondary', !on);
      });
      const res = await fetch(`/api/contratos/proximos?dias=${dias}`);
      if(!res.ok) throw new Error('HTTP '+res.status);
      const data = await res.json();
      S.proximosList = Array.isArray(data) ? data : [];
      S.proximosMap.clear();
      S.proximosList.forEach(x => {
        S.proximosMap.set(String(x.id_habitacion), { dias_restantes: x.dias_restantes, fecha_fin: x.fecha_fin });
      });
      renderVencimientos();
      S.abiertos.forEach(id => pintarHabitaciones(id));
    }catch(e){
      $('#lista-vencimientos').innerHTML = '<div class="alert alert-light border m-0">No se pudieron cargar los vencimientos.</div>';
    }
  };

  function renderVencimientos(){
    const cont = $('#lista-vencimientos'); if(!cont) return;
    if(!S.proximosList.length){ cont.innerHTML = '<div class="alert alert-light border m-0">Sin vencimientos próximos.</div>'; return; }

    const items = [...S.proximosList].sort((a,b)=>(a.dias_restantes??999)-(b.dias_restantes??999));
    const buckets = { hoy:[], semana:[], quince:[], mes:[] };
    items.forEach(x=>{
      const d = Number(x.dias_restantes);
      if (d <= 0) buckets.hoy.push(x);
      else if (d <= 7) buckets.semana.push(x);
      else if (d <= 15) buckets.quince.push(x);
      else buckets.mes.push(x);
    });

    const renderItem = (x) => {
      const d = Number(x.dias_restantes);
      const label = d <= 0 ? 'Vence HOY' : `Vence en ${d}d`;
      const tone  = d <= 0 ? 'text-bg-danger' : (d <= 7 ? 'text-bg-warning' : 'text-bg-info');
      const tel   = (x.inquilino && x.inquilino.telefono) ? String(x.inquilino.telefono).trim() : '';
      const { telHref, waHref } = telLinks(tel);
      return `
        <div class="v-item mb-2" data-idc="${x.id_contrato}" data-idh="${x.id_habitacion}">
          <div class="v-row-main">
            <div>
              <div class="d-flex align-items-center gap-2 flex-wrap">
                <span class="badge ${tone}">${label}</span>
                <strong>Hab. ${x.habitacion?.numero ?? '-'}</strong>
              </div>
              <div class="small text-muted mt-1">${escapeHtml(x.habitacion?.direccion || '')}</div>
              <div class="small mt-1">${escapeHtml((x.inquilino?.nombre||'')+' '+(x.inquilino?.apellido||''))} · <span class="text-muted">${escapeHtml(x.inquilino?.documento||'')}</span></div>
            </div>
            <div class="text-end"><div class="small text-muted">Fin: ${x.fecha_fin || '-'}</div></div>
          </div>
          <div class="v-acciones">
            <button type="button" class="btn btn-outline-info btn-sm" data-vacc="ficha">Ficha</button>
            <button type="button" class="btn btn-warning btn-sm" data-vacc="ocupar">Ocupar</button>
            <button type="button" class="btn btn-danger btn-sm"  data-vacc="liberar">Liberar</button>
            ${tel?`<a class="btn btn-outline-secondary btn-sm" href="${telHref}">Llamar</a>`:''}
            ${tel?`<a class="btn btn-outline-success btn-sm" href="${waHref}" target="_blank" rel="noopener">WhatsApp</a>`:''}
          </div>
        </div>`;
    };

    const renderBlock = (t,a)=> a.length ? `<div class="mb-3"><div class="fw-semibold mb-2">${t}</div>${a.map(renderItem).join('')}</div>` : '';
    cont.innerHTML = renderBlock('Hoy',buckets.hoy)+renderBlock('≤ 7 días',buckets.semana)+renderBlock('≤ 15 días',buckets.quince)+renderBlock('≤ 30 días',buckets.mes);
  }

  window.cargarCaducados = async function(){
    try{
      const res = await fetch('/api/contratos/caducados');
      if(!res.ok) throw new Error('HTTP '+res.status);
      S.caducadosList = await res.json();
      const n = Array.isArray(S.caducadosList) ? S.caducadosList.length : 0;
      const alertBox = $('#alert-caducados'); const cnt = $('#cnt-caducados'); const card = $('#card-caducados');
      if (cnt) cnt.textContent = n;
      if (n > 0){ alertBox?.classList.remove('d-none'); } else { alertBox?.classList.add('d-none'); card?.classList.add('d-none'); }
      renderCaducados();
    }catch(e){
      $('#alert-caducados')?.classList.add('d-none'); $('#card-caducados')?.classList.add('d-none');
    }
  };

  function renderCaducados(){
    const cont = $('#lista-caducados'); if (!cont) return;
    const list = Array.isArray(S.caducadosList) ? S.caducadosList : [];
    if(!list.length){ cont.innerHTML = '<div class="alert alert-light border m-0">Sin contratos caducados pendientes.</div>'; return; }
    cont.innerHTML = list.map(x=>{
      const tel = (x.inquilino && x.inquilino.telefono) ? String(x.inquilino.telefono).trim() : '';
      const telHref = tel ? `tel:${tel.replace(/[^\d+]/g,'')}` : '';
      const waHref  = tel ? `https://wa.me/${tel.replace(/[^\d]/g,'')}` : '';
      const label   = x.dias_caducados === 1 ? '1 día' : `${x.dias_caducados} días`;
      return `
        <div class="cad-item mb-2" data-idc="${x.id_contrato}" data-idh="${x.id_habitacion}">
          <div class="d-flex justify-content-between align-items-center">
            <div>
              <span class="badge text-bg-danger me-2">Caducado hace ${label}</span>
              <strong>Hab. ${x.habitacion?.numero ?? '-'}</strong>
              <div class="small text-muted">${escapeHtml(x.habitacion?.direccion || '')}</div>
              <div class="small mt-1">${escapeHtml((x.inquilino?.nombre||'')+' '+(x.inquilino?.apellido||''))} · <span class="text-muted">${escapeHtml(x.inquilino?.documento || '')}</span></div>
            </div>
            <div class="text-end small text-muted">Fin: ${x.fecha_fin || '-'}</div>
          </div>
          <div class="v-acciones">
            <button type="button" class="btn btn-outline-info btn-sm"    data-cadacc="ficha">Ficha</button>
            <button type="button" class="btn btn-outline-primary btn-sm" data-cadacc="prorrogar">Prorrogar</button>
            <button type="button" class="btn btn-danger btn-sm"          data-cadacc="liberar">Liberar</button>
            ${tel?`<a class="btn btn-outline-secondary btn-sm" href="${telHref}">Llamar</a>`:''}
            ${tel?`<a class="btn btn-outline-success btn-sm" href="${waHref}" target="_blank" rel="noopener">WhatsApp</a>`:''}
          </div>
        </div>`;
    }).join('');
  }

  // Acciones desde tarjetas de vencimientos/caducados
  document.addEventListener('click', async (e)=>{
    // Toggle mostrar/ocultar card caducados
    const cadToggle = e.target.closest('[data-cad-toggle]');
    if (cadToggle){ e.preventDefault(); e.stopPropagation(); $('#card-caducados')?.classList.toggle('d-none'); }

    // Vencimientos (ficha/ocupar/liberar)
    const vbtn = e.target.closest('[data-vacc]');
    if (vbtn){
      e.preventDefault(); e.stopPropagation();
      const item = vbtn.closest('.v-item'); if(!item) return;
      const idh  = item.getAttribute('data-idh');
      const idc  = item.getAttribute('data-idc');
      const acc  = vbtn.getAttribute('data-vacc');
      if (acc === 'ficha')   return window.verFicha?.(idh);
      if (acc === 'ocupar')  return window.verFicha?.(idh, { forzarModo:'ocupar' });
      if (acc === 'liberar') return finalizarContratoDesdeVencimientos(idc, idh);
    }

    // Caducados (ficha/prorrogar/liberar)
    const cadBtn = e.target.closest('[data-cadacc]');
    if (cadBtn){
      e.preventDefault(); e.stopPropagation();
      const item = cadBtn.closest('.cad-item'); if(!item) return;
      const idh  = item.getAttribute('data-idh');
      const idc  = item.getAttribute('data-idc');
      const acc  = cadBtn.getAttribute('data-cadacc');
      if (acc === 'ficha')     return window.verFicha?.(idh);
      if (acc === 'prorrogar') return window.verFicha?.(idh); // dentro de la ficha permites cambiar fecha fin
      if (acc === 'liberar')   return finalizarContratoDesdeVencimientos(idc, idh);
    }
  });

  window.finalizarContratoDesdeVencimientos = async function(id_contrato, id_habitacion){
    if (!id_contrato) return notify('danger','No se pudo identificar el contrato.');
    if (!ensureAuth('liberar habitaciones')) return;
    if (!(await confirmar('¿Finalizar este contrato y liberar la habitación?', { okText:'Liberar', title:'Finalizar contrato'}))) return;
    try{
      const r = await fetch(`/api/contratos/${id_contrato}/finalizar`, {
        method:'PUT', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ fecha_fin: new Date().toISOString().split('T')[0] })
      });
      const j = await r.json();
      if (!r.ok || !j.success){ notify('danger','No se pudo finalizar el contrato.'); return; }
      notify('success','Contrato finalizado. La habitación quedó libre.');
      await loadResumen();
      await cargarProximos(30);
      await cargarCaducados();
      await refreshOpenPisos();
    }catch(e){
      notify('danger','Error de conexión.');
    }
  };

  // Mostrar por rango días
  document.addEventListener('click', (e)=>{
    const b = e.target.closest('[data-vdias]');
    if (b){ const dias = parseInt(b.getAttribute('data-vdias'), 10) || 30; cargarProximos(dias); }
  });

})();
