document.addEventListener("DOMContentLoaded", () => {
  const tablaEl = document.getElementById("tablaAsignaciones");
  if (!tablaEl) return;

  const selectParqueadero = document.getElementById("selectParqueadero");
  const buscarCandidato = document.getElementById("buscarCandidato");
  const selectUsuario = document.getElementById("selectUsuario");
  const previewCandidato = document.getElementById("previewCandidato");
  const panelSubtitulo = document.getElementById("panelSubtitulo");
  const btnConfirmar = document.getElementById("btnConfirmarAsignacion");
  const btnCancelar = document.getElementById("btnCancelarAsignacion");
  const mensajeEl = document.getElementById("parkingAdminMensaje");

  let zones = [];
  let candidates = [];
  let mensajeTimer = null;

  function esc(texto) {
    const div = document.createElement("div");
    div.textContent = texto ?? "";
    return div.innerHTML;
  }

  function iniciales(nombre) {
    return String(nombre || "?")
      .trim()
      .split(/\s+/)
      .map((p) => p.charAt(0))
      .join("")
      .slice(0, 2)
      .toUpperCase();
  }

  function mostrarMensaje(texto, ok = true) {
    if (!mensajeEl) return;
    mensajeEl.className =
      "px-4 py-3 rounded-xl border text-sm " +
      (ok
        ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-400"
        : "bg-error/10 border-error/40 text-error");
    mensajeEl.textContent = (ok ? "✅ " : "⚠️ ") + texto;
    clearTimeout(mensajeTimer);
    mensajeTimer = setTimeout(() => mensajeEl.classList.add("hidden"), 5000);
  }

  async function api(url, method = "GET", body) {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.message || "No se pudo completar la operación.");
    }
    return data;
  }

  function actualizarStats() {
    const total = zones.length;
    const cubiertos = zones.filter((z) => z.administrators.length > 0).length;
    const sinAsignar = total - cubiertos;
    const pct = total > 0 ? Math.round((cubiertos / total) * 100) : 0;

    document.getElementById("statTotalLots").textContent = total;
    document.getElementById("statCoveredLots").textContent = cubiertos;
    document.getElementById("statCoveragePct").textContent = `${pct}% cubiertos`;
    document.getElementById("statUnassignedLots").textContent = sinAsignar;

    const hintEl = document.getElementById("statUnassignedHint");
    hintEl.textContent = sinAsignar > 0 ? "Requiere atención" : "Todos cubiertos";
    hintEl.className = `text-xs mt-1 ${sinAsignar > 0 ? "text-warning" : "text-emerald-400"}`;
  }

  function renderSelectParqueaderos(selectedId) {
    const prev = selectedId || selectParqueadero.value;
    const firstUnassigned = zones.find((z) => z.administrators.length === 0)?.id;
    const target = zones.some((z) => z.id === prev) ? prev : firstUnassigned || zones[0]?.id || "";

    selectParqueadero.innerHTML = zones
      .map((z) => `<option value="${esc(z.id)}">${esc(z.name)}</option>`)
      .join("");
    if (target) selectParqueadero.value = target;
    actualizarSubtituloPanel();
  }

  function actualizarSubtituloPanel() {
    const z = zones.find((x) => x.id === selectParqueadero.value);
    if (!z) {
      panelSubtitulo.textContent = "Selecciona el parqueadero y el usuario responsable";
      return;
    }
    panelSubtitulo.textContent =
      z.administrators.length === 0
        ? `${z.name} está sin administrador`
        : `${z.name} tiene ${z.administrators.length} administrador(es) asignado(s)`;
  }

  function candidatosFiltrados() {
    const q = String(buscarCandidato.value || "").trim().toLowerCase();
    const zoneId = selectParqueadero.value;
    return candidates.filter((u) => {
      if (u.managedZoneIds.includes(zoneId)) return false;
      if (!q) return true;
      return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    });
  }

  function renderSelectUsuarios() {
    const prev = selectUsuario.value;
    const list = candidatosFiltrados();

    if (list.length === 0) {
      selectUsuario.innerHTML = '<option value="">No hay usuarios disponibles para esta sede</option>';
      btnConfirmar.disabled = true;
      renderPreviewUsuario();
      return;
    }

    selectUsuario.innerHTML = list
      .map((u) => `<option value="${u.id}">${esc(u.name)} — ${esc(u.email)}</option>`)
      .join("");

    if (list.some((u) => String(u.id) === String(prev))) {
      selectUsuario.value = prev;
    }
    btnConfirmar.disabled = false;
    renderPreviewUsuario();
  }

  function renderPreviewUsuario() {
    const u = candidates.find((c) => String(c.id) === String(selectUsuario.value));
    if (!u) {
      previewCandidato.classList.add("hidden");
      previewCandidato.innerHTML = "";
      return;
    }
    previewCandidato.classList.remove("hidden");
    previewCandidato.innerHTML = `
      <div class="w-9 h-9 rounded-full bg-primary-600 flex items-center justify-center text-xs font-bold text-white flex-shrink-0">
        ${esc(iniciales(u.name))}
      </div>
      <div class="min-w-0 flex-1">
        <div class="text-sm font-semibold text-gray-50 truncate">${esc(u.name)}</div>
        <div class="text-xs text-gray-400 truncate">${esc(u.email)}</div>
      </div>
      <span class="px-2 py-0.5 rounded-full text-[11px] font-medium border ${
        u.role === "Administrador de parqueadero"
          ? "bg-primary-500/15 border-primary-500/40 text-primary-400"
          : "border-gray-700 text-gray-400"
      }">${esc(u.role === "Administrador de parqueadero" ? "Admin. sede" : u.role)}</span>
    `;
  }

  function renderTabla() {
    if (zones.length === 0) {
      tablaEl.innerHTML = '<div class="py-8 text-center text-sm text-gray-400">No hay parqueaderos registrados.</div>';
      return;
    }

    tablaEl.innerHTML = zones
      .map((z) => {
        const tieneAdmins = z.administrators.length > 0;
        const adminsHtml = tieneAdmins
          ? `<div class="flex flex-col gap-2">${z.administrators
              .map(
                (a) => `
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  <div class="w-7 h-7 rounded-full bg-primary-600 flex items-center justify-center text-[11px] font-bold text-white flex-shrink-0">${esc(iniciales(a.name))}</div>
                  <div class="min-w-0">
                    <div class="text-sm font-medium text-gray-100 truncate">${esc(a.name)}</div>
                    <div class="text-xs text-gray-400 truncate">${esc(a.email)}</div>
                  </div>
                </div>
                <button type="button" class="btn-quitar-admin px-2 py-1 rounded-lg border border-error/40 bg-error/10 text-error text-[11px] font-medium hover:bg-error hover:text-white transition-colors cursor-pointer flex-shrink-0" data-zone="${esc(z.id)}" data-user="${a.id}" data-name="${esc(a.name)}" title="Quitar de ${esc(z.name)}">Quitar</button>
              </div>`
              )
              .join("")}</div>`
          : `<span class="inline-block px-2.5 py-1 rounded-full bg-warning/15 text-warning text-xs font-medium">Sin asignar</span>`;

        const estadoBadge = tieneAdmins
          ? `<span class="inline-block px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 text-xs font-medium">Activo</span>`
          : `<span class="inline-block px-2.5 py-1 rounded-full bg-gray-700 text-gray-300 text-xs font-medium">Sin cubrir</span>`;

        const accionBtn = tieneAdmins
          ? `<button type="button" class="btn-seleccionar-zona px-3 py-1.5 rounded-lg border border-gray-700 bg-gray-900 text-gray-200 text-xs font-medium hover:border-primary-500 hover:text-primary-400 transition-colors cursor-pointer" data-zone="${esc(z.id)}">Agregar</button>`
          : `<button type="button" class="btn-seleccionar-zona px-3 py-1.5 rounded-lg bg-primary-500 text-white text-xs font-semibold hover:bg-primary-600 transition-colors cursor-pointer" data-zone="${esc(z.id)}">Asignar</button>`;

        return `
          <div class="grid grid-cols-1 md:grid-cols-12 gap-3 px-3 py-4 items-center">
            <div class="md:col-span-4">
              <div class="text-sm font-semibold text-gray-50">${esc(z.name)}</div>
              <div class="text-xs text-gray-400">${esc(z.address)}</div>
            </div>
            <div class="md:col-span-4">${adminsHtml}</div>
            <div class="md:col-span-2">${estadoBadge}</div>
            <div class="md:col-span-2 md:text-right">${accionBtn}</div>
          </div>
        `;
      })
      .join("");
  }

  async function cargarDatos(focusZoneId) {
    try {
      const data = await api("/api/admin/parking");
      zones = data.zones;
      candidates = data.candidates;
      actualizarStats();
      renderTabla();
      renderSelectParqueaderos(focusZoneId);
      renderSelectUsuarios();
    } catch (error) {
      mostrarMensaje(error.message, false);
    }
  }

  selectParqueadero.addEventListener("change", () => {
    actualizarSubtituloPanel();
    renderSelectUsuarios();
  });

  buscarCandidato.addEventListener("input", () => {
    renderSelectUsuarios();
  });

  selectUsuario.addEventListener("change", () => {
    renderPreviewUsuario();
  });

  btnCancelar.addEventListener("click", () => {
    buscarCandidato.value = "";
    renderSelectParqueaderos();
    renderSelectUsuarios();
  });

  btnConfirmar.addEventListener("click", async () => {
    const zoneId = selectParqueadero.value;
    const userId = selectUsuario.value;
    if (!zoneId || !userId) return;

    btnConfirmar.disabled = true;
    try {
      const data = await api(`/api/admin/parking/${encodeURIComponent(zoneId)}/admins`, "POST", {
        userId: Number(userId),
      });
      mostrarMensaje(data.message, true);
      buscarCandidato.value = "";
      await cargarDatos(zoneId);
    } catch (error) {
      mostrarMensaje(error.message, false);
      btnConfirmar.disabled = false;
    }
  });

  tablaEl.addEventListener("click", async (e) => {
    const selectBtn = e.target.closest(".btn-seleccionar-zona");
    if (selectBtn) {
      selectParqueadero.value = selectBtn.dataset.zone;
      actualizarSubtituloPanel();
      renderSelectUsuarios();
      buscarCandidato.focus();
      return;
    }

    const removeBtn = e.target.closest(".btn-quitar-admin");
    if (removeBtn) {
      const zoneId = removeBtn.dataset.zone;
      const userId = removeBtn.dataset.user;
      const name = removeBtn.dataset.name;
      removeBtn.disabled = true;
      try {
        const data = await api(
          `/api/admin/parking/${encodeURIComponent(zoneId)}/admins/${encodeURIComponent(userId)}`,
          "DELETE"
        );
        mostrarMensaje(`${name}: ${data.message}`, true);
        await cargarDatos(zoneId);
      } catch (error) {
        mostrarMensaje(error.message, false);
        removeBtn.disabled = false;
      }
    }
  });

  cargarDatos();
});
