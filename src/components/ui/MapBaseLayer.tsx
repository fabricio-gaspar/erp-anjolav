import { useEffect } from "react";
import { TileLayer, useMap } from "react-leaflet";
import type { maplibreGL } from "@maplibre/maplibre-gl-leaflet";
import { mapTileAttribution, mapTileUrl } from "@/lib/mapTiles";

interface MapBaseLayerProps {
  onErrorChange?: (hasError: boolean) => void;
}

export function MapBaseLayer({ onErrorChange }: MapBaseLayerProps) {
  const map = useMap();

  useEffect(() => {
    if (mapTileUrl) return;

    let disposed = false;
    let loaded = false;
    let layer: ReturnType<typeof maplibreGL> | undefined;
    void import("./vectorMapLayer").then(({ createVectorLayer }) => {
      if (disposed) return;
      layer = createVectorLayer();
      layer.addTo(map);
      const vectorMap = layer.getMaplibreMap();
      vectorMap.on("load", () => {
        loaded = true;
        if (!disposed) onErrorChange?.(false);
      });
      vectorMap.on("error", () => {
        if (!loaded && !disposed) onErrorChange?.(true);
      });
    }).catch(() => {
      if (!disposed) onErrorChange?.(true);
    });

    return () => {
      disposed = true;
      if (layer) map.removeLayer(layer);
    };
  }, [map, onErrorChange]);

  if (!mapTileUrl) return null;

  return (
    <TileLayer
      attribution={mapTileAttribution}
      url={mapTileUrl}
      eventHandlers={{
        load: () => onErrorChange?.(false),
        tileerror: () => onErrorChange?.(true),
      }}
    />
  );
}
