let todosComercios = [];
let filtroCom = 'todos';
let umbralSaturacionFree = 10;
// Tope del Plan Pionero, leído de config/parametros.pionero_plan_hasta en
// loadComercios() (editable desde Configuración) — el valor de aquí solo es
// el fallback si el campo aún no existe en Firestore.
let fechaLimitePionero = new Date('2026-12-31T23:59:59Z');
function fechaLimitePioneroTexto() {
  return fechaLimitePionero.toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

async function loadComercios() {
  document.getElementById('tabla-comercios').innerHTML = '<div class="spinner"></div>';
  try {
    const [snap, paramSnap, pubsSnap, privSnap] = await Promise.all([
      db.collection('comercios').orderBy('creado_en', 'desc').get(),
      db.collection('config').doc('parametros').get(),
      db.collection('Publicaciones').get(),
      // cif_nif vive en comercios/{uid}/privado/fiscal desde la auditoría del
      // 20/12/2026 -- una sola lectura de todos (admin, regla comodín) y se
      // cruza por uid; fallback al doc principal para los aún sin migrar.
      db.collectionGroup('privado').get(),
    ]);
    const cifPorUid = {};
    privSnap.docs.forEach(d => {
      const padre = d.ref.parent.parent;
      if (d.id === 'fiscal' && padre && d.data().cif_nif) cifPorUid[padre.id] = d.data().cif_nif;
    });
    todosComercios = snap.docs.map(d => {
      const c = { id: d.id, ...d.data() };
      if (cifPorUid[d.id]) c.cif_nif = cifPorUid[d.id];
      return c;
    });

    // Una única lectura completa de usuarios, reutilizada para dos cosas:
    // 1) seguidos_count (a quién sigue este comercio -- su propio doc)
    // 2) el desglose de quién LE sigue a él, separando vecino de comercio.
    // toggleAmigo trata a ambos tipos como "seguidores" indistintamente para
    // seguidores_count (ver CLAUDE.md, es deliberado para ese contador), pero
    // aquí interesa justo lo contrario: la idea es premiar a los comercios
    // con más seguidores VECINOS reales, no a los que acumulan cruces entre
    // comercios -- así que hace falta el desglose, no el agregado.
    const usuariosSnap = await db.collection('usuarios').get();
    const usuariosById = {};
    usuariosSnap.docs.forEach(doc => { usuariosById[doc.id] = doc.data(); });
    todosComercios.forEach(c => { c.seguidos_count = (usuariosById[c.id]?.amigos || []).length; });

    const seguidoresVecinoMap = {};
    const seguidoresComercioMap = {};
    usuariosSnap.docs.forEach(doc => {
      const data = doc.data();
      (data.amigos || []).forEach(comercioId => {
        if (data.rol === 'vecino') seguidoresVecinoMap[comercioId] = (seguidoresVecinoMap[comercioId] || 0) + 1;
        else if (data.rol === 'comercio') seguidoresComercioMap[comercioId] = (seguidoresComercioMap[comercioId] || 0) + 1;
      });
    });
    todosComercios.forEach(c => {
      c.seguidores_vecino = seguidoresVecinoMap[c.id] || 0;
      c.seguidores_comercio = seguidoresComercioMap[c.id] || 0;
    });

    // Comercios free saturados — candidatos a upsell. avisos_cont es un
    // contador vivo con tope duro en free, así que un umbral instantáneo
    // devolvería casi cualquier free activo. En su lugar se cuentan cuántos
    // días (no necesariamente seguidos) desde el alta ha tenido `limite`
    // publicaciones activas simultáneamente, acotado por los días que lleva
    // de alta (no tiene sentido comprobar antes de que existiera) — y se
    // marca "saturado" si ese total llega al umbral configurado
    // (config/parametros.dias_saturacion_free).
    const pioneroPlanHasta = paramSnap.data()?.pionero_plan_hasta;
    if (pioneroPlanHasta) fechaLimitePionero = pioneroPlanHasta.toDate ? pioneroPlanHasta.toDate() : new Date(pioneroPlanHasta);
    const limitePubsFree = paramSnap.data()?.limite_pubs_free ?? 2;
    const diasVidaPub = paramSnap.data()?.dias_vida_publicacion ?? 7;
    const ventanaSaturacionDias = paramSnap.data()?.dias_saturacion_free ?? 10;
    umbralSaturacionFree = ventanaSaturacionDias;
    const msVidaPub = diasVidaPub * 86400000;
    const pubsPorComercio = {};
    pubsSnap.docs.forEach(doc => {
      const d = doc.data();
      if (!d.comercio_id || !d.timestamp) return;
      (pubsPorComercio[d.comercio_id] = pubsPorComercio[d.comercio_id] || []).push(d.timestamp.toDate().getTime());
    });
    const ahoraMs = Date.now();
    todosComercios.forEach(c => {
      c.saturado = false;
      c.diasSaturado = 0;
      c.diasDesdeAlta = 0;
      if (c.plan_suscripcion !== 'free') return;
      const creadoEn = c.creado_en?.toDate ? c.creado_en.toDate() : null;
      if (!creadoEn) return;
      const diasDesdeAlta = Math.max(1, Math.floor((ahoraMs - creadoEn.getTime()) / 86400000));
      c.diasDesdeAlta = diasDesdeAlta;

      const pubs = pubsPorComercio[c.id];
      if (!pubs || pubs.length < limitePubsFree) return;

      let diasSaturado = 0;
      for (let i = 0; i < diasDesdeAlta; i++) {
        const checkMs = ahoraMs - i * 86400000;
        const activasEseDia = pubs.filter(t => t <= checkMs && (t + msVidaPub) > checkMs).length;
        if (activasEseDia >= limitePubsFree) diasSaturado++;
      }
      c.diasSaturado = diasSaturado;
      c.saturado = diasSaturado >= ventanaSaturacionDias;
    });

    renderComercios();
    if (!document.getElementById('search-comercios')._bound) {
      document.getElementById('search-comercios').addEventListener('input', renderComercios);
      document.getElementById('search-comercios')._bound = true;
      document.getElementById('min-seguidores-comercios').addEventListener('input', renderComercios);
      document.querySelectorAll('#filtros-comercios .filter-chip').forEach(chip => {
        chip.addEventListener('click', () => {
          document.querySelectorAll('#filtros-comercios .filter-chip').forEach(c => c.classList.remove('active'));
          chip.classList.add('active');
          filtroCom = chip.dataset.filter;
          if (filtroCom === 'bajas') {
            bajasData = [];
            cargarBajas();
          } else if (filtroCom === 'retencion') {
            retencionesData = [];
            cargarRetenciones();
          } else {
            renderComercios();
          }
        });
      });
    }
  } catch (e) {
    document.getElementById('tabla-comercios').innerHTML = '<div class="empty">Error cargando comercios</div>';
  }
}

function badgeBoost(val, color) {
  const n = val || 0;
  if (n > 0) return '<span style="background:var(--' + color + '-light);color:var(--' + color + ');padding:2px 8px;border-radius:12px;font-size:0.78rem;font-weight:700;">' + n + '</span>';
  return '<span style="color:var(--text-3);font-size:0.78rem;">—</span>';
}

function renderComercios() {
  const q = document.getElementById('search-comercios').value.toLowerCase();
  // '' -> sin filtro (cualquier valor no numérico, incluido vacío, se ignora).
  // Filtro independiente de los chips de plan/estado -- se combina con
  // cualquiera de ellos y con la búsqueda por texto, igual que ya hace la
  // búsqueda con los chips.
  const minSeguidoresRaw = document.getElementById('min-seguidores-comercios').value;
  const minSeguidores = minSeguidoresRaw === '' ? null : parseInt(minSeguidoresRaw, 10);
  const ahora = new Date();
  const lista = todosComercios.filter(c => {
    const plan = c.plan_suscripcion || 'free';
    const ph = c.plan_hasta ? (c.plan_hasta.toDate ? c.plan_hasta.toDate() : new Date(c.plan_hasta)) : null;
    const dias = ph ? Math.ceil((ph - ahora) / 86400000) : null;
    if (filtroCom === 'free'         && plan !== 'free') return false;
    if (filtroCom === 'pro'          && plan !== 'pro') return false;
    if (filtroCom === 'multi'        && plan !== 'multi') return false;
    if (filtroCom === 'caducado'     && !(dias !== null && dias < 0)) return false;
    if (filtroCom === 'vence-pronto' && !(dias !== null && dias >= 0 && dias <= 7)) return false;
    if (filtroCom === 'con-boosts4h'  && !((c.boosts_4h  || 0) > 0)) return false;
    if (filtroCom === 'con-boosts24h' && !((c.boosts_24h || 0) > 0)) return false;
    if (filtroCom === 'saturados'     && !c.saturado) return false;
    if (filtroCom === 'sin-verificar' && c.email_verificado !== false) return false;
    // Filtra por seguidores VECINOS, no por el agregado -- la idea de este
    // filtro es encontrar comercios con alcance real entre vecinos, no
    // comercios que se siguen entre sí.
    if (minSeguidores !== null && !Number.isNaN(minSeguidores) && (c.seguidores_vecino || 0) < minSeguidores) return false;
    if (q && !`${c.nombre_comercio} ${c.cif_nif} ${c.email}`.toLowerCase().includes(q)) return false;
    return true;
  });
  lista.sort((a, b) => (b.seguidores_vecino || 0) - (a.seguidores_vecino || 0));

  const el = document.getElementById('tabla-comercios');
  const notaSaturados = filtroCom === 'saturados' ? ` (≥${umbralSaturacionFree} días saturado)` : '';
  const notaSeguidores = (minSeguidores !== null && !Number.isNaN(minSeguidores)) ? ` · al menos ${minSeguidores} seguidores vecinos` : '';
  if (!lista.length) { el.innerHTML = `<div class="empty">No se encontraron comercios${notaSaturados}${notaSeguidores}</div>`; return; }

  el.innerHTML = `
    <div style="padding:8px 20px;font-size:0.78rem;color:var(--text-2);border-bottom:1px solid var(--border);">
      ${lista.length} comercio${lista.length !== 1 ? 's' : ''}
      ${filtroCom !== 'todos' ? ` · filtro: <strong>${filtroCom}</strong>${notaSaturados}` : ''}${notaSeguidores}
      · ordenado por seguidores vecinos
    </div>
    <div style="overflow-x:auto;">
    <table style="min-width:1100px;">
      <thead><tr><th>Comercio</th><th>Categoría</th><th>Plan</th><th>Vencimiento</th><th>Stripe</th><th style="text-align:center;">Boosts 4h</th><th style="text-align:center;">Boosts 24h</th><th style="text-align:center;">Seg. vecinos</th><th style="text-align:center;">Seg. comercios</th><th style="text-align:center;">Siguiendo</th><th>Registro</th><th style="text-align:center;">Regalo</th><th>Acciones</th></tr></thead>
      <tbody>${lista.map(c => {
        const plan = c.plan_suscripcion || 'free';
        const vi = plan !== 'free' ? vencInfo(c.plan_hasta) : { texto: '—', clase: '' };
        const tieneStripe = !!c.ultimo_pago_stripe;
        const cancelada = !!c.subscription_cancelada;
        const stripeTag = tieneStripe
          ? `<span style="font-size:0.72rem;padding:2px 6px;border-radius:4px;background:${cancelada ? 'var(--red-light)' : 'var(--green-light)'};color:${cancelada ? 'var(--red)' : 'var(--green)'};">${cancelada ? 'Cancelada' : 'Activa'}</span>`
          : '<span style="font-size:0.72rem;color:var(--text-3);">Manual</span>';
        return `<tr>
          <td><div style="font-weight:500">${escapeHtml(c.nombre_comercio) || '—'}</div><div style="font-size:0.75rem;color:var(--text-2)">${escapeHtml(c.email) || '—'}</div><div style="font-size:0.75rem;color:var(--text-3)">${escapeHtml(c.telefono) || '—'}</div></td>
          <td style="color:var(--text-2);font-size:0.83rem">${escapeHtml(c.categoria) || '—'}</td>
          <td><span class="badge ${plan}">${plan.toUpperCase()}</span>${c.saturado ? `<div style="margin-top:4px;"><span style="font-size:0.7rem;padding:2px 6px;border-radius:4px;background:var(--red-light);color:var(--red);font-weight:600;">Saturado ${c.diasSaturado} de ${c.diasDesdeAlta}d</span></div>` : ''}${c.email_verificado === false ? `<div style="margin-top:4px;"><span style="font-size:0.7rem;padding:2px 6px;border-radius:4px;background:var(--red-light);color:var(--red);font-weight:600;">Sin verificar · ${timeAgo(c.verificacion_email_enviado_en || c.creado_en)}</span></div>` : ''}</td>
          <td><span class="${vi.clase}">${vi.texto}</span></td>
          <td>${stripeTag}</td>
          <td style="text-align:center;">${badgeBoost(c.boosts_4h, 'orange')}</td>
          <td style="text-align:center;">${badgeBoost(c.boosts_24h, 'blue')}</td>
          <td style="text-align:center;font-size:0.85rem;font-weight:600;">${c.seguidores_vecino || 0}</td>
          <td style="text-align:center;font-size:0.85rem;color:var(--text-2);">${c.seguidores_comercio || 0}</td>
          <td style="text-align:center;font-size:0.85rem;">${c.seguidos_count || 0}</td>
          <td style="font-size:0.8rem;color:var(--text-2)">${formatDate(c.creado_en)}</td>
          <td style="text-align:center;"><input type="checkbox" ${c.regalo_entregado ? 'checked' : ''} onchange="toggleRegalo('${c.id}', this.checked)" title="Regalo entregado"></td>
          <td><button class="btn-sm" onclick="abrirModalComercio('${c.id}')">Gestionar</button></td>
        </tr>`;
      }).join('')}</tbody>
    </table>
    </div>`;
}

// ── MODAL COMERCIO ──
let comercioModalId = null;

async function abrirModalComercio(id) {
  const c = todosComercios.find(x => x.id === id);
  if (!c) return;
  comercioModalId = id;

  document.getElementById('modal-comercio-nombre').textContent = c.nombre_comercio || '—';
  document.getElementById('modal-comercio-cat').textContent    = c.categoria || '';
  document.getElementById('mc-cif').textContent    = c.cif_nif || '—';
  document.getElementById('mc-tel').textContent    = c.telefono || '—';
  document.getElementById('mc-email').textContent  = c.email || '—';
  document.getElementById('mc-barrio').textContent = c.barrio || '—';
  document.getElementById('mc-dir').textContent    = c.direccion || '—';
  document.getElementById('mc-reg').textContent        = formatDate(c.creado_en);
  document.getElementById('mc-seguidores').textContent = `${c.seguidores_vecino || 0} vecinos · ${c.seguidores_comercio || 0} comercios`;
  document.getElementById('mc-siguiendo').textContent  = c.seguidos_count   || 0;
  document.getElementById('mc-regalo').checked = !!c.regalo_entregado;

  const plan = c.plan_suscripcion || 'free';
  const tieneStripe = !!c.ultimo_pago_stripe;
  const cancelada = !!c.subscription_cancelada;
  document.getElementById('mc-plan').textContent = plan.toUpperCase() +
    (tieneStripe ? (cancelada ? ' · Stripe cancelada' : ' · Stripe activa') : ' · Manual');
  const vi = plan !== 'free' ? vencInfo(c.plan_hasta) : { texto: '—', clase: '' };
  const mcVence = document.getElementById('mc-vence');
  mcVence.textContent = vi.texto;
  mcVence.className   = vi.clase;

  // Stats de publicaciones
  try {
    const pubsSnap = await db.collection('Publicaciones')
      .where('comercio_id', '==', id).get();
    let vistas = 0, clics = 0;
    pubsSnap.docs.forEach(d => {
      vistas += d.data().vistas || 0;
      clics  += d.data().clics  || 0;
    });
    const statsEl = document.getElementById('mc-stats');
    if (statsEl) {
      statsEl.innerHTML = `<span style="font-size:0.8rem;color:var(--text-2)">${pubsSnap.size} pubs · ${vistas} vistas · ${clics} clics</span>`;
    }
  } catch (_) {}

  // Mostrar/ocultar botones según si tiene Stripe activo
  const btnCambiarPlan = document.getElementById('mc-btns-plan');
  if (btnCambiarPlan) {
    if (tieneStripe && (plan === 'pro' || plan === 'multi')) {
      btnCambiarPlan.innerHTML = `
        <div style="padding:10px 12px;background:var(--orange-light);border-radius:8px;font-size:0.82rem;color:var(--orange);">
          ⚠️ Este comercio está en el ciclo de Stripe. El plan se gestiona automáticamente.<br>
          <span style="font-size:0.78rem;color:var(--text-2);">Usa el dashboard de Stripe para modificar la suscripción.</span>
        </div>`;
    } else {
      btnCambiarPlan.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:8px;">
          <button class="btn-secondary" style="width:100%;text-align:left;padding:11px 16px;display:flex;align-items:center;gap:10px;" onclick="cambiarPlanComercio('free')">
            <span style="width:10px;height:10px;border-radius:50%;background:var(--text-3);flex-shrink:0;"></span>Cambiar a <strong>Free</strong>
          </button>
          <button class="btn-secondary" style="width:100%;text-align:left;padding:11px 16px;display:flex;align-items:center;gap:10px;" onclick="cambiarPlanComercio('pro')">
            <span style="width:10px;height:10px;border-radius:50%;background:var(--blue);flex-shrink:0;"></span>Activar <strong>Escaparate Pro</strong> (+30 días)
          </button>
          <button class="btn-secondary" style="width:100%;text-align:left;padding:11px 16px;display:flex;align-items:center;gap:10px;" onclick="cambiarPlanComercio('multi')">
            <span style="width:10px;height:10px;border-radius:50%;background:var(--orange);flex-shrink:0;"></span>Activar <strong>Multi-Barrio</strong> (+30 días)
          </button>
          ${plan !== 'free' ? `
          <button class="btn-secondary" style="width:100%;text-align:left;padding:11px 16px;display:flex;align-items:center;gap:10px;" onclick="renovarPlanComercio()">
            <span style="font-size:1rem;line-height:1;">🔄</span>
            <span style="font-weight:500;">+30 días al plan actual</span>
          </button>` : ''}
          <button class="btn-secondary" style="width:100%;text-align:left;padding:11px 16px;display:flex;align-items:center;gap:10px;border-color:var(--orange);" onclick="activarPilotoComercio()">
            <span style="font-size:1rem;line-height:1;">🚀</span>
            <span style="color:var(--orange);font-weight:500;">Piloto — hasta <strong>${fechaLimitePioneroTexto()}</strong></span>
          </button>
        </div>`;
    }
  }

  // Sección monedero de boosts
  const mcBoosts = document.getElementById('mc-btns-boosts');
  if (mcBoosts) {
    const b4h  = c.boosts_4h  || 0;
    const b24h = c.boosts_24h || 0;
    mcBoosts.innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
        <div style="padding:12px;background:var(--orange-light);border-radius:10px;text-align:center;">
          <div style="font-size:0.72rem;color:var(--orange);font-weight:500;margin-bottom:2px;">Boosts 4h</div>
          <div style="font-size:1.6rem;font-weight:700;color:var(--orange);" id="mc-b4h-val">${b4h}</div>
        </div>
        <div style="padding:12px;background:var(--blue-light);border-radius:10px;text-align:center;">
          <div style="font-size:0.72rem;color:var(--blue);font-weight:500;margin-bottom:2px;">Boosts 24h</div>
          <div style="font-size:1.6rem;font-weight:700;color:var(--blue);" id="mc-b24h-val">${b24h}</div>
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <select id="mc-boost-tipo" style="padding:7px 10px;border:1.5px solid var(--border);border-radius:8px;font-size:0.85rem;background:var(--surface);">
          <option value="4h">Boosts 4h</option>
          <option value="24h">Boosts 24h</option>
        </select>
        <input type="number" id="mc-boost-cantidad" value="5" min="1" max="100"
          style="width:70px;padding:7px 10px;border:1.5px solid var(--border);border-radius:8px;font-size:0.85rem;background:var(--surface);">
        <button class="btn-secondary" onclick="ajustarBoosts(1)" style="padding:7px 14px;">
          <span style="color:var(--green);font-weight:700;">+ Añadir</span>
        </button>
        <button class="btn-secondary" onclick="ajustarBoosts(-1)" style="padding:7px 14px;">
          <span style="color:var(--red);font-weight:700;">− Restar</span>
        </button>
      </div>`;
  }

  document.getElementById('modal-comercio').classList.add('open');
}

function cerrarModalComercio() {
  document.getElementById('modal-comercio').classList.remove('open');
  comercioModalId = null;
  // Refrescar aquí, no en cada acción del modal por separado -- ajustarBoosts
  // y toggleRegalo dejan el modal abierto tras actuar (para poder repetir la
  // acción sin reabrir), así que su cambio no llegaba nunca a la tabla de
  // atrás hasta cerrar. Las demás acciones (cambiar plan, renovar, piloto,
  // eliminar) ya llamaban a renderComercios() por su cuenta antes de esto --
  // llamarlo aquí también es inofensivo (incluida la comprobación por si el
  // filtro de bajas/retención está activo, que usa una tabla distinta).
  if (filtroCom !== 'bajas' && filtroCom !== 'retencion') renderComercios();
}

// Campo manual, sin ninguna lógica automática detrás -- el admin lo marca a
// mano cuando entrega el regalo a un comercio premiado por seguidores.
async function toggleRegalo(id, checked) {
  try {
    await db.collection('comercios').doc(id).update({ regalo_entregado: checked });
    const idx = todosComercios.findIndex(x => x.id === id);
    if (idx >= 0) todosComercios[idx].regalo_entregado = checked;
    if (comercioModalId === id) {
      const mcRegalo = document.getElementById('mc-regalo');
      if (mcRegalo) mcRegalo.checked = checked;
    }
    toast(checked ? 'Marcado como regalo entregado' : 'Desmarcado', 'success');
  } catch (e) {
    toast('Error al actualizar: ' + e.message, 'error');
  }
}

async function ajustarBoosts(signo) {
  if (!comercioModalId) return;
  const tipo = document.getElementById('mc-boost-tipo').value;
  const cantidad = parseInt(document.getElementById('mc-boost-cantidad').value) || 1;
  const delta = signo * cantidad;
  const field = tipo === '4h' ? 'boosts_4h' : 'boosts_24h';
  const label = tipo === '4h' ? 'boosts 4h' : 'boosts 24h';
  const accion = signo > 0 ? 'añadir' : 'restar';

  // Verificar que no quede negativo al restar
  const c = todosComercios.find(x => x.id === comercioModalId);
  if (signo < 0) {
    const actual = (tipo === '4h' ? c?.boosts_4h : c?.boosts_24h) || 0;
    if (actual + delta < 0) {
      toast(`No se puede restar más de los ${actual} ${label} disponibles`, 'error');
      return;
    }
  }

  if (!confirm(`¿${accion.charAt(0).toUpperCase() + accion.slice(1)} ${cantidad} ${label} al monedero de ${c?.nombre_comercio}?`)) return;

  try {
    await db.collection('comercios').doc(comercioModalId).update({
      [field]: firebase.firestore.FieldValue.increment(delta),
    });
    // Actualizar cache local
    const idx = todosComercios.findIndex(x => x.id === comercioModalId);
    if (idx >= 0) todosComercios[idx][field] = (todosComercios[idx][field] || 0) + delta;

    // Actualizar contadores en el modal
    const nuevoValor = ((tipo === '4h' ? todosComercios[idx]?.boosts_4h : todosComercios[idx]?.boosts_24h) || 0);
    const elVal = document.getElementById(tipo === '4h' ? 'mc-b4h-val' : 'mc-b24h-val');
    if (elVal) elVal.textContent = nuevoValor;

    toast(`${signo > 0 ? '+' : ''}${delta} ${label} ${signo > 0 ? 'añadidos' : 'restados'}`, 'success');
  } catch(e) { toast('Error al ajustar boosts: ' + e.message, 'error'); }
}

async function cambiarPlanComercio(plan) {
  if (!comercioModalId || !confirm(`¿Cambiar el plan a ${plan.toUpperCase()}?`)) return;
  const c = todosComercios.find(x => x.id === comercioModalId);
  // Bloquear si tiene Stripe activo (pago real o reserva/suscripción en curso)
  if (c && (c.ultimo_pago_stripe || c.stripe_subscription_id) && (c.plan_suscripcion === 'pro' || c.plan_suscripcion === 'multi')) {
    toast('Comercio en ciclo Stripe — usa el dashboard de Stripe', 'error');
    return;
  }
  try {
    // Igual que en la renovación por Stripe: sumar 30 días sobre plan_hasta
    // actual si sigue vigente, para no perder días.
    let hasta = null;
    if (plan !== 'free') {
      const ph = c?.plan_hasta ? (c.plan_hasta.toDate ? c.plan_hasta.toDate() : new Date(c.plan_hasta)) : new Date();
      const base = ph > new Date() ? ph : new Date();
      hasta = new Date(base.getTime() + 30 * 86400000);
    }
    // subscription_cancelada:false solo al conceder un plan de pago -- si no,
    // un comercio reactivado desde aquí se quedaba para siempre en el
    // filtro "Bajas" del panel aunque volviera a estar activo.
    const updateData = {
      plan_suscripcion: plan,
      estado_pago: plan !== 'free',
      plan_hasta: hasta ? firebase.firestore.Timestamp.fromDate(hasta) : null,
    };
    if (plan !== 'free') {
      updateData.subscription_cancelada = false;
    } else {
      // Pasar a Free manualmente deja el comercio como si nunca hubiera
      // tenido un plan de pago -- sin esto, campos de un ciclo Stripe
      // anterior (o de una bajada automática previa) se quedaban colgando
      // sin ningún efecto real hoy, pero listos para confundir en el futuro
      // si el comercio vuelve a contratar. bajado_a_free/_motivo también se
      // limpian: si quedaban de una bajada automática anterior a este cambio
      // manual, no deben seguir disparando el banner rojo de "plan
      // finalizado" en la app -- el guardado de NO ponerlos aquí (decisión
      // deliberada, ver CLAUDE.md) sigue aplicando igual, esto solo limpia
      // restos de un ciclo previo.
      updateData.stripe_subscription_id = firebase.firestore.FieldValue.delete();
      updateData.ultimo_pago_stripe = firebase.firestore.FieldValue.delete();
      updateData.subscription_cancelada = firebase.firestore.FieldValue.delete();
      updateData.aviso_vencimiento_enviado = firebase.firestore.FieldValue.delete();
      updateData.bajado_a_free = firebase.firestore.FieldValue.delete();
      updateData.bajado_a_free_motivo = firebase.firestore.FieldValue.delete();
    }
    await db.collection('comercios').doc(comercioModalId).update(updateData);
    const idx = todosComercios.findIndex(c => c.id === comercioModalId);
    if (idx >= 0) {
      todosComercios[idx].plan_suscripcion = plan;
      todosComercios[idx].plan_hasta = hasta ? firebase.firestore.Timestamp.fromDate(hasta) : null;
      if (plan !== 'free') {
        todosComercios[idx].subscription_cancelada = false;
      } else {
        delete todosComercios[idx].stripe_subscription_id;
        delete todosComercios[idx].ultimo_pago_stripe;
        delete todosComercios[idx].subscription_cancelada;
        delete todosComercios[idx].aviso_vencimiento_enviado;
        delete todosComercios[idx].bajado_a_free;
        delete todosComercios[idx].bajado_a_free_motivo;
      }
    }
    toast('Plan actualizado', 'success');
    cerrarModalComercio();
    renderComercios();
  } catch (e) { toast('Error al cambiar plan', 'error'); }
}

async function renovarPlanComercio() {
  if (!comercioModalId) return;
  const c = todosComercios.find(x => x.id === comercioModalId);
  if (!c) return;

  // Bloquear si tiene Stripe activo (pago real o reserva/suscripción en curso)
  if ((c.ultimo_pago_stripe || c.stripe_subscription_id) && (c.plan_suscripcion === 'pro' || c.plan_suscripcion === 'multi')) {
    toast('Comercio en ciclo Stripe — usa el dashboard de Stripe', 'error');
    return;
  }

  const planNombre = c.plan_suscripcion === 'pro' ? 'Escaparate Pro' : 'Multi-Barrio';

  // Mostrar opciones de renovación inline
  const opcion = await new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:9999;display:flex;align-items:center;justify-content:center;';
    overlay.innerHTML = `
      <div style="background:var(--surface);border-radius:16px;padding:24px;width:360px;max-width:90vw;">
        <div style="font-size:1rem;font-weight:600;margin-bottom:4px;">Renovar plan</div>
        <div style="font-size:0.83rem;color:var(--text-2);margin-bottom:16px;">${escapeHtml(c.nombre_comercio)} · ${planNombre}</div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <button data-res="renovar" class="btn-primary" style="padding:11px;">Renovar (+30 días)</button>
          <button data-res="piloto" class="btn-secondary" style="padding:11px;border-color:var(--orange);color:var(--orange);">🚀 Piloto hasta ${fechaLimitePioneroTexto()}</button>
          <button data-res="cancel" class="btn-secondary" style="padding:11px;">Cancelar</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', e => {
      const btn = e.target.closest('button[data-res]');
      if (!btn) return;
      document.body.removeChild(overlay);
      resolve(btn.dataset.res);
    });
  });

  if (!opcion || opcion === 'cancel') return;

  try {
    if (opcion === 'piloto') {
      const hasta = fechaLimitePionero;
      await db.collection('comercios').doc(comercioModalId).update({
        plan_hasta: firebase.firestore.Timestamp.fromDate(hasta),
        estado_pago: true,
        subscription_cancelada: false,
      });
      const idx = todosComercios.findIndex(x => x.id === comercioModalId);
      if (idx >= 0) {
        todosComercios[idx].plan_hasta = firebase.firestore.Timestamp.fromDate(hasta);
        todosComercios[idx].subscription_cancelada = false;
      }
      toast(`Piloto activo hasta el ${fechaLimitePioneroTexto()}`, 'success');
    } else {
      // +30 días desde hoy o desde plan_hasta si está vigente
      const ph = c.plan_hasta ? (c.plan_hasta.toDate ? c.plan_hasta.toDate() : new Date(c.plan_hasta)) : new Date();
      const base = ph > new Date() ? ph : new Date();
      const nuevaHasta = new Date(base.getTime() + 30 * 86400000);
      await db.collection('comercios').doc(comercioModalId).update({
        plan_hasta: firebase.firestore.Timestamp.fromDate(nuevaHasta),
        estado_pago: true,
        subscription_cancelada: false,
      });
      const idx = todosComercios.findIndex(x => x.id === comercioModalId);
      if (idx >= 0) {
        todosComercios[idx].plan_hasta = firebase.firestore.Timestamp.fromDate(nuevaHasta);
        todosComercios[idx].subscription_cancelada = false;
      }
      toast('+30 días añadidos al plan', 'success');
    }
    cerrarModalComercio();
    renderComercios();
  } catch (e) { toast('Error al renovar plan', 'error'); }
}

async function activarPilotoComercio() {
  if (!comercioModalId || !confirm(`¿Activar plan piloto hasta el ${fechaLimitePioneroTexto()}?`)) return;
  const c = todosComercios.find(x => x.id === comercioModalId);
  // Bloquear si tiene Stripe activo (pago real o reserva/suscripción en curso)
  if (c && (c.ultimo_pago_stripe || c.stripe_subscription_id) && (c.plan_suscripcion === 'pro' || c.plan_suscripcion === 'multi')) {
    toast('Comercio en ciclo Stripe — usa el dashboard de Stripe', 'error');
    return;
  }
  try {
    const hasta = fechaLimitePionero;
    await db.collection('comercios').doc(comercioModalId).update({
      plan_suscripcion: 'pro',
      plan_hasta: firebase.firestore.Timestamp.fromDate(hasta),
      estado_pago: true,
      subscription_cancelada: false,
    });
    const idx = todosComercios.findIndex(c => c.id === comercioModalId);
    if (idx >= 0) {
      todosComercios[idx].plan_suscripcion = 'pro';
      todosComercios[idx].plan_hasta = firebase.firestore.Timestamp.fromDate(hasta);
      todosComercios[idx].subscription_cancelada = false;
    }
    toast(`Piloto activo hasta el ${fechaLimitePioneroTexto()}`, 'success');
    cerrarModalComercio();
    renderComercios();
  } catch (e) { toast('Error al activar piloto', 'error'); }
}

// ── BAJAS ─────────────────────────────────────────────────────────────────────
let bajasData = [];

async function cargarBajas() {
  const el = document.getElementById('tabla-comercios');
  el.innerHTML = '<div class="spinner"></div>';
  try {
    const snap = await db.collection('comercios').where('subscription_cancelada', '==', true).get();
    bajasData = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.plan_hasta?.seconds || 0) - (a.plan_hasta?.seconds || 0));
    renderBajas();
  } catch(e) {
    el.innerHTML = '<div class="empty">Error cargando bajas</div>';
  }
}

function renderBajas() {
  const el = document.getElementById('tabla-comercios');
  if (!bajasData.length) { el.innerHTML = '<div class="empty">No hay comercios dados de baja</div>'; return; }
  el.innerHTML = `
    <div style="padding:8px 20px;font-size:0.78rem;color:var(--text-2);border-bottom:1px solid var(--border);">
      ${bajasData.length} baja${bajasData.length !== 1 ? 's' : ''}
    </div>
    <table>
      <thead><tr>
        <th>Comercio</th><th>Plan</th><th>Barrio</th>
        <th>Vence</th><th>Motivo encuesta</th><th>Email enviado</th><th>Acción</th>
      </tr></thead>
      <tbody>${bajasData.map(c => {
        const plan = c.plan_suscripcion || 'free';
        const vi = vencInfo(c.plan_hasta);
        const yaEnviado = !!c.retencion_enviado;
        const motivoLabels = {
          precio: 'Precio alto', resultados: 'Sin resultados',
          tiempo: 'Sin tiempo', canal: 'Otro canal', otro: 'Otro',
        };
        const motivoTexto = c.motivo_baja ? (motivoLabels[c.motivo_baja] || c.motivo_baja) : '—';
        return `<tr>
          <td>
            <div style="font-weight:500">${escapeHtml(c.nombre_comercio) || '—'}</div>
            <div style="font-size:0.75rem;color:var(--text-2)">${escapeHtml(c.email) || '—'}</div>
            <div style="font-size:0.75rem;color:var(--text-3)">${escapeHtml(c.telefono) || '—'}</div>
          </td>
          <td><span class="badge ${plan}">${plan.toUpperCase()}</span></td>
          <td style="font-size:0.83rem;color:var(--text-2)">${escapeHtml(c.barrio) || '—'}</td>
          <td><span class="${vi.clase}" style="font-size:0.8rem;">${vi.texto}</span></td>
          <td style="font-size:0.8rem;${c.motivo_baja ? 'color:var(--orange);font-weight:500' : 'color:var(--text-3)'}">
            ${escapeHtml(motivoTexto)}
            ${c.motivo_baja && c.fecha_encuesta ? `<div style="font-size:0.72rem;color:var(--text-3);font-weight:400;">${formatDate(c.fecha_encuesta)}</div>` : ''}
          </td>
          <td style="font-size:0.8rem;${yaEnviado ? 'color:var(--green)' : 'color:var(--text-3)'}">
            ${yaEnviado ? '✓ ' + formatDate(c.retencion_enviado) : '—'}
          </td>
          <td>
            <button class="btn-sm" id="btn-ret-${c.id}" onclick="enviarEmailRetencion('${c.id}', this)">
              ${yaEnviado ? 'Reenviar' : 'Enviar email'}
            </button>
          </td>
        </tr>`;
      }).join('')}</tbody>
    </table>`;
}

async function enviarEmailRetencion(id, btn) {
  const c = bajasData.find(x => x.id === id);
  if (!c?.email) { toast('Este comercio no tiene email', 'error'); return; }
  if (!confirm(`¿Enviar email de retención a ${c.nombre_comercio} (${c.email})?`)) return;
  btn.disabled = true;
  btn.textContent = 'Enviando...';
  try {
    const fn = firebase.app().functions('europe-west1').httpsCallable('enviarEmailRetencion');
    await fn({ comercioId: id });
    const idx = bajasData.findIndex(x => x.id === id);
    if (idx >= 0) bajasData[idx].retencion_enviado = firebase.firestore.Timestamp.now();
    toast('Email de retención enviado', 'success');
    renderBajas();
  } catch(e) {
    btn.disabled = false;
    btn.textContent = 'Enviar email';
    toast('Error al enviar: ' + (e.message || e), 'error');
  }
}

// ── RETENCIÓN: listado de todos los envíos (uno por cada email enviado) ──────

let retencionesData = [];

async function cargarRetenciones() {
  const el = document.getElementById('tabla-comercios');
  el.innerHTML = '<div class="spinner"></div>';
  try {
    const snap = await db.collection('envios_retencion').orderBy('enviado_en', 'desc').get();
    retencionesData = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderRetenciones();
  } catch (e) {
    el.innerHTML = '<div class="empty">Error cargando envíos de retención</div>';
  }
}

function renderRetenciones() {
  const el = document.getElementById('tabla-comercios');
  if (!retencionesData.length) { el.innerHTML = '<div class="empty">No hay envíos de retención</div>'; return; }
  const motivoLabels = {
    precio: 'Precio alto', resultados: 'Sin resultados',
    tiempo: 'Sin tiempo', canal: 'Otro canal', otro: 'Otro',
  };
  el.innerHTML = `
    <div style="padding:8px 20px;font-size:0.78rem;color:var(--text-2);border-bottom:1px solid var(--border);">
      ${retencionesData.length} envío${retencionesData.length !== 1 ? 's' : ''}
    </div>
    <table>
      <thead><tr>
        <th>Comercio</th><th>Plan</th><th>Barrio</th>
        <th>Vence</th><th>Motivo encuesta</th><th>Email enviado</th><th>Acción</th>
      </tr></thead>
      <tbody>${retencionesData.map(r => {
        // El comercio puede haberse borrado desde el envío; si sigue existiendo,
        // Plan/Barrio/Vence reflejan su estado actual (no una foto fija del envío)
        const c = todosComercios.find(x => x.id === r.comercio_id);
        const plan = c?.plan_suscripcion || '—';
        const barrio = c?.barrio || r.barrio || '—';
        const vi = c ? vencInfo(c.plan_hasta) : { texto: '—', clase: '' };
        const motivoTexto = r.motivo ? (motivoLabels[r.motivo] || r.motivo) : '—';
        return `<tr>
          <td>
            <div style="font-weight:500">${escapeHtml(r.nombre_comercio || c?.nombre_comercio) || '—'}</div>
            <div style="font-size:0.75rem;color:var(--text-2)">${escapeHtml(r.email || c?.email) || '—'}</div>
            <div style="font-size:0.75rem;color:var(--text-3)">${escapeHtml(c?.telefono) || '—'}</div>
          </td>
          <td>${plan !== '—' ? `<span class="badge ${plan}">${plan.toUpperCase()}</span>` : '—'}</td>
          <td style="font-size:0.83rem;color:var(--text-2)">${escapeHtml(barrio)}</td>
          <td><span class="${vi.clase}" style="font-size:0.8rem;">${vi.texto}</span></td>
          <td style="font-size:0.8rem;${r.motivo ? 'color:var(--orange);font-weight:500' : 'color:var(--text-3)'}">
            ${escapeHtml(motivoTexto)}
            ${r.motivo && r.fecha_respuesta ? `<div style="font-size:0.72rem;color:var(--text-3);font-weight:400;">${formatDate(r.fecha_respuesta)}</div>` : ''}
          </td>
          <td style="font-size:0.8rem;color:var(--green);">
            ✓ ${formatDate(r.enviado_en)}
          </td>
          <td>
            <button class="btn-sm" onclick="reenviarDesdeRetencion('${r.comercio_id}', this)">Reenviar</button>
          </td>
        </tr>`;
      }).join('')}</tbody>
    </table>`;
}

async function reenviarDesdeRetencion(comercioId, btn) {
  if (!confirm('¿Reenviar email de retención a este comercio?')) return;
  btn.disabled = true;
  btn.textContent = 'Enviando...';
  try {
    const fn = firebase.app().functions('europe-west1').httpsCallable('enviarEmailRetencion');
    await fn({ comercioId });
    toast('Email de retención enviado', 'success');
    cargarRetenciones();
  } catch (e) {
    btn.disabled = false;
    btn.textContent = 'Reenviar';
    toast('Error al enviar: ' + (e.message || e), 'error');
  }
}


async function eliminarComercioModal() {
  if (!comercioModalId) return;
  const c = todosComercios.find(x => x.id === comercioModalId);
  if (c?.stripe_subscription_id) {
    alert(`No se puede eliminar "${c.nombre_comercio}" porque tiene un plan activo en Stripe.\n\nPrimero cancela la suscripción desde el panel de Stripe o desde la ficha del comercio, y una vez cancelada podrás eliminar el comercio.`);
    return;
  }
  if (!confirm(`¿Eliminar el comercio "${c?.nombre_comercio}"?\n\nSe eliminarán:\n• Todas sus publicaciones, estadísticas y fotos\n• Su fachada\n• Sus solicitudes\n• Su cuenta de usuario y Auth\n• Se eliminará de la lista de amigos de todos los vecinos\n\nLas facturas se conservan. Esta acción no se puede deshacer.`)) return;
  try {
    const eliminar = firebase.app().functions('europe-west1').httpsCallable('eliminarComercioCompleto');
    await eliminar({ comercioId: comercioModalId });
    todosComercios = todosComercios.filter(x => x.id !== comercioModalId);
    cerrarModalComercio();
    renderComercios();
    toast('Comercio eliminado completamente', 'success');
  } catch (e) {
    console.error('Error eliminando comercio:', e);
    toast('Error al eliminar: ' + (e.message || e), 'error');
  }
}
