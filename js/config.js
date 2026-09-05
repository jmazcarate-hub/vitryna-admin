const BOOST_SLOTS_INFO = [
  { slot: 'boost4h_5',   label: 'Boost 4h — pack 5',   campoImporte: 'precio_boost4h_5',   defecto: 5.90 },
  { slot: 'boost4h_10',  label: 'Boost 4h — pack 10',  campoImporte: 'precio_boost4h_10',  defecto: 9.90 },
  { slot: 'boost4h_30',  label: 'Boost 4h — pack 30',  campoImporte: 'precio_boost4h_30',  defecto: 28.90 },
  { slot: 'boost24h_5',  label: 'Boost 24h — pack 5',  campoImporte: 'precio_boost24h_5',  defecto: 9.90 },
  { slot: 'boost24h_10', label: 'Boost 24h — pack 10', campoImporte: 'precio_boost24h_10', defecto: 16.90 },
  { slot: 'boost24h_30', label: 'Boost 24h — pack 30', campoImporte: 'precio_boost24h_30', defecto: 47.90 },
];

async function loadConfig() {
  const el = document.getElementById('config-content');
  el.innerHTML = '<div class="spinner"></div>';
  try {
    const [parDoc, emDoc] = await Promise.all([
      db.collection('config').doc('parametros').get(),
      db.collection('config').doc('emisor').get(),
    ]);
    const p = parDoc.data() || {};
    const e = emDoc.data() || {};

    el.innerHTML = `
      <div class="config-section">
        <div class="config-section-title">Parámetros de la app</div>
        <div class="config-section-desc">Afectan al comportamiento en tiempo real. Los cambios se reflejan en la app de forma inmediata.</div>
        <div class="config-block">
          <div class="config-field">
            <div class="config-field-info"><div class="config-field-label">Límite publicaciones plan Free</div><div class="config-field-desc">Máximo de publicaciones activas simultáneas para usuarios gratuitos</div></div>
            <input type="number" class="config-input" id="cfg-limite-free" value="${p.limite_pubs_free ?? 2}" min="1" max="20">
          </div>
          <div class="config-field">
            <div class="config-field-info"><div class="config-field-label">Días de vida de publicaciones</div><div class="config-field-desc">Una publicación desaparece del feed pasados estos días</div></div>
            <input type="number" class="config-input" id="cfg-dias-vida" value="${p.dias_vida_publicacion ?? 7}" min="1" max="60">
          </div>
          <div class="config-field">
            <div class="config-field-info"><div class="config-field-label">Radio máximo del feed (km)</div><div class="config-field-desc">Distancia máxima que puede seleccionar un vecino en el slider</div></div>
            <input type="number" class="config-input" id="cfg-radio" value="${p.radio_max_km ?? 3}" min="0.5" max="20" step="0.5">
          </div>
          <div class="config-field">
            <div class="config-field-info"><div class="config-field-label">Borrado automático de publicaciones (días)</div><div class="config-field-desc">Publicaciones caducadas hace más de estos días se borran cada noche consolidando sus stats</div></div>
            <input type="number" class="config-input" id="cfg-dias-limpieza" value="${p.dias_limpieza_publicaciones ?? 60}" min="1" max="365">
          </div>
          <div class="config-field">
            <div class="config-field-info"><div class="config-field-label">Días saturado para upsell (Comercios)</div><div class="config-field-desc">Panel → Comercios → filtro "Free saturados" solo marca comercios con al menos estos días con publicaciones al límite</div></div>
            <input type="number" class="config-input" id="cfg-dias-saturacion" value="${p.dias_saturacion_free ?? 10}" min="1" max="60">
          </div>
          <div class="config-field">
            <div class="config-field-info"><div class="config-field-label">Días saturado para email de invitación a Pro</div><div class="config-field-desc">A partir de estos días saturado (no necesariamente seguidos) se envía un único email invitando a pasar a Pro, hasta que el comercio cambie de plan</div></div>
            <input type="number" class="config-input" id="cfg-dias-saturacion-email" value="${p.dias_saturacion_email_pro ?? 21}" min="1" max="90">
          </div>
          <div class="config-field">
            <div class="config-field-info"><div class="config-field-label">Umbral Multi-Barrio</div><div class="config-field-desc">Nº mínimo de comercios con el mismo CIF en Pro/Multi para activar (o mantener) el plan Multi-Barrio</div></div>
            <input type="number" class="config-input" id="cfg-umbral-multi" value="${p.umbral_multi ?? 5}" min="2" max="50">
          </div>
          <div class="config-field">
            <div class="config-field-info"><div class="config-field-label">Vencimiento Plan Pionero</div><div class="config-field-desc">Tope del Pro gratis para pioneros, y del periodo de prueba general (30 días o hasta esta fecha, lo que llegue antes). Al retrasarse el lanzamiento, cambiar aquí no requiere tocar código ni republicar la app.</div></div>
            <input type="date" class="config-input" id="cfg-pionero-hasta" value="${fechaInputValue(p.pionero_plan_hasta)}">
          </div>
        </div>
      </div>

      <div class="config-section">
        <div class="config-section-title">Cambiar precio de un plan</div>
        <div class="config-section-desc">
          <strong>Procedimiento:</strong> escribe el nuevo importe en euros y pulsa "Aplicar nuevo precio". Un solo botón hace las tres cosas
          en orden: 1) crea el Price nuevo en Stripe (nunca se edita uno existente, son inmutables), 2) lo guarda como precio activo
          del plan, y 3) migra a él todas las suscripciones que ya estaban activas (efecto en la próxima renovación de cada una, sin
          cobro adicional ahora mismo). No hace falta entrar en el Dashboard de Stripe ni copiar ningún ID a mano.
        </div>
        <div class="config-block">
          <div class="config-field">
            <div class="config-field-info"><div class="config-field-label">Escaparate Pro (€/mes)</div><div class="config-field-desc">Precio actual: ${Number(p.precio_plan_pro ?? 19.90).toFixed(2)} €</div></div>
            <div style="display:flex;gap:10px;align-items:center;">
              <input type="number" class="config-input" id="cfg-nuevo-precio-pro" step="0.01" min="0.01" placeholder="Nuevo importe">
              <button class="btn-primary" onclick="cambiarPrecioPlan('pro')">Aplicar nuevo precio</button>
            </div>
          </div>
          <div class="config-field">
            <div class="config-field-info"><div class="config-field-label">Multi-Barrio (€/comercio/mes)</div><div class="config-field-desc">Precio actual: ${Number(p.precio_plan_multi ?? 15.98).toFixed(2)} €</div></div>
            <div style="display:flex;gap:10px;align-items:center;">
              <input type="number" class="config-input" id="cfg-nuevo-precio-multi" step="0.01" min="0.01" placeholder="Nuevo importe">
              <button class="btn-primary" onclick="cambiarPrecioPlan('multi')">Aplicar nuevo precio</button>
            </div>
          </div>
        </div>
        <div id="cfg-cambiar-precio-msg" style="font-size:0.82rem;margin-top:10px;"></div>
      </div>

      <div class="config-section">
        <div class="config-section-title">IDs de precios en Stripe (avanzado)</div>
        <div class="config-section-desc">
          Uso manual, para casos que el flujo de arriba no cubre (reutilizar un Price ya existente, boosts, etc.). Cada Price de
          Stripe es inmutable: para cambiar un importe hay que crear un Price nuevo en el
          <a href="https://dashboard.stripe.com/prices" target="_blank" rel="noopener">Dashboard de Stripe</a>
          y pegar aquí su ID, o generarlo desde arriba y verlo reflejado aquí. Guardar aquí un ID nuevo <strong>no actualiza las
          suscripciones ya activas</strong> — usa el botón correspondiente más abajo para migrarlas, o el flujo de arriba.
        </div>
        <div class="config-block">
          <div class="config-field"><div class="config-field-info"><div class="config-field-label">Escaparate Pro</div></div><input type="text" class="config-input wide" id="cfg-price-pro" value="${p.stripe_price_pro || ''}" placeholder="price_..."></div>
          <div class="config-field"><div class="config-field-info"><div class="config-field-label">Multi-Barrio</div><div class="config-field-desc">Se activa automáticamente, no se elige desde la app</div></div><input type="text" class="config-input wide" id="cfg-price-multi" value="${p.stripe_price_multi || ''}" placeholder="price_..."></div>
          <div class="config-field"><div class="config-field-info"><div class="config-field-label">Boost 4h — pack 5</div></div><input type="text" class="config-input wide" id="cfg-price-b4h-5" value="${p.stripe_price_boost4h_5 || ''}" placeholder="price_..."></div>
          <div class="config-field"><div class="config-field-info"><div class="config-field-label">Boost 4h — pack 10</div></div><input type="text" class="config-input wide" id="cfg-price-b4h-10" value="${p.stripe_price_boost4h_10 || ''}" placeholder="price_..."></div>
          <div class="config-field"><div class="config-field-info"><div class="config-field-label">Boost 4h — pack 30</div></div><input type="text" class="config-input wide" id="cfg-price-b4h-30" value="${p.stripe_price_boost4h_30 || ''}" placeholder="price_..."></div>
          <div class="config-field"><div class="config-field-info"><div class="config-field-label">Boost 24h — pack 5</div></div><input type="text" class="config-input wide" id="cfg-price-b24h-5" value="${p.stripe_price_boost24h_5 || ''}" placeholder="price_..."></div>
          <div class="config-field"><div class="config-field-info"><div class="config-field-label">Boost 24h — pack 10</div></div><input type="text" class="config-input wide" id="cfg-price-b24h-10" value="${p.stripe_price_boost24h_10 || ''}" placeholder="price_..."></div>
          <div class="config-field"><div class="config-field-info"><div class="config-field-label">Boost 24h — pack 30</div></div><input type="text" class="config-input wide" id="cfg-price-b24h-30" value="${p.stripe_price_boost24h_30 || ''}" placeholder="price_..."></div>
        </div>
        <div style="background:#FFF7E0;border:1.5px solid var(--yellow,#FFAA00);border-radius:10px;padding:14px 16px;margin-top:16px;">
          <div style="font-size:0.85rem;color:var(--text-1);line-height:1.5;margin-bottom:10px;">
            Si has pegado aquí un ID de Price a mano (en vez de usar el flujo de arriba) y quieres pasar a él las suscripciones
            que ya estaban activas: guarda primero con "Guardar configuración" y después pulsa el botón del plan correspondiente.
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button class="btn-secondary" onclick="migrarPreciosActivos('pro')">Migrar todos los Pro activos al precio guardado</button>
            <button class="btn-secondary" onclick="migrarPreciosActivos('multi')">Migrar todos los Multi activos al precio guardado</button>
          </div>
          <div id="cfg-migrar-msg" style="font-size:0.82rem;margin-top:10px;"></div>
        </div>
      </div>

      <div class="config-section">
        <div class="config-section-title">Cambiar precio de un boost</div>
        <div class="config-section-desc">
          Mismo procedimiento que los planes: escribe el importe nuevo y pulsa "Aplicar". Crea el Price en Stripe y lo guarda
          en un solo paso — sin migración, un boost es un pago único (no una suscripción), así que ya se usa en la siguiente
          compra sin nada más que hacer.
        </div>
        <div class="config-block">
          ${BOOST_SLOTS_INFO.map(b => `
          <div class="config-field">
            <div class="config-field-info"><div class="config-field-label">${b.label}</div><div class="config-field-desc">Precio actual: ${Number(p[b.campoImporte] ?? b.defecto).toFixed(2)} €</div></div>
            <div style="display:flex;gap:10px;align-items:center;">
              <input type="number" class="config-input" id="cfg-nuevo-precio-${b.slot}" step="0.01" min="0.01" placeholder="Nuevo importe">
              <button class="btn-primary" onclick="cambiarPrecioBoost('${b.slot}')">Aplicar</button>
            </div>
          </div>`).join('')}
        </div>
        <div id="cfg-cambiar-boost-msg" style="font-size:0.82rem;margin-top:10px;"></div>
      </div>

      <div class="config-section">
        <div class="config-section-title">Datos del emisor (vitryna)</div>
        <div class="config-section-desc">Aparecen como emisor en todas las facturas generadas</div>
        <div class="config-block">
          <div class="config-field"><div class="config-field-info"><div class="config-field-label">Razón social</div></div><input type="text" class="config-input wide" id="cfg-razon-social" value="${e.razon_social || ''}"></div>
          <div class="config-field"><div class="config-field-info"><div class="config-field-label">CIF</div></div><input type="text" class="config-input" id="cfg-cif" value="${e.cif || ''}"></div>
          <div class="config-field"><div class="config-field-info"><div class="config-field-label">Dirección fiscal</div></div><input type="text" class="config-input wide" id="cfg-direccion" value="${e.direccion || ''}"></div>
          <div class="config-field"><div class="config-field-info"><div class="config-field-label">Código postal</div></div><input type="text" class="config-input" id="cfg-cp" value="${e.cod_postal || ''}"></div>
          <div class="config-field"><div class="config-field-info"><div class="config-field-label">Población</div></div><input type="text" class="config-input wide" id="cfg-poblacion" value="${e.poblacion || ''}"></div>
          <div class="config-field"><div class="config-field-info"><div class="config-field-label">Provincia</div></div><input type="text" class="config-input wide" id="cfg-provincia" value="${e.provincia || ''}"></div>
          <div class="config-field"><div class="config-field-info"><div class="config-field-label">IVA (%)</div><div class="config-field-desc">Ej: 21, 10, 13.5</div></div><input type="number" class="config-input" id="cfg-iva" value="${e.iva ?? 21}" step="0.1" min="0"></div>
          <div class="config-field" style="flex-direction:column;align-items:flex-start;gap:8px;">
            <div class="config-field-info"><div class="config-field-label">Registro mercantil</div><div class="config-field-desc">Texto al pie de cada factura</div></div>
            <textarea class="config-input full" id="cfg-reg-mercantil">${e.registro_mercantil || ''}</textarea>
          </div>
        </div>
      </div>

      <div style="display:flex;justify-content:flex-end;margin-top:8px;padding-bottom:24px;">
        <button class="btn-primary" style="padding:12px 32px;font-size:0.95rem;" onclick="guardarConfig()">Guardar configuración</button>
      </div>

      <div class="config-section" style="margin-bottom:32px;">
        <div class="config-section-title">Poblaciones y barrios</div>
        <div class="config-section-desc">
          Los barrios están organizados por población. Selecciona una población para ver y editar sus barrios.
        </div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:16px;">
          <select id="cfg-poblacion-sel" onchange="cambiarPoblacion()"
            style="padding:7px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:0.9rem;background:var(--surface);min-width:180px;">
          </select>
          <input type="text" id="cfg-poblacion-nueva" placeholder="Nueva población..."
            style="padding:7px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:0.88rem;background:var(--surface);width:180px;"
            onkeydown="if(event.key==='Enter') añadirPoblacion()">
          <button class="btn-secondary" onclick="añadirPoblacion()" style="padding:7px 14px;">+ Añadir población</button>
        </div>
        <div id="barrios-chips" style="display:flex;flex-wrap:wrap;gap:8px;min-height:38px;margin-bottom:14px;"></div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
          <input type="text" id="cfg-barrio-nuevo" placeholder="Ej: Las Delicias"
            style="padding:7px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:0.88rem;background:var(--surface);width:220px;"
            onkeydown="if(event.key==='Enter') añadirBarrio()">
          <button class="btn-secondary" onclick="añadirBarrio()" style="padding:7px 16px;">+ Añadir barrio</button>
        </div>
        <div id="cfg-barrios-msg" style="font-size:0.82rem;margin-top:8px;"></div>
      </div>

      <div class="config-section" style="margin-bottom:40px;">
        <div class="config-section-title">NIFs Premium — Plan Pionero</div>
        <div class="config-section-desc">
          Lista de NIFs con acceso gratuito hasta el 31 de diciembre de 2026 (Volveremos, HORECA, convenios).
          El CSV debe tener dos columnas: <strong>NIF</strong> y <strong>Nombre del comercio</strong>, con o sin cabecera.
        </div>
        <div id="pioneros-lista" style="margin-bottom:16px;"><div class="spinner"></div></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:14px;">
          <div>
            <label style="font-size:0.78rem;color:var(--text-2);display:block;margin-bottom:3px;">NIF</label>
            <input type="text" id="cfg-nif-nuevo" placeholder="Ej: B50123456"
              style="padding:7px 10px;border:1.5px solid var(--border);border-radius:8px;font-size:0.88rem;background:var(--surface);width:140px;">
          </div>
          <div>
            <label style="font-size:0.78rem;color:var(--text-2);display:block;margin-bottom:3px;">Nombre del comercio</label>
            <input type="text" id="cfg-nif-nombre" placeholder="Ej: Panadería López"
              style="padding:7px 10px;border:1.5px solid var(--border);border-radius:8px;font-size:0.88rem;background:var(--surface);width:220px;"
              onkeydown="if(event.key==='Enter') añadirNifPionero()">
          </div>
          <button class="btn-secondary" onclick="añadirNifPionero()" style="padding:7px 16px;">+ Añadir</button>
        </div>
        <div style="margin-bottom:8px;">
          <label style="font-size:0.78rem;color:var(--text-2);display:block;margin-bottom:6px;">Importar desde CSV (columnas: NIF, Nombre)</label>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
            <input type="file" id="cfg-csv-input" accept=".csv,.txt" style="font-size:0.82rem;color:var(--text-2);">
            <button class="btn-secondary" onclick="importarNifsCsv()">Importar CSV</button>
            <button class="btn-secondary" onclick="exportarNifsCsv()" style="color:var(--blue);">⬇ Exportar CSV</button>
          </div>
          <div style="font-size:0.72rem;color:var(--text-3);margin-top:5px;">
            Separador: coma o punto y coma. Primera columna: NIF. Segunda columna: nombre del comercio. Se ignoran duplicados.
          </div>
        </div>
        <div id="cfg-pioneros-msg" style="font-size:0.82rem;margin-top:8px;"></div>
      </div>`;
  } catch (e) { el.innerHTML = '<div class="empty">Error cargando configuración</div>'; }
  cargarBarrios();
  cargarNifsPioneros();
}

// parseInt/parseFloat + "|| porDefecto" trataba un 0 legítimo (p.ej. una
// promoción a precio 0, o IVA 0%) igual que un campo vacío o inválido,
// porque en JS 0 es falsy -- el 0 se perdía en silencio y se guardaba el
// valor por defecto en su lugar. Estas dos funciones solo caen al valor
// por defecto cuando el campo está realmente vacío o no es un número.
function intOrDefault(valor, porDefecto) {
  const n = parseInt(valor);
  return Number.isNaN(n) ? porDefecto : n;
}
function floatOrDefault(valor, porDefecto) {
  const n = parseFloat(valor);
  return Number.isNaN(n) ? porDefecto : n;
}
// Formatea un Timestamp de Firestore como 'YYYY-MM-DD' (UTC) para un <input type="date">
function fechaInputValue(timestamp) {
  const d = timestamp?.toDate ? timestamp.toDate() : new Date('2026-12-31T23:59:59Z');
  return d.toISOString().slice(0, 10);
}

async function guardarConfig() {
  try {
    const params = {
      limite_pubs_free:      intOrDefault(document.getElementById('cfg-limite-free').value, 2),
      dias_vida_publicacion: intOrDefault(document.getElementById('cfg-dias-vida').value, 7),
      radio_max_km:          floatOrDefault(document.getElementById('cfg-radio').value, 3),
      dias_limpieza_publicaciones: intOrDefault(document.getElementById('cfg-dias-limpieza').value, 60),
      dias_saturacion_free: intOrDefault(document.getElementById('cfg-dias-saturacion').value, 10),
      dias_saturacion_email_pro: intOrDefault(document.getElementById('cfg-dias-saturacion-email').value, 21),
      umbral_multi:          intOrDefault(document.getElementById('cfg-umbral-multi').value, 5),
      pionero_plan_hasta:    (() => {
        const v = document.getElementById('cfg-pionero-hasta').value; // 'YYYY-MM-DD'
        if (!v) return firebase.firestore.Timestamp.fromDate(new Date('2026-12-31T23:59:59Z'));
        const [y, m, d] = v.split('-').map(Number);
        return firebase.firestore.Timestamp.fromDate(new Date(Date.UTC(y, m - 1, d, 23, 59, 59)));
      })(),
      stripe_price_pro:          document.getElementById('cfg-price-pro').value.trim(),
      stripe_price_multi:        document.getElementById('cfg-price-multi').value.trim(),
      stripe_price_boost4h_5:    document.getElementById('cfg-price-b4h-5').value.trim(),
      stripe_price_boost4h_10:   document.getElementById('cfg-price-b4h-10').value.trim(),
      stripe_price_boost4h_30:   document.getElementById('cfg-price-b4h-30').value.trim(),
      stripe_price_boost24h_5:   document.getElementById('cfg-price-b24h-5').value.trim(),
      stripe_price_boost24h_10:  document.getElementById('cfg-price-b24h-10').value.trim(),
      stripe_price_boost24h_30:  document.getElementById('cfg-price-b24h-30').value.trim(),
    };
    const emisor = {
      razon_social:       document.getElementById('cfg-razon-social').value.trim(),
      cif:                document.getElementById('cfg-cif').value.trim(),
      direccion:          document.getElementById('cfg-direccion').value.trim(),
      cod_postal:         document.getElementById('cfg-cp').value.trim(),
      poblacion:          document.getElementById('cfg-poblacion').value.trim(),
      provincia:          document.getElementById('cfg-provincia').value.trim(),
      iva:                floatOrDefault(document.getElementById('cfg-iva').value, 21),
      registro_mercantil: document.getElementById('cfg-reg-mercantil').value.trim(),
    };
    await Promise.all([
      db.collection('config').doc('parametros').set(params, { merge: true }),
      db.collection('config').doc('emisor').set(emisor, { merge: true }),
    ]);
    toast('Configuración guardada', 'success');
  } catch (e) { toast('Error guardando configuración', 'error'); }
}

// Flujo principal de "Cambiar precio de un plan": un solo botón que crea el
// Price nuevo en Stripe, lo guarda en config/parametros y migra las
// suscripciones activas, todo en una sola llamada a cambiarPrecioPlan.
async function cambiarPrecioPlan(plan) {
  const nombrePlan = plan === 'multi' ? 'Multi-Barrio' : 'Escaparate Pro';
  const inputId = plan === 'multi' ? 'cfg-nuevo-precio-multi' : 'cfg-nuevo-precio-pro';
  const input = document.getElementById(inputId);
  const importe = parseFloat(input.value);
  if (!importe || importe <= 0) { toast('Escribe un importe válido mayor que 0', 'error'); return; }

  if (!confirm(`¿Cambiar el precio de ${nombrePlan} a ${importe.toFixed(2)} €?\n\nSe creará un Price nuevo en Stripe, se guardará como precio activo y se migrarán a él todas las suscripciones que ya estaban activas (efecto en la próxima renovación de cada una, sin cobro adicional ahora).`)) return;

  const msg = document.getElementById('cfg-cambiar-precio-msg');
  msg.innerHTML = '<span style="color:var(--text-2);">Creando el precio nuevo y migrando…</span>';
  try {
    const cambiar = firebase.app().functions('europe-west1').httpsCallable('cambiarPrecioPlan');
    const res = await cambiar({ plan, nuevoImporte: importe });
    const d = res.data;
    msg.innerHTML = `<span style="color:var(--green);">✓ Precio de ${nombrePlan} cambiado a ${importe.toFixed(2)} € (${d.nuevoPriceId}). ${d.migrados} suscripciones migradas · ${d.sinSuscripcion} sin suscripción de Stripe (Pioneros)${d.errores > 0 ? ' · ' + d.errores + ' con error (revisa los logs)' : ''}.</span>`;
    toast(`Precio de ${nombrePlan} actualizado`, 'success');
    input.value = '';
    await loadConfig(); // refresca "Precio actual" e IDs en bruto con el nuevo estado
  } catch (e) {
    console.error('Error cambiando precio:', e);
    msg.innerHTML = `<span style="color:var(--red);">Error: ${e.message || e}</span>`;
    toast('Error cambiando el precio', 'error');
  }
}

// Mismo flujo que cambiarPrecioPlan pero para boosts -- sin migración, un
// boost es un pago único (PaymentIntent), no una suscripción, así que no hay
// nada "activo" que corregir: la siguiente compra ya usa el precio nuevo.
async function cambiarPrecioBoost(slot) {
  const info = BOOST_SLOTS_INFO.find(b => b.slot === slot);
  const nombre = info ? info.label : slot;
  const input = document.getElementById(`cfg-nuevo-precio-${slot}`);
  const importe = parseFloat(input.value);
  if (!importe || importe <= 0) { toast('Escribe un importe válido mayor que 0', 'error'); return; }

  if (!confirm(`¿Cambiar el precio de "${nombre}" a ${importe.toFixed(2)} €?\n\nSe creará un Price nuevo en Stripe y se guardará como precio activo. Se usará desde la siguiente compra.`)) return;

  const msg = document.getElementById('cfg-cambiar-boost-msg');
  msg.innerHTML = '<span style="color:var(--text-2);">Creando el precio nuevo…</span>';
  try {
    const cambiar = firebase.app().functions('europe-west1').httpsCallable('cambiarPrecioBoost');
    const res = await cambiar({ slot, nuevoImporte: importe });
    msg.innerHTML = `<span style="color:var(--green);">✓ Precio de "${nombre}" cambiado a ${importe.toFixed(2)} € (${res.data.nuevoPriceId}).</span>`;
    toast(`Precio de "${nombre}" actualizado`, 'success');
    input.value = '';
    await loadConfig();
  } catch (e) {
    console.error('Error cambiando precio de boost:', e);
    msg.innerHTML = `<span style="color:var(--red);">Error: ${e.message || e}</span>`;
    toast('Error cambiando el precio', 'error');
  }
}

// Un Price de Stripe es inmutable -- guardar un ID nuevo en "IDs de precios en
// Stripe (avanzado)" solo aplica a comercios que se registren/contraten a
// partir de ese momento (obtenerPriceMap() lo lee en vivo). Las suscripciones
// ya activas siguen con el precio antiguo hasta que se migran a mano; este
// botón llama a la Cloud Function que lo hace en bloque para todos los
// comercios del plan -- flujo manual, complementario a cambiarPrecioPlan.
async function migrarPreciosActivos(plan) {
  const nombrePlan = plan === 'multi' ? 'Multi-Barrio' : 'Escaparate Pro';
  if (!confirm(`¿Migrar TODOS los comercios ${nombrePlan} con suscripción activa al price_id guardado arriba?\n\nAsegúrate de haber guardado primero el ID nuevo con "Guardar configuración". El cambio de precio en cada suscripción solo tiene efecto en su próxima renovación (sin cobro adicional ahora).`)) return;
  const msg = document.getElementById('cfg-migrar-msg');
  msg.innerHTML = '<span style="color:var(--text-2);">Migrando…</span>';
  try {
    const migrar = firebase.app().functions('europe-west1').httpsCallable('migrarPreciosActivos');
    const res = await migrar({ plan });
    const d = res.data;
    msg.innerHTML = `<span style="color:var(--green);">✓ ${d.migrados} migrados · ${d.yaActualizados} ya estaban al día · ${d.sinSuscripcion} sin suscripción de Stripe (Pioneros)${d.errores > 0 ? ' · ' + d.errores + ' con error (revisa los logs)' : ''}.</span>`;
    toast(`${d.migrados} suscripciones ${nombrePlan} migradas`, 'success');
  } catch (e) {
    console.error('Error migrando precios:', e);
    msg.innerHTML = `<span style="color:var(--red);">Error: ${e.message || e}</span>`;
    toast('Error migrando precios', 'error');
  }
}

// ── POBLACIONES Y BARRIOS ────────────────────────────────────────────────────

let _barrios = [];
let _poblaciones = [];
let _poblacionActual = '';

async function cargarBarrios() {
  try {
    const doc = await db.collection('config').doc('parametros').get();
    _poblaciones = [...(doc.data()?.poblaciones_activas || [])].sort((a, b) => a.localeCompare(b, 'es'));
    const sel = document.getElementById('cfg-poblacion-sel');
    if (!sel) return;
    sel.innerHTML = _poblaciones.length === 0
      ? '<option value="">Sin poblaciones</option>'
      : _poblaciones.map(p => `<option value="${p}">${p}</option>`).join('');
    _poblacionActual = _poblaciones[0] || '';
    await _cargarBarriosDePoblacion(_poblacionActual);
  } catch(e) {
    const el = document.getElementById('barrios-chips');
    if (el) el.innerHTML = '<span style="color:var(--red);font-size:0.82rem;">Error cargando barrios</span>';
  }
}

async function cambiarPoblacion() {
  const sel = document.getElementById('cfg-poblacion-sel');
  _poblacionActual = sel?.value || '';
  await _cargarBarriosDePoblacion(_poblacionActual);
}

async function _cargarBarriosDePoblacion(poblacion) {
  const el = document.getElementById('barrios-chips');
  if (!el) return;
  if (!poblacion) { _barrios = []; renderBarrios(); return; }
  try {
    const doc = await db.collection('config').doc(poblacion).get();
    _barrios = [...(doc.data()?.barrios || [])].sort((a, b) => a.localeCompare(b, 'es'));
    renderBarrios();
  } catch(e) {
    el.innerHTML = '<span style="color:var(--red);font-size:0.82rem;">Error cargando barrios</span>';
  }
}

function renderBarrios() {
  const el = document.getElementById('barrios-chips');
  if (!el) return;
  if (_barrios.length === 0) {
    el.innerHTML = '<span style="font-size:0.83rem;color:var(--text-3);">Sin barrios para esta población todavía.</span>';
    return;
  }
  el.innerHTML = _barrios.map(b => `
    <span style="display:inline-flex;align-items:center;gap:6px;background:var(--blue-light,#e8f0ff);color:var(--blue);
      border:1.5px solid var(--blue);border-radius:20px;padding:4px 12px;font-size:0.83rem;font-weight:500;">
      ${escapeHtml(b)}
      <span onclick="eliminarBarrio('${encodeURIComponent(b)}')"
        style="cursor:pointer;font-size:1rem;line-height:1;color:var(--blue);opacity:0.6;"
        title="Eliminar ${escapeHtml(b)}">×</span>
    </span>`).join('');
}

async function añadirPoblacion() {
  const input = document.getElementById('cfg-poblacion-nueva');
  const poblacion = input.value.trim();
  if (!poblacion) { toast('Escribe el nombre de la población', 'error'); return; }
  if (_poblaciones.some(p => p.toLowerCase() === poblacion.toLowerCase())) {
    toast('Esa población ya existe', 'error'); return;
  }
  try {
    await db.collection('config').doc('parametros').update({
      poblaciones_activas: firebase.firestore.FieldValue.arrayUnion(poblacion),
    });
    await db.collection('config').doc(poblacion).set({ barrios: [] }, { merge: true });
    _poblaciones = [..._poblaciones, poblacion].sort((a, b) => a.localeCompare(b, 'es'));
    input.value = '';
    const sel = document.getElementById('cfg-poblacion-sel');
    sel.innerHTML = _poblaciones.map(p => `<option value="${escapeHtml(p)}"${p===poblacion?' selected':''}>${escapeHtml(p)}</option>`).join('');
    _poblacionActual = poblacion;
    _barrios = [];
    renderBarrios();
    toast(`Población "${poblacion}" añadida`, 'success');
  } catch(e) { toast('Error al guardar', 'error'); }
}

async function añadirBarrio() {
  if (!_poblacionActual) { toast('Selecciona una población primero', 'error'); return; }
  const input = document.getElementById('cfg-barrio-nuevo');
  const barrio = input.value.trim();
  if (!barrio) { toast('Escribe el nombre del barrio', 'error'); return; }
  if (_barrios.some(b => b.toLowerCase() === barrio.toLowerCase())) {
    toast('Ese barrio ya está en la lista', 'error'); return;
  }
  try {
    await db.collection('config').doc(_poblacionActual).update({
      barrios: firebase.firestore.FieldValue.arrayUnion(barrio),
    });
    _barrios = [..._barrios, barrio].sort((a, b) => a.localeCompare(b, 'es'));
    input.value = '';
    renderBarrios();
    toast(`Barrio "${barrio}" añadido a ${_poblacionActual}`, 'success');
  } catch(e) { toast('Error al guardar', 'error'); }
}

async function eliminarBarrio(barrioEncoded) {
  const barrio = decodeURIComponent(barrioEncoded);
  if (!confirm(`¿Eliminar "${barrio}" de ${_poblacionActual}?`)) return;
  try {
    await db.collection('config').doc(_poblacionActual).update({
      barrios: firebase.firestore.FieldValue.arrayRemove(barrio),
    });
    _barrios = _barrios.filter(b => b !== barrio);
    renderBarrios();
    toast(`Barrio "${barrio}" eliminado`, 'success');
  } catch(e) { toast('Error al guardar', 'error'); }
}

// ── NIFs PREMIUM — Plan Pionero ─────────────────────────────────────────────
// Estructura: { nif: string, nombre: string }[]

let _nifsPioneros = [];

async function cargarNifsPioneros() {
  const el = document.getElementById('pioneros-lista');
  if (!el) return;
  try {
    const doc = await db.collection('config').doc('pioneros').get();
    const data = doc.exists ? doc.data() : {};
    // Soportar formato antiguo (array de strings) y nuevo (array de objetos)
    const raw = data.nifs_premium || [];
    _nifsPioneros = raw.map(item =>
      typeof item === 'string' ? { nif: item, nombre: '' } : item
    );
    renderNifsPioneros();
  } catch(e) { el.innerHTML = '<div class="empty">Error cargando NIFs</div>'; }
}

function renderNifsPioneros() {
  const el = document.getElementById('pioneros-lista');
  if (!el) return;
  if (_nifsPioneros.length === 0) {
    el.innerHTML = '<div style="font-size:0.83rem;color:var(--text-3);padding:8px 0;">Sin NIFs registrados todavía.</div>';
    return;
  }
  el.innerHTML = `
    <div style="font-size:0.78rem;color:var(--text-2);margin-bottom:10px;">${_nifsPioneros.length} NIF${_nifsPioneros.length !== 1 ? 's' : ''} registrado${_nifsPioneros.length !== 1 ? 's' : ''}</div>
    <table style="width:100%;border-collapse:collapse;font-size:0.83rem;">
      <thead><tr style="border-bottom:2px solid var(--border);color:var(--text-2);font-size:0.75rem;">
        <th style="text-align:left;padding:6px 10px;">NIF</th>
        <th style="text-align:left;padding:6px 10px;">Nombre del comercio</th>
        <th style="padding:6px 10px;"></th>
      </tr></thead>
      <tbody>${_nifsPioneros.map((item, i) => `
        <tr style="${i % 2 === 0 ? 'background:var(--bg);' : ''}border-bottom:1px solid var(--border);">
          <td style="padding:7px 10px;font-family:'DM Mono',monospace;font-size:0.8rem;color:var(--blue);">${escapeHtml(item.nif)}</td>
          <td style="padding:7px 10px;color:var(--text-1);">${escapeHtml(item.nombre) || '<span style="color:var(--text-3)">—</span>'}</td>
          <td style="padding:7px 10px;text-align:right;">
            <span onclick="eliminarNifPionero('${encodeURIComponent(item.nif)}')" style="cursor:pointer;color:var(--red);font-size:0.8rem;font-weight:600;">Eliminar</span>
          </td>
        </tr>`).join('')}
      </tbody>
    </table>`;
}

async function guardarNifsPioneros() {
  await db.collection('config').doc('pioneros').set({
    nifs_premium: _nifsPioneros,
  }, { merge: true });
}

async function añadirNifPionero() {
  const nifInput = document.getElementById('cfg-nif-nuevo');
  const nombreInput = document.getElementById('cfg-nif-nombre');
  const nif = nifInput.value.trim().toUpperCase();
  const nombre = nombreInput.value.trim();
  if (!nif) { toast('Introduce un NIF', 'error'); return; }
  if (_nifsPioneros.some(i => i.nif === nif)) { toast('Este NIF ya está en la lista', 'error'); return; }
  _nifsPioneros.push({ nif, nombre });
  _nifsPioneros.sort((a, b) => a.nif.localeCompare(b.nif));
  try {
    await guardarNifsPioneros();
    nifInput.value = ''; nombreInput.value = '';
    renderNifsPioneros();
    toast('NIF añadido', 'success');
  } catch(e) { toast('Error al guardar', 'error'); }
}

async function eliminarNifPionero(nifEncoded) {
  const nif = decodeURIComponent(nifEncoded);
  if (!confirm(`¿Eliminar el NIF ${nif} de la lista premium?`)) return;
  _nifsPioneros = _nifsPioneros.filter(i => i.nif !== nif);
  try {
    await guardarNifsPioneros();
    renderNifsPioneros();
    toast('NIF eliminado', 'success');
  } catch(e) { toast('Error al guardar', 'error'); }
}

async function importarNifsCsv() {
  const input = document.getElementById('cfg-csv-input');
  const msg = document.getElementById('cfg-pioneros-msg');
  if (!input.files.length) { toast('Selecciona un fichero CSV', 'error'); return; }
  const text = await input.files[0].text();
  const lineas = text.split(/[\r\n]+/).map(l => l.trim()).filter(l => l.length > 0);
  let nuevos = 0, duplicados = 0, ignorados = 0;
  for (const linea of lineas) {
    const cols = linea.split(/[,;]/).map(c => c.trim().replace(/^["']|["']$/g, ''));
    const nif = cols[0]?.toUpperCase() || '';
    const nombre = cols[1] || '';
    if (!nif || nif.toLowerCase() === 'nif') continue; // cabecera o vacío
    if (!/^[A-Z0-9]{7,10}$/.test(nif)) { ignorados++; continue; }
    if (_nifsPioneros.some(i => i.nif === nif)) { duplicados++; continue; }
    _nifsPioneros.push({ nif, nombre });
    nuevos++;
  }
  if (nuevos === 0) {
    msg.innerHTML = `<span style="color:var(--text-2);">No se encontraron NIFs nuevos.${duplicados > 0 ? ' ' + duplicados + ' ya estaban en la lista.' : ''}${ignorados > 0 ? ' ' + ignorados + ' líneas ignoradas (formato incorrecto).' : ''}</span>`;
    return;
  }
  _nifsPioneros.sort((a, b) => a.nif.localeCompare(b.nif));
  try {
    await guardarNifsPioneros();
    renderNifsPioneros();
    input.value = '';
    msg.innerHTML = `<span style="color:var(--green);">✓ ${nuevos} NIF${nuevos !== 1 ? 's' : ''} importado${nuevos !== 1 ? 's' : ''}${duplicados > 0 ? ' · ' + duplicados + ' duplicados ignorados' : ''}${ignorados > 0 ? ' · ' + ignorados + ' líneas ignoradas' : ''}.</span>`;
    toast(`${nuevos} NIFs importados`, 'success');
  } catch(e) { toast('Error al guardar', 'error'); }
}

function exportarNifsCsv() {
  if (_nifsPioneros.length === 0) { toast('No hay NIFs para exportar', 'error'); return; }
  const csv = 'NIF,Nombre\n' + _nifsPioneros.map(i => `${i.nif},${i.nombre}`).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'nifs_premium_vitryna.csv';
  a.click(); URL.revokeObjectURL(url);
}
