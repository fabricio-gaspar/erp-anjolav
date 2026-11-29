import { maplibreGL } from "@maplibre/maplibre-gl-leaflet";
import { setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import { mapStyleUrl } from "@/lib/mapTiles";

setWorkerUrl(workerUrl);
export const createVectorLayer = () => maplibreGL({ style: mapStyleUrl });
