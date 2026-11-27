"use client";
import { useEffect, useRef } from "react";
import type { Map as LeafletMap, LayerGroup } from "leaflet";
import type { CompResult, Subject } from "@/lib/types";

interface Props {
  subject: Subject;
  comps: CompResult[];
  highlight: string | null;
  onSelect: (leaseId: string) => void;
}

const fmt = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export default function CompMap({ subject, comps, highlight, onSelect }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const LRef = useRef<typeof import("leaflet") | null>(null);
  const selectRef = useRef(onSelect);
  const fittedKey = useRef("");
  useEffect(() => {
    selectRef.current = onSelect;
  }, [onSelect]);

  // create the map once (Leaflet touches window, so it is imported on the client only)
  useEffect(() => {
    let cancelled = false;
    import("leaflet").then((L) => {
      if (cancelled || !el.current || map.current) return;
      LRef.current = L;
      map.current = L.map(el.current, { zoomControl: true, scrollWheelZoom: false, attributionControl: true }).setView([subject.lat, subject.lng], 14);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19,
        className: "osm-tiles",
      }).addTo(map.current);
      layer.current = L.layerGroup().addTo(map.current);
      draw();
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject.id]);

  function draw() {
    const L = LRef.current;
    if (!L || !map.current || !layer.current) return;
    layer.current.clearLayers();
    const pts: [number, number][] = [[subject.lat, subject.lng]];
    for (const c of comps) {
      const on = c.included;
      const hl = highlight === c.lease.id;
      const icon = L.divIcon({
        className: "",
        html: `<div style="display:grid;place-items:center;width:${hl ? 30 : 24}px;height:${hl ? 30 : 24}px;border-radius:50%;background:${on ? "#127a70" : "#c4c9d1"};color:#fff;font:600 11px system-ui;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)">C${c.index}</div>`,
        iconSize: [hl ? 30 : 24, hl ? 30 : 24],
        iconAnchor: [hl ? 15 : 12, hl ? 15 : 12],
      });
      const m = L.marker([c.lease.lat, c.lease.lng], { icon, zIndexOffset: hl ? 500 : on ? 100 : 0 })
        .bindTooltip(
          `<b>C${c.index} · ${esc(c.lease.title)}</b><br/>${c.lease.bhk} BHK · ${c.lease.sqft} sq ft · ${esc(c.lease.location.streetType)}<br/>Leased ${fmt(c.lease.rent)} → adj. ${fmt(c.adjustedRent)}<br/>${Math.round(c.similarity * 100)}% match${on ? "" : " · excluded"}`,
          { direction: "top", offset: [0, -10] },
        )
        .on("click", () => selectRef.current(c.lease.id));
      m.addTo(layer.current);
      pts.push([c.lease.lat, c.lease.lng]);
    }
    const subjIcon = L.divIcon({
      className: "",
      html: `<div style="display:grid;place-items:center;width:34px;height:34px;border-radius:9px;background:#c2410c;color:#fff;font:700 13px system-ui;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.4)">★</div>`,
      iconSize: [34, 34],
      iconAnchor: [17, 17],
    });
    L.marker([subject.lat, subject.lng], { icon: subjIcon, zIndexOffset: 1000 }).bindTooltip(`<b>${esc(subject.title)}</b><br/>Property being priced`, { direction: "top", offset: [0, -14] }).addTo(layer.current);
    L.circle([subject.lat, subject.lng], { radius: 1500, color: "#127a70", weight: 1, fillOpacity: 0.03, dashArray: "4 4" }).addTo(layer.current);
    const key = comps.map((c) => c.lease.id).join(",");
    if (pts.length > 1 && key !== fittedKey.current) {
      fittedKey.current = key;
      map.current.fitBounds(L.latLngBounds(pts), { padding: [28, 28], maxZoom: 15 });
    }
  }

  useEffect(() => {
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comps, highlight]);

  return <div ref={el} className="map" aria-label="Map of the property and its comparables" />;
}
