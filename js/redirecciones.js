let todasRedirecciones = [];
let comerciosParaRedir = [];
let filtroRedir = 'todos';
let redirEditSlug = null;

function nombreComercioRedir(id) {
  if (!id) return null;
  const c = comerciosParaRedir.find(x => x.id === id);
  return c ? c.nombre_comercio : id; // si ya no existe, se muestra el id crudo en vez de nada
}

async function cargarComerciosParaRedir() {
  const snap = await db.collection('comercios').get();
  comerciosParaRedir = snap.docs
    .map(d => ({ id: d.id, nombre_comercio: d.data().nombre_comercio || '(sin nombre)' }))
    .sort((a, b) => a.nombre_comercio.localeCompare(b.nombre_comercio));
  const select = document.getElementById('redir-comercio');
  select.innerHTML = '<option value="">— Sin asignar —</option>' +
    comerciosParaRedir.map(c => `<option value="${c.id}">${escapeHtml(c.nombre_comercio)}</option>`).join('');
}

async function loadRedirecciones() {
  document.getElementById('contenedor-redirecciones').innerHTML = '<div class="spinner"></div>';
  try {
    const [snap] = await Promise.all([
      db.collection('redirecciones').orderBy('slug').get(),
      cargarComerciosParaRedir(),
    ]);
    todasRedirecciones = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderRedirecciones();
    if (!document.getElementById('filtros-redirecciones')._bound) {
      document.querySelectorAll('#filtros-redirecciones .filter-chip').forEach(chip => {
        chip.addEventListener('click', () => {
          document.querySelectorAll('#filtros-redirecciones .filter-chip').forEach(c => c.classList.remove('active'));
          chip.classList.add('active');
          filtroRedir = chip.dataset.filter;
          renderRedirecciones();
        });
      });
      document.getElementById('filtros-redirecciones')._bound = true;
    }
  } catch (e) {
    document.getElementById('contenedor-redirecciones').innerHTML = '<div class="empty">Error cargando los códigos</div>';
  }
}

function renderRedirecciones() {
  const el = document.getElementById('contenedor-redirecciones');
  const lista = todasRedirecciones.filter(r => {
    if (filtroRedir === 'libres') return !r.url_destino;
    if (filtroRedir === 'asignados') return !!r.url_destino;
    return true;
  });
  if (!lista.length) { el.innerHTML = '<div class="empty">Sin códigos con este filtro</div>'; return; }

  el.innerHTML = `
    <div style="padding:8px 20px;font-size:0.78rem;color:var(--text-2);border-bottom:1px solid var(--border);">
      ${lista.length} código${lista.length !== 1 ? 's' : ''} de ${todasRedirecciones.length}
    </div>
    <div style="overflow-x:auto;">
    <table style="min-width:900px;">
      <thead><tr><th>Código</th><th>Comercio</th><th>Tipo</th><th>Destino</th><th style="text-align:center;">Activo</th><th style="text-align:center;">NFC</th><th style="text-align:center;">QR</th><th style="text-align:center;">Otro</th><th>Acciones</th></tr></thead>
      <tbody>${lista.map(r => {
        const sinAsignar = !r.url_destino;
        return `<tr>
          <td style="font-family:monospace;font-size:0.85rem;">${escapeHtml(r.slug)}</td>
          <td>${r.comercio_id ? escapeHtml(nombreComercioRedir(r.comercio_id)) : '<span style="color:var(--text-3);">Sin asignar</span>'}</td>
          <td style="font-size:0.8rem;color:var(--text-2)">${escapeHtml(r.tipo) || '—'}</td>
          <td style="font-size:0.78rem;color:var(--text-2);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${r.url_destino ? escapeHtml(r.url_destino) : ''}">${r.url_destino ? escapeHtml(r.url_destino) : '—'}</td>
          <td style="text-align:center;"><input type="checkbox" ${r.activo !== false ? 'checked' : ''} onchange="toggleActivoRedireccion('${r.id}', this.checked)" title="Activo"></td>
          <td style="text-align:center;font-size:0.85rem;">${r.visitas_nfc || 0}</td>
          <td style="text-align:center;font-size:0.85rem;">${r.visitas_qr || 0}</td>
          <td style="text-align:center;font-size:0.85rem;color:var(--text-2);">${r.visitas_otro || 0}</td>
          <td><button class="btn-sm" onclick="abrirModalRedireccion('${r.id}')">${sinAsignar ? 'Asignar' : 'Editar'}</button></td>
        </tr>`;
      }).join('')}</tbody>
    </table>
    </div>`;
}

async function toggleActivoRedireccion(slug, activo) {
  try {
    await db.collection('redirecciones').doc(slug).update({
      activo,
      actualizado_en: firebase.firestore.FieldValue.serverTimestamp(),
    });
    const r = todasRedirecciones.find(x => x.id === slug);
    if (r) r.activo = activo;
    toast(activo ? 'Código activado' : 'Código desactivado', 'success');
  } catch (e) {
    toast('Error al cambiar el estado', 'error');
    renderRedirecciones();
  }
}

function abrirModalRedireccion(slug) {
  const r = todasRedirecciones.find(x => x.id === slug);
  if (!r) return;
  redirEditSlug = slug;
  document.getElementById('redir-modal-titulo').textContent = r.slug;
  document.getElementById('redir-comercio').value = r.comercio_id || '';
  document.getElementById('redir-tipo').value = r.tipo || 'resena_google';
  document.getElementById('redir-url').value = r.url_destino || '';
  document.getElementById('redir-activo').value = String(r.activo !== false);
  document.getElementById('modal-redireccion').classList.add('open');
}

function cerrarModalRedireccion() {
  document.getElementById('modal-redireccion').classList.remove('open');
  redirEditSlug = null;
}

async function guardarRedireccion() {
  if (!redirEditSlug) return;
  const btn = document.getElementById('btn-guardar-redireccion');
  btn.textContent = 'Guardando...'; btn.disabled = true;
  try {
    const datos = {
      comercio_id: document.getElementById('redir-comercio').value.trim() || null,
      tipo: document.getElementById('redir-tipo').value,
      url_destino: document.getElementById('redir-url').value.trim() || null,
      activo: document.getElementById('redir-activo').value === 'true',
      actualizado_en: firebase.firestore.FieldValue.serverTimestamp(),
    };
    await db.collection('redirecciones').doc(redirEditSlug).update(datos);
    const idx = todasRedirecciones.findIndex(r => r.id === redirEditSlug);
    if (idx >= 0) todasRedirecciones[idx] = { ...todasRedirecciones[idx], ...datos };
    toast('Código actualizado', 'success');
    cerrarModalRedireccion();
    renderRedirecciones();
  } catch (e) {
    toast('Error al guardar', 'error');
  } finally {
    btn.textContent = 'Guardar'; btn.disabled = false;
  }
}
