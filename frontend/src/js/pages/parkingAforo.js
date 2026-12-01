document.addEventListener("DOMContentLoaded", () => {
  const selectZona = document.getElementById("aforoZonaSelect");
  if (!selectZona) return;

  const sinZonasEl = document.getElementById("aforoSinZonas");
  const contenidoEl = document.getElementById("aforoContenido");
  const mensajeEl = document.getElementById("aforoMensaje");
  const subtituloEl = document.getElementById("aforoSubtitulo");
  const placaInput = document.getElementById("aforoPlaca");
  const btnIngreso = document.getElementById("btnRegistrarIngreso");
  const btnSalida = document.getElementById("btnRegistrarSalida");
  const historialEl = document.getElementById("aforoHistorial");

  let zones = [];
  let activeZoneId = null;
  let mensajeTimer = null;

  function esc(texto) {
    const div = document.createElement("div");
    div.textContent = texto ?? "";
    return div.innerHTML;
  }

  function formatHour(iso) {
    return new Date(iso).toLocaleTimeString("es-CO", {
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function formatCOP(n) {
    return `$${Number(n || 0).toLocaleString("es-CO")}`;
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

  function renderCapacity(zone, breakdown, history) {
    subtituloEl.textContent = `${zone.name} · Registra ingresos y salidas en tiempo real`;
    document.getElementById("aforoEnUso").textContent = breakdown.inUse;
    document.getElementById("aforoOperativos").textContent = `/ ${breakdown.operational} cupos operativos`;

    const pct = breakdown.occupancyPct;
    const badge = document.getElementById("aforoBadgePct");
    badge.textContent = `${pct}% ocupado`;
    badge.className =
      "px-3 py-1 rounded-full text-xs font-semibold " +
      (pct >= 90
        ? "bg-error/15 text-error"
        : pct >= 70
          ? "bg-warning/15 text-warning"
          : "bg-emerald-500/15 text-emerald-400");

    const barra = document.getElementById("aforoBarra");
    barra.style.width = `${Math.min(100, pct)}%`;
    barra.className =
      "h-3 rounded-full transition-all duration-300 " +
      (pct >= 90 ? "bg-error" : pct >= 70 ? "bg-warning" : "bg-primary-500");

    const umbral = Math.ceil(breakdown.operational * 0.9);
    document.getElementById("aforoAlertaTexto").textContent =
      pct >= 90
        ? `Alerta de aforo alto: ${breakdown.inUse} de ${breakdown.operational} cupos operativos en uso`
        : `Umbral de alerta: 90% (${umbral} cupos)`;

    document.getElementById("cntOcupados").textContent = breakdown.occupied;
    document.getElementById("cntReservados").textContent = breakdown.reserved;
    document.getElementById("cntLibres").textContent = breakdown.free;
    document.getElementById("cntDeshabilitados").textContent = breakdown.disabled;

    document.getElementById("infoDireccion").textContent = zone.address;
    document.getElementById("infoHorario").textContent = zone.schedule;
    document.getElementById("infoTarifa").textContent = formatCOP(zone.price);
    document.getElementById("infoTotalSlots").textContent = breakdown.total;

    btnIngreso.disabled = breakdown.free === 0;
    btnSalida.disabled = breakdown.inUse === 0;

    if (!history || history.length === 0) {
      historialEl.innerHTML =
        '<div class="py-8 text-center text-sm text-gray-400">Aún no se han registrado movimientos en esta sede.</div>';
      return;
    }

    const badgeMov = (m) => {
      if (m === "entry") {
        return '<span class="inline-block px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-xs font-medium">Ingreso</span>';
      }
      if (m === "exit") {
        return '<span class="inline-block px-2.5 py-0.5 rounded-full bg-gray-700 text-gray-200 text-xs font-medium">Salida</span>';
      }
      return '<span class="inline-block px-2.5 py-0.5 rounded-full bg-primary-500/15 text-primary-400 text-xs font-medium">Ajuste</span>';
    };

    historialEl.innerHTML = history
      .map(
        (h) => `
      <div class="grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-3 px-3 py-3 items-center text-sm">
        <div class="md:col-span-2 text-gray-300">${esc(formatHour(h.createdAt))}</div>
        <div class="md:col-span-2">${
          h.vehiclePlate
            ? `<span class="inline-block px-2 py-0.5 rounded bg-gray-700 text-xs font-semibold text-gray-100">${esc(h.vehiclePlate)}</span>`
            : '<span class="text-gray-500 text-xs">—</span>'
        }</div>
        <div class="md:col-span-2 text-gray-200 font-medium">${esc(h.slotLabel || "—")}</div>
        <div class="md:col-span-2">${badgeMov(h.movement)}</div>
        <div class="md:col-span-2 text-gray-200">${h.occupiedAfter} / ${h.totalAfter}</div>
        <div class="md:col-span-2 text-gray-400 text-xs">${esc(h.registeredBy)}</div>
      </div>`
      )
      .join("");
  }

  async function cargarAforo() {
    if (!activeZoneId) return;
    try {
      const data = await api(`/api/parking/${encodeURIComponent(activeZoneId)}/capacity`);
      renderCapacity(data.zone, data.breakdown, data.history);
    } catch (error) {
      mostrarMensaje(error.message, false);
    }
  }

  async function registrarMovimiento(tipo) {
    if (!activeZoneId) return;
    btnIngreso.disabled = true;
    btnSalida.disabled = true;
    try {
      const vehiclePlate = placaInput.value.trim();
      const data = await api(
        `/api/parking/${encodeURIComponent(activeZoneId)}/capacity/${tipo}`,
        "POST",
        vehiclePlate ? { vehiclePlate } : {}
      );
      placaInput.value = "";
      mostrarMensaje(data.message, true);
      await cargarAforo();
    } catch (error) {
      mostrarMensaje(error.message, false);
      await cargarAforo();
    }
  }

  selectZona.addEventListener("change", () => {
    activeZoneId = selectZona.value;
    cargarAforo();
  });

  btnIngreso.addEventListener("click", () => registrarMovimiento("entry"));
  btnSalida.addEventListener("click", () => registrarMovimiento("exit"));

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
      await cargarAforo();
    } catch (error) {
      mostrarMensaje(error.message, false);
    }
  })();
});
