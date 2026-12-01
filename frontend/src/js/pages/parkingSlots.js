document.addEventListener("DOMContentLoaded", () => {
  const selectZona = document.getElementById("slotsZonaSelect");
  if (!selectZona) return;

  const sinZonasEl = document.getElementById("slotsSinZonas");
  const contenidoEl = document.getElementById("slotsContenido");
  const mensajeEl = document.getElementById("slotsMensaje");
  const subtituloEl = document.getElementById("slotsSubtitulo");
  const gridEl = document.getElementById("slotsGrid");
  const buscarInput = document.getElementById("buscarSlot");
  const nuevoSlotInput = document.getElementById("nuevoSlotLabel");
  const btnCrearSlot = document.getElementById("btnCrearSlot");

  const detalleTitulo = document.getElementById("detalleTitulo");
  const detalleBadge = document.getElementById("detalleBadge");
  const detalleVacio = document.getElementById("detalleVacio");
  const detalleBody = document.getElementById("detalleBody");
  const detallePlacaInput = document.getElementById("detallePlacaInput");
  const detalleAcciones = document.getElementById("detalleAcciones");

  let zones = [];
  let slots = [];
  let activeZoneId = null;
  let selectedSlotId = null;
  let statusFilter = "all";
  let searchQuery = "";
  let mensajeTimer = null;

  const STATUS_META = {
    free: { label: "Libre", tile: "bg-emerald-500/10 border-emerald-500/40", text: "text-emerald-400", badge: "bg-emerald-500/15 text-emerald-400" },
    occupied: { label: "Ocupado", tile: "bg-primary-500/10 border-primary-500/50", text: "text-gray-200", badge: "bg-primary-500/15 text-primary-400" },
    reserved: { label: "Reservado", tile: "bg-warning/10 border-warning/50", text: "text-warning", badge: "bg-warning/15 text-warning" },
    disabled: { label: "Deshabilitado", tile: "bg-gray-900 border-gray-700 border-dashed", text: "text-gray-500", badge: "bg-gray-700 text-gray-300" },
  };

  function esc(texto) {
    const div = document.createElement("div");
    div.textContent = texto ?? "";
    return div.innerHTML;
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

  function renderGrid() {
    const list = slots.filter((s) => {
      if (statusFilter !== "all" && s.status !== statusFilter) return false;
      if (!searchQuery) return true;
      return (
        s.label.toLowerCase().includes(searchQuery) ||
        String(s.vehiclePlate || "").toLowerCase().includes(searchQuery)
      );
    });

    if (list.length === 0) {
      gridEl.innerHTML =
        '<div class="col-span-full py-8 text-center text-sm text-gray-400">No hay slots que coincidan con el filtro.</div>';
      return;
    }

    gridEl.innerHTML = list
      .map((s) => {
        const meta = STATUS_META[s.status] || STATUS_META.free;
        const selected = String(s.id) === String(selectedSlotId);
        const ring = selected ? "ring-2 ring-primary-400" : "";
        const sub = s.status === "occupied" && s.vehiclePlate ? s.vehiclePlate : meta.label;
        const keyBadge = s.keyCustodyStatus === "handed_over"
          ? '<span title="Llaves en custodia" class="text-warning text-xs">🔑</span>'
          : (s.keyCustodyStatus === "pending_handover" ? '<span title="Llaves por entregar" class="text-gray-400 text-xs">🔑</span>' : "");

        return `
          <button type="button" class="slot-tile text-left p-3 rounded-xl border transition-all cursor-pointer ${meta.tile} ${ring}" data-id="${s.id}">
            <div class="flex items-center justify-between gap-1">
              <div class="text-sm font-bold ${s.status === "disabled" ? "text-gray-500" : "text-gray-50"}">${esc(s.label)}</div>
              ${keyBadge}
            </div>
            <div class="mt-3 text-xs font-medium truncate ${meta.text}">${esc(sub)}</div>
          </button>`;
      })
      .join("");
  }

  function renderDetalle() {
    const slot = slots.find((s) => String(s.id) === String(selectedSlotId));
    if (!slot) {
      detalleTitulo.textContent = "Selecciona un slot";
      detalleBadge.classList.add("hidden");
      detalleVacio.classList.remove("hidden");
      detalleBody.classList.add("hidden");
      return;
    }

    const meta = STATUS_META[slot.status] || STATUS_META.free;
    detalleTitulo.textContent = `Slot ${slot.label}`;
    detalleBadge.textContent = meta.label;
    detalleBadge.className = `px-2.5 py-0.5 rounded-full text-xs font-medium ${meta.badge}`;
    detalleVacio.classList.add("hidden");
    detalleBody.classList.remove("hidden");

    document.getElementById("detallePlaca").textContent = slot.vehiclePlate || "—";
    document.getElementById("detalleReserva").textContent = slot.reservationCode || "—";
    document.getElementById("detalleUsuario").textContent = slot.reservationUser || "—";
    document.getElementById("detalleDesde").textContent = slot.occupiedAt
      ? new Date(slot.occupiedAt).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" })
      : "—";
    const llavesEl = document.getElementById("detalleLlaves");
    if (llavesEl) {
      if (slot.keyCustodyStatus === "handed_over") {
        llavesEl.textContent = "En custodia";
        llavesEl.className = "px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-xs font-medium";
      } else if (slot.keyCustodyStatus === "pending_handover") {
        llavesEl.textContent = "Por entregar";
        llavesEl.className = "px-2 py-0.5 rounded-full bg-warning/15 text-warning text-xs font-medium";
      } else {
        llavesEl.textContent = "Conserva llaves";
        llavesEl.className = "text-xs font-medium text-gray-400";
      }
    }
    detallePlacaInput.value = slot.vehiclePlate || "";

    const actions = [];
    if (slot.status === "free") {
      actions.push(`<button type="button" class="btn-slot-status w-full py-2.5 px-4 rounded-lg bg-primary-500 text-white text-sm font-semibold hover:bg-primary-600 cursor-pointer" data-status="occupied">Marcar como ocupado</button>`);
      actions.push(`<button type="button" class="btn-slot-status w-full py-2.5 px-4 rounded-lg border border-error/40 bg-error/10 text-error text-sm font-medium hover:bg-error hover:text-white cursor-pointer" data-status="disabled">Deshabilitar slot</button>`);
    } else if (slot.status === "occupied" || slot.status === "reserved") {
      actions.push(`<button type="button" class="btn-slot-status w-full py-2.5 px-4 rounded-lg border border-gray-700 bg-gray-900 text-gray-100 text-sm font-semibold hover:bg-gray-700 cursor-pointer" data-status="free">Marcar como libre</button>`);
    } else if (slot.status === "disabled") {
      actions.push(`<button type="button" class="btn-slot-status w-full py-2.5 px-4 rounded-lg bg-primary-500 text-white text-sm font-semibold hover:bg-primary-600 cursor-pointer" data-status="free">Habilitar slot</button>`);
    }

    if (slot.status === "free" || slot.status === "disabled") {
      actions.push(`<button type="button" id="btnEliminarSlot" class="w-full py-2 px-4 rounded-lg border border-gray-700 text-gray-400 text-xs font-medium hover:border-error hover:text-error cursor-pointer">Eliminar slot</button>`);
    }

    detalleAcciones.innerHTML = actions.join("");
  }

  async function cargarSlots() {
    if (!activeZoneId) return;
    try {
      const data = await api(`/api/parking/${encodeURIComponent(activeZoneId)}/slots`);
      slots = data.slots;
      const b = data.breakdown;

      subtituloEl.textContent = `${data.zone.name} · ${b.total} slots (${b.operational} operativos)`;
      document.getElementById("fAll").textContent = b.total;
      document.getElementById("fFree").textContent = b.free;
      document.getElementById("fOccupied").textContent = b.occupied;
      document.getElementById("fReserved").textContent = b.reserved;
      document.getElementById("fDisabled").textContent = b.disabled;

      if (!slots.some((s) => String(s.id) === String(selectedSlotId))) {
        selectedSlotId = slots[0]?.id ?? null;
      }

      renderGrid();
      renderDetalle();
    } catch (error) {
      mostrarMensaje(error.message, false);
    }
  }

  selectZona.addEventListener("change", () => {
    activeZoneId = selectZona.value;
    selectedSlotId = null;
    cargarSlots();
  });

  buscarInput.addEventListener("input", (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    renderGrid();
  });

  document.querySelectorAll(".slot-filtro").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".slot-filtro").forEach((b) => {
        b.classList.remove("border-primary-500", "text-primary-400", "bg-primary-500/10");
        b.classList.add("border-gray-700", "bg-gray-800", "text-gray-300");
      });
      btn.classList.add("border-primary-500", "text-primary-400", "bg-primary-500/10");
      btn.classList.remove("border-gray-700", "bg-gray-800", "text-gray-300");
      statusFilter = btn.dataset.status;
      renderGrid();
    });
  });

  gridEl.addEventListener("click", (e) => {
    const tile = e.target.closest(".slot-tile");
    if (!tile) return;
    selectedSlotId = Number(tile.dataset.id);
    renderGrid();
    renderDetalle();
  });

  detalleAcciones.addEventListener("click", async (e) => {
    const statusBtn = e.target.closest(".btn-slot-status");
    if (statusBtn && selectedSlotId) {
      const nextStatus = statusBtn.dataset.status;
      statusBtn.disabled = true;
      try {
        const vehiclePlate = detallePlacaInput.value.trim();
        const data = await api(
          `/api/parking/${encodeURIComponent(activeZoneId)}/slots/${selectedSlotId}`,
          "PATCH",
          { status: nextStatus, ...(vehiclePlate ? { vehiclePlate } : {}) }
        );
        mostrarMensaje(data.message, true);
        await cargarSlots();
      } catch (error) {
        mostrarMensaje(error.message, false);
        statusBtn.disabled = false;
      }
      return;
    }

    if (e.target.id === "btnEliminarSlot" && selectedSlotId) {
      e.target.disabled = true;
      try {
        const data = await api(
          `/api/parking/${encodeURIComponent(activeZoneId)}/slots/${selectedSlotId}`,
          "DELETE"
        );
        selectedSlotId = null;
        mostrarMensaje(data.message, true);
        await cargarSlots();
      } catch (error) {
        mostrarMensaje(error.message, false);
        e.target.disabled = false;
      }
    }
  });

  btnCrearSlot.addEventListener("click", async () => {
    const label = nuevoSlotInput.value.trim();
    if (!label) {
      mostrarMensaje("Escribe una etiqueta para el nuevo slot (ej. A-21).", false);
      return;
    }
    btnCrearSlot.disabled = true;
    try {
      const data = await api(`/api/parking/${encodeURIComponent(activeZoneId)}/slots`, "POST", { label });
      nuevoSlotInput.value = "";
      selectedSlotId = data.slot.id;
      mostrarMensaje(data.message, true);
      await cargarSlots();
    } catch (error) {
      mostrarMensaje(error.message, false);
    } finally {
      btnCrearSlot.disabled = false;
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
      await cargarSlots();
    } catch (error) {
      mostrarMensaje(error.message, false);
    }
  })();
});
