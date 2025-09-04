(function(){
  const $ = (s, r=document)=>r.querySelector(s);

  async function requireEncargado(){
    try{
      const r = await fetch('/api/me', { cache:'no-store' });
      const j = await r.json();
      const rol = (j?.user?.rol || '').toLowerCase();
      if (!j.auth || (rol !== 'encargado' && rol !== 'admin')){
        location.href = '/login?next=' + encodeURIComponent('/encargado');
        return false;
      }
      return true;
    }catch(e){
      location.href = '/login?next=' + encodeURIComponent('/encargado');
      return false;
    }
  }

  function fmtDate(d){ return d.toISOString().slice(0,10); }

  async function loadDashboard(){
    const d = $('#desde').value; const h = $('#hasta').value;
    const url = `/api/encargado/dashboard?desde=${encodeURIComponent(d)}&hasta=${encodeURIComponent(h)}`;
    const res = await fetch(url);
if (!res.ok){
  document.getElementById('tbl-locks-agente').innerHTML =
    `<tr><td colspan="3" class="text-danger">Error ${res.status} cargando dashboard</td></tr>`;
  return;
}
    const data = await res.json();
    renderKpis(data);
    renderLeaderboard(data);
    renderCola(data);
    $('#lbl-rango').textContent = `${data.rango.desde} → ${data.rango.hasta}`;
  }

  function renderKpis(d){
    $('#kpi-ocupacion-pct').textContent = (d.kpis.ocupacion.porcentaje ?? 0) + '%';
    $('#kpi-ocupacion-det').textContent = `${d.kpis.ocupacion.ocupadas}/${d.kpis.ocupacion.total} ocupadas`;
    $('#kpi-vencen-hoy').textContent   = d.kpis.vencen_hoy ?? 0;
    $('#kpi-caducados').textContent    = d.kpis.caducados_abiertos ?? 0;
    $('#kpi-locks').textContent        = d.kpis.locks_activos ?? 0;
  }

  function renderLeaderboard(d){
    const tb = $('#tbl-locks-agente');
    const arr = d.leaderboard.locks_por_agente || [];
    if (!arr.length){ tb.innerHTML = '<tr><td colspan="3" class="text-muted">Sin actividad en el rango.</td></tr>'; return; }
    tb.innerHTML = arr.map(x=>`
      <tr>
        <td>${x.user_name}</td>
        <td class="text-end">${x.creados_en_rango}</td>
        <td class="text-end">${x.activos}</td>
      </tr>
    `).join('');
  }

  function renderCola(d){
    const box = $('#lista-expiran');
    const list = d.cola.locks_por_expirar || [];
    if (!list.length){ box.innerHTML = '<div class="alert alert-light border m-0">Sin locks próximos a expirar.</div>'; return; }
    box.innerHTML = list.map(l => `
      <div class="d-flex justify-content-between align-items-center border rounded px-2 py-1 mb-1">
        <div><strong>Hab. ${l.id_habitacion}</strong> · Piso ${l.id_piso} · ${l.user_name}</div>
        <div class="text-muted">${l.minutos_restantes} min</div>
      </div>
    `).join('');
  }

  // Rango rápido
  function setQuickRange(days){
    const today = new Date();
    const hasta = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    let desde;
    if (days === 0) desde = hasta; else desde = new Date(hasta); desde.setDate(hasta.getDate() - (days-1));
    $('#desde').value = fmtDate(desde);
    $('#hasta').value = fmtDate(hasta);
    loadDashboard();
  }

  // Wire
  document.addEventListener('DOMContentLoaded', async ()=>{
    if (!(await requireEncargado())) return;
    // Rango por defecto: últimos 7 días
    setQuickRange(7);
    document.querySelectorAll('[data-range]').forEach(b=>{
      b.addEventListener('click', ()=> setQuickRange(parseInt(b.getAttribute('data-range'),10)));
    });
    $('#desde').addEventListener('change', loadDashboard);
    $('#hasta').addEventListener('change', loadDashboard);
  });
})();
