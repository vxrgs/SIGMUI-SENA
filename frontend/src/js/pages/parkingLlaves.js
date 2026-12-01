document.addEventListener("DOMContentLoaded", () => {
  const selectZona = document.getElementById("llavesZonaSelect");
  if (!selectZona) return;

  const sinZonasEl = document.getElementById("llavesSinZonas");
  const contenidoEl = document.getElementById("llavesContenido");
  const mensajeEl = document.getElementById("llavesMensaje");
  const subtituloEl = document.getElementById("llavesSubtitulo");
  const tablaEl = document.getElementById("llavesTabla");
  const buscarInput = document.getElementById("buscarLlave");
  const regPlaca = document.getElementById("regLlavePlaca");
  const regNombre = document.getElementById("regLlaveNombre");
  const btnRegDirecta = document.getElementById("btnRegistrarLlaveDirecta");

  let zones = [];
  let items = [];
  let activeZoneId = null;
  let currentFilter = "active";
  let searchQuery = "";
  let mensajeTimer = null;

  function esc(texto) {
    const div = document.createElement("div");
    div.textContent = texto ?? "";
    return div.innerHTML;
  }

  function formatTime(iso) {
    if (!iso) return "";
    return new Date(iso).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" });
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

  function renderTabla() {
    const filtered = items.filter((item) => {
      if (currentFilter === "active") {
        if (item.status !== "pending_handover" && item.status !== "handed_over") return false;
      } else if (item.status !== currentFilter) {
        return false;
      }
      if (!searchQuery) return true;
      return (
        item.vehiclePlate.toLowerCase().includes(searchQuery) ||
        item.customerName.toLowerCase().includes(searchQuery) ||
        String(item.reservationCode || "").toLowerCase().includes(searchQuery)
      );
    });

    if (filtered.length === 0) {
      tablaEl.innerHTML =
        '<div class="py-8 text-center text-sm text-gray-400">No hay registros de llaves en esta categoría.</div>';
      return;
    }

    const estadoBadge = (st) => {
      if (st === "pending_handover") {
        return '<span class="inline-block px-2.5 py-0.5 rounded-full bg-warning/15 text-warning text-xs font-medium">Por entregar</span>';
      }
      if (st === "handed_over") {
        return '<span class="inline-block px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-xs font-medium">En custodia</span>';
      }
      return '<span class="inline-block px-2.5 py-0.5 rounded-full bg-gray-700 text-gray-300 text-xs font-medium">Devueltas</span>';
    };

    const auditoria = (item) => {
      if (item.status === "returned" && item.returnedBy) {
        return `<div class="text-xs text-gray-400">Dev. ${esc(item.returnedBy)} · ${esc(formatTime(item.returnedAt))}</div>`;
      }
      if (item.status === "handed_over" && item.receivedBy) {
        return `<div class="text-xs text-gray-400">Rec. ${esc(item.receivedBy)} · ${esc(formatTime(item.receivedAt))}</div>`;
      }
      return '<div class="text-xs text-gray-500">Pendiente de recepción</div>';
    };

    const accionBtn = (item) => {
      if (item.status === "pending_handover") {
        return `<button type="button" class="btn-llave-accion px-3 py-1.5 rounded-lg bg-primary-500 text-white text-xs font-semibold hover:bg-primary-600 transition-colors cursor-pointer" data-id="${item.id}" data-action="receive">Confirmar recepción</button>`;
      }
      if (item.status === "handed_over") {
        return `<button type="button" class="btn-llave-accion px-3 py-1.5 rounded-lg border border-gray-700 bg-gray-900 text-gray-100 text-xs font-semibold hover:bg-gray-700 transition-colors cursor-pointer" data-id="${item.id}" data-action="return">Confirmar devolución</button>`;
      }
      return '<span class="text-xs text-gray-500">Completado</span>';
    };

    tablaEl.innerHTML = filtered
      .map(
        (item) => `
      <div class="grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-3 px-3 py-3.5 items-center text-sm">
        <div class="md:col-span-1 text-xs font-medium text-gray-300">${esc(item.reservationCode || "Taquilla")}</div>
        <div class="md:col-span-2"><span class="inline-block px-2 py-0.5 rounded bg-gray-700 text-xs font-semibold text-gray-100">${esc(item.vehiclePlate)}</span></div>
        <div class="md:col-span-2 text-gray-100 truncate">${esc(item.customerName)}</div>
        <div class="md:col-span-1 text-gray-300 text-xs font-medium">${esc(item.slotLabel || "—")}</div>
        <div class="md:col-span-2">${estadoBadge(item.status)}</div>
        <div class="md:col-span-2">${auditoria(item)}</div>
        <div class="md:col-span-2 md:text-right">${accionBtn(item)}</div>
      </div>`
      )
      .join("");
  }

  async function cargarLlaves() {
    if (!activeZoneId) return;
    try {
      const data = await api(`/api/parking/${encodeURIComponent(activeZoneId)}/keys`);
      items = data.items;
      const c = data.counts;

      subtituloEl.textContent = `${data.zone.name} · Controla las llaves que los usuarios dejan en el parqueadero`;
      document.getElementById("statLlavesCustodia").textContent = c.handedOver;
      document.getElementById("statLlavesPendientes").textContent = c.pendingHandover;
      document.getElementById("statLlavesDevueltas").textContent = c.returnedToday;

      document.getElementById("kActivas").textContent = c.active;
      document.getElementById("kPendientes").textContent = c.pendingHandover;
      document.getElementById("kCustodia").textContent = c.handedOver;
      document.getElementById("kDevueltas").textContent = c.returnedTotal;

      renderTabla();
    } catch (error) {
      mostrarMensaje(error.message, false);
    }
  }

  selectZona.addEventListener("change", () => {
    activeZoneId = selectZona.value;
    cargarLlaves();
  });

  buscarInput.addEventListener("input", (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    renderTabla();
  });

  document.querySelectorAll(".llave-filtro").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".llave-filtro").forEach((b) => {
        b.classList.remove("border-primary-500", "text-primary-400", "bg-primary-500/10");
        b.classList.add("border-gray-700", "bg-gray-800", "text-gray-300");
      });
      btn.classList.add("border-primary-500", "text-primary-400", "bg-primary-500/10");
      btn.classList.remove("border-gray-700", "bg-gray-800", "text-gray-300");
      currentFilter = btn.dataset.filter;
      renderTabla();
    });
  });

  tablaEl.addEventListener("click", async (e) => {
    const btn = e.target.closest(".btn-llave-accion");
    if (!btn) return;
    btn.disabled = true;
    try {
      const data = await api(
        `/api/parking/${encodeURIComponent(activeZoneId)}/keys/${btn.dataset.id}/${btn.dataset.action}`,
        "POST"
      );
      mostrarMensaje(data.message, true);
      await cargarLlaves();
    } catch (error) {
      mostrarMensaje(error.message, false);
      btn.disabled = false;
    }
  });

  btnRegDirecta.addEventListener("click", async () => {
    const vehiclePlate = regPlaca.value.trim();
    const customerName = regNombre.value.trim();
    if (!vehiclePlate) {
      mostrarMensaje("Ingresa la placa del vehículo.", false);
      return;
    }
    btnRegDirecta.disabled = true;
    try {
      const data = await api(`/api/parking/${encodeURIComponent(activeZoneId)}/keys`, "POST", {
        vehiclePlate,
        ...(customerName ? { customerName } : {}),
      });
      regPlaca.value = "";
      regNombre.value = "";
      mostrarMensaje(data.message, true);
      await cargarLlaves();
    } catch (error) {
      mostrarMensaje(error.message, false);
    } finally {
      btnRegDirecta.disabled = false;
    }
  });

  (async function init() {
    try {
      const data = await api("/api/parking/my-zones");
      zones = data.zones;
      if (zones.length === 0) {
        selectZona.classList.add("hidden");
        contenidoEl.classList.add("hidden");
        sinZonasEl.classList.remove("hidden");
        return;
      }

      const params = new URLSearchParams(window.location.search);
      const fromUrl = params.get("zoneId");
      activeZoneId = zones.some((z) => z.id === fromUrl) ? fromUrl : zones[0].id;

      selectZona.innerHTML = zones
        .map((z) => `<option value="${esc(z.id)}">${esc(z.name)}</option>`)
        .join("");
      selectZona.value = activeZoneId;
      await cargarLlaves();
    } catch (error) {
      mostrarMensaje(error.message, false);
    }
  })();
});
