document.addEventListener("DOMContentLoaded", () => {
  const selectZona = document.getElementById("resumenZonaSelect");
  if (!selectZona) return;

  const sinZonasEl = document.getElementById("resumenSinZonas");
  const contenidoEl = document.getElementById("resumenContenido");
  const mensajeEl = document.getElementById("resumenMensaje");
  const subtituloEl = document.getElementById("resumenSubtitulo");
  const chartEl = document.getElementById("resumenChart");
  const llavesListaEl = document.getElementById("resumenLlavesLista");
  const actividadEl = document.getElementById("resumenActividad");

  let activeZoneId = null;

  function esc(texto) {
    const div = document.createElement("div");
    div.textContent = texto ?? "";
    return div.innerHTML;
  }

  function formatHour(iso) {
    return new Date(iso).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" });
  }

  function formatCOP(n) {
    return `$${Number(n || 0).toLocaleString("es-CO")}`;
  }

  function mostrarError(texto) {
    if (!mensajeEl) return;
    mensajeEl.className = "px-4 py-3 rounded-xl border text-sm bg-error/10 border-error/40 text-error";
    mensajeEl.textContent = "⚠️ " + texto;
  }

  async function api(url) {
    const res = await fetch(url);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.message || "No se pudo cargar el resumen.");
    }
    return data;
  }

  function renderDashboard(data) {
    const { zone, breakdown, revenueToday, reservationsToday, keys, hourly, recentActivity } = data;
    subtituloEl.textContent = `${zone.name} · ${zone.address}`;

    const q = `?zoneId=${encodeURIComponent(zone.id)}`;
    document.getElementById("linkAforo").href = `/parqueadero/aforo${q}`;
    document.getElementById("linkLlaves").href = `/parqueadero/llaves${q}`;
    document.getElementById("linkSlots").href = `/parqueadero/slots${q}`;

    // KPIs
    document.getElementById("kpiAforo").textContent = `${breakdown.inUse} / ${breakdown.operational}`;
    document.getElementById("kpiAforoPct").textContent = `${breakdown.occupancyPct}% ocupado`;
    document.getElementById("kpiLibres").textContent = breakdown.free;
    document.getElementById("kpiDeshabilitados").textContent = `${breakdown.disabled} deshabilitados`;
    document.getElementById("kpiLlaves").textContent = keys.handedOver;
    document.getElementById("kpiLlavesHint").textContent =
      keys.pendingHandover > 0
        ? `${keys.pendingHandover} por entregar`
        : `${keys.returnedToday} devueltas hoy`;
    document.getElementById("kpiIngresos").textContent = formatCOP(revenueToday);
    document.getElementById("kpiReservasHoy").textContent =
      `${reservationsToday} ${reservationsToday === 1 ? "reserva hoy" : "reservas hoy"}`;

    // Gráfica de barras por hora
    const maxVal = Math.max(breakdown.operational || 1, ...hourly.map((h) => h.count), 1);
    chartEl.style.display = "grid";
    chartEl.style.gridTemplateColumns = `repeat(${hourly.length}, minmax(0, 1fr))`;
    chartEl.innerHTML = hourly
      .map((h) => {
        const px = Math.max(8, Math.round((h.count / maxVal) * 140));
        const barColor = h.isCurrent ? "bg-primary-400" : "bg-primary-600";
        return `
          <div class="flex flex-col items-center gap-1.5" title="${esc(h.label)}: ${h.count} vehículos">
            <div class="w-full max-w-8 rounded-t ${barColor} transition-all" style="height: ${px}px"></div>
            <span class="text-[10px] text-gray-500 whitespace-nowrap">${esc(h.label)}</span>
          </div>`;
      })
      .join("");

    // Llaves pendientes
    if (!keys.pendingList || keys.pendingList.length === 0) {
      llavesListaEl.innerHTML =
        '<div class="py-6 text-center text-sm text-gray-400">No hay llaves pendientes ni en custodia.</div>';
    } else {
      llavesListaEl.innerHTML = keys.pendingList
        .map((k) => {
          const pill =
            k.status === "handed_over"
              ? '<span class="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-xs font-medium">En custodia</span>'
              : '<span class="px-2.5 py-0.5 rounded-full bg-warning/15 text-warning text-xs font-medium">Por entregar</span>';
          return `
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="text-sm font-semibold text-gray-100">${esc(k.vehiclePlate)}</div>
                <div class="text-xs text-gray-400 truncate">${esc(k.customerName)}${k.slotLabel ? ` · ${esc(k.slotLabel)}` : ""}</div>
              </div>
              ${pill}
            </div>`;
        })
        .join("");
    }

    // Actividad reciente
    if (!recentActivity || recentActivity.length === 0) {
      actividadEl.innerHTML =
        '<div class="py-6 text-center text-sm text-gray-400">Sin movimientos recientes en esta sede.</div>';
      return;
    }

    const metaMov = {
      entry: { label: "Ingreso de vehículo", badge: "bg-emerald-500/15 text-emerald-400", status: "Registrado" },
      exit: { label: "Salida de vehículo", badge: "bg-gray-700 text-gray-200", status: "Completado" },
      adjustment: { label: "Ajuste de slot", badge: "bg-primary-500/15 text-primary-400", status: "Actualizado" },
    };

    actividadEl.innerHTML = recentActivity
      .map((a) => {
        const m = metaMov[a.movement] || metaMov.adjustment;
        return `
          <div class="grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-3 px-3 py-3 items-center text-sm">
            <div class="md:col-span-2 text-gray-300">${esc(formatHour(a.createdAt))}</div>
            <div class="md:col-span-2">${
              a.vehiclePlate
                ? `<span class="inline-block px-2 py-0.5 rounded bg-gray-700 text-xs font-semibold text-gray-100">${esc(a.vehiclePlate)}</span>`
                : '<span class="text-gray-500 text-xs">—</span>'
            }</div>
            <div class="md:col-span-4 text-gray-200">${esc(m.label)}</div>
            <div class="md:col-span-2 text-gray-300 font-medium">${esc(a.slotLabel || "—")}</div>
            <div class="md:col-span-2"><span class="inline-block px-2.5 py-0.5 rounded-full text-xs font-medium ${m.badge}">${esc(m.status)}</span></div>
          </div>`;
      })
      .join("");
  }

  async function cargarResumen() {
    if (!activeZoneId) return;
    try {
      const data = await api(`/api/parking/${encodeURIComponent(activeZoneId)}/dashboard`);
      renderDashboard(data);
    } catch (error) {
      mostrarError(error.message);
    }
  }

  selectZona.addEventListener("change", () => {
    activeZoneId = selectZona.value;
    cargarResumen();
  });

  (async function init() {
    try {
      const data = await api("/api/parking/my-zones");
      if (data.zones.length === 0) {
        selectZona.classList.add("hidden");
        contenidoEl.classList.add("hidden");
        sinZonasEl.classList.remove("hidden");
        return;
      }

      const params = new URLSearchParams(window.location.search);
      const fromUrl = params.get("zoneId");
      activeZoneId = data.zones.some((z) => z.id === fromUrl) ? fromUrl : data.zones[0].id;

      selectZona.innerHTML = data.zones
        .map((z) => `<option value="${esc(z.id)}">${esc(z.name)}</option>`)
        .join("");
      selectZona.value = activeZoneId;
      await cargarResumen();
    } catch (error) {
      mostrarError(error.message);
    }
  })();
});
