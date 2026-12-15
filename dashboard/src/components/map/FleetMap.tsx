import { useMemo, useEffect, useState, Fragment } from 'react'
import { MapContainer, TileLayer, Marker, Polyline, Polygon, useMap, Circle, Tooltip } from 'react-leaflet'
import L from 'leaflet'
import type { Driver, LivePothole } from '@/types'
import type { GeofenceZone } from '@/types/geofence'
import { FLEET_CENTER, contextZones } from '@/data/mockData'
import type { RegionOption } from '@/data/regionsData'
import { useOverpassSchools } from '@/hooks/useOverpassSchools'
import { HeatmapLayer } from '@/components/map/HeatmapLayer'
import { geocodeLocationExternal, searchLocationsExternal, type GeocodedLocation } from '@/services/geocodingService'
import { Search, MapPin, X, Navigation2, Check, Loader2, Sparkles, Send } from 'lucide-react'
import { isDriverInRegion } from '@/lib/regionMatcher'
import { useSocket } from '@/hooks/SocketContext'

const STATUS_COLOR: Record<string, string> = {
  safe: '#10b981', warning: '#f59e0b', emergency: '#ef4444', idle: '#3b82f6', offline: '#94a3b8',
}

function LocateControl() {
  const map = useMap()
  const [locating, setLocating] = useState(false)
  const [userLoc, setUserLoc] = useState<[number, number] | null>(null)

  const handleLocate = (e: React.MouseEvent) => {
    e.stopPropagation()
    setLocating(true)
    if (!navigator.geolocation) {
      alert("Geolocation is not supported by your browser")
      setLocating(false)
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords: [number, number] = [pos.coords.latitude, pos.coords.longitude]
        setUserLoc(coords)
        map.flyTo(coords, 16, { duration: 1.5 })
        setLocating(false)
      },
      (err) => {
        alert("Could not access your location: " + err.message)
        setLocating(false)
      },
      { enableHighAccuracy: true, timeout: 10000 }
    )
  }

  return (
    <>
      <div style={{ position: 'absolute', bottom: '24px', right: '16px', zIndex: 1000 }}>
        <button
          onClick={handleLocate}
          disabled={locating}
          title="Center to My Exact Location"
          className="bg-white hover:bg-emerald-50 text-emerald-600 border-2 border-emerald-500 rounded-full p-2.5 shadow-xl flex items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer"
        >
          {locating ? (
            <div className="w-5 h-5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
          ) : (
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <circle cx="12" cy="12" r="4" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 2v3m0 14v3M2 12h3m14 0h3" />
            </svg>
          )}
        </button>
      </div>
      {userLoc && (
        <>
          <Circle center={userLoc} radius={35} pathOptions={{ color: '#10b981', fillColor: '#10b981', fillOpacity: 0.25, weight: 2 }} />
          <Marker position={userLoc} icon={L.divIcon({
            className: 'my-loc-pointer',
            iconSize: [26, 26],
            iconAnchor: [13, 13],
            html: `<div style="width:26px;height:26px;background:#10b981;border:3px solid #fff;border-radius:50%;box-shadow:0 0 14px rgba(16,185,129,0.9);display:flex;align-items:center;justify-content:center;"><div style="width:8px;height:8px;background:#fff;border-radius:50%;"></div></div>`
          })} />
        </>
      )}
    </>
  )
}

// Map Tile Layers Configuration
export interface MapProviderConfig {
  name: string
  url: string
  referenceUrl?: string
  attribution: string
  maxZoom: number
  maxNativeZoom?: number
  className?: string
}

export const MAP_PROVIDERS: Record<string, MapProviderConfig> = {
  'tactical-dark': {
    name: 'Tactical Dark',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    referenceUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
    maxZoom: 19,
    maxNativeZoom: 16,
  },
  'cartodb-dark': {
    name: 'Tactical Dark',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    referenceUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
    maxZoom: 19,
    maxNativeZoom: 16,
  },
  'cyber-dark': {
    name: 'Cyberpunk Dark (OSM)',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
    className: 'tactical-dark-tile',
  },
  'google-satellite': {
    name: 'Satellite View',
    url: 'https://mt1.google.com/vt/lyrs=y,traffic&x={x}&y={y}&z={z}',
    attribution: '&copy; Google Satellite',
    maxZoom: 20,
  },
  'google-traffic': {
    name: '🚦 Live Real-Time Traffic',
    url: 'https://mt1.google.com/vt/lyrs=m,traffic&x={x}&y={y}&z={z}',
    attribution: '&copy; Google Maps Live Traffic',
    maxZoom: 20,
  },
  'openstreetmap': {
    name: 'Road Network',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap',
    maxZoom: 19,
  },
}

export type Vehicle3DType = 'scooter' | 'bike' | 'auto' | 'truck' | 'car'

function getVehicleIconDetails(driver: Driver): { path: string; width: number; height: number; type: Vehicle3DType } {
  const rawType = String(driver.appliedVehicle || (driver as any).vehicleType || '').toLowerCase().trim();
  const rawName = String((driver as any).vehicleName || (driver as any).vehicleModel || '').toLowerCase().trim();
  const text = `${rawType} ${rawName} ${driver.vehicleId || ''}`.toLowerCase();

  // 1. Strict Priority: Check explicit vehicle category/type first
  if (rawType.includes('scoot')) {
    return { path: '/markers/vehicle_scooter.png', width: 30, height: 68, type: 'scooter' };
  }
  if (rawType.includes('bike') || rawType.includes('motorcycle')) {
    return { path: '/markers/vehicle_bike.png', width: 32, height: 68, type: 'bike' };
  }
  if (rawType.includes('auto') || rawType.includes('rickshaw') || rawType.includes('3-wheel') || rawType.includes('3_wheel')) {
    return { path: '/markers/vehicle_auto.png', width: 38, height: 66, type: 'auto' };
  }
  if (rawType.includes('truck') || rawType.includes('van') || rawType.includes('lcv') || rawType.includes('pickup') || rawType.includes('lorry')) {
    return { path: '/markers/vehicle_truck.png', width: 46, height: 92, type: 'truck' };
  }
  if (rawType.includes('car') || rawType.includes('cab') || rawType.includes('taxi') || rawType.includes('sedan') || rawType.includes('suv')) {
    return { path: '/markers/vehicle_car.png', width: 38, height: 78, type: 'car' };
  }

  // 2. Fallback: Check vehicle model / name text keywords
  // Scooter / Scooty
  if (
    text.includes('scoot') ||
    text.includes('activa') ||
    text.includes('jupiter') ||
    text.includes('access') ||
    text.includes('dio') ||
    text.includes('vespa') ||
    text.includes('moped') ||
    text.includes('ather') ||
    text.includes('ola') ||
    text.includes('chetak') ||
    text.includes('pleasure') ||
    text.includes('pep') ||
    text.includes('burgman') ||
    text.includes('ntorq') ||
    text.includes('grazio') ||
    text.includes('ray')
  ) {
    return { path: '/markers/vehicle_scooter.png', width: 30, height: 68, type: 'scooter' };
  }

  // Motorcycle / Bike
  if (
    text.includes('bike') ||
    text.includes('motorcycle') ||
    text.includes('pulsar') ||
    text.includes('splendor') ||
    text.includes('bullet') ||
    text.includes('royal enfield') ||
    text.includes('apache') ||
    text.includes('ktm') ||
    text.includes('fz') ||
    text.includes('shine') ||
    text.includes('platina') ||
    text.includes('hunter') ||
    text.includes('classic 350')
  ) {
    return { path: '/markers/vehicle_bike.png', width: 32, height: 68, type: 'bike' };
  }

  // Auto Rickshaw
  if (
    text.includes('auto') ||
    text.includes('rickshaw') ||
    text.includes('3-wheel') ||
    text.includes('three-wheel') ||
    text.includes('tuk') ||
    text.includes('ape')
  ) {
    return { path: '/markers/vehicle_auto.png', width: 38, height: 66, type: 'auto' };
  }

  // Heavy Commercial Vehicle / Truck / LCV / Van
  if (
    text.includes('truck') ||
    text.includes('ace') ||
    text.includes('lcv') ||
    text.includes('van') ||
    text.includes('cargo') ||
    text.includes('pickup') ||
    text.includes('bolero') ||
    text.includes('lorry') ||
    text.includes('eicher') ||
    text.includes('dost')
  ) {
    return { path: '/markers/vehicle_truck.png', width: 46, height: 92, type: 'truck' };
  }

  // 5. Default: Car / Cab / Taxi (Sedan, Dzire, Etios, Swift)
  return { path: '/markers/vehicle_car.png', width: 38, height: 78, type: 'car' };
}

function getTacticalCode(driver: Driver, type: Vehicle3DType): string {
  const prefix = type === 'truck' ? 'T' : type === 'scooter' ? 'S' : type === 'auto' ? 'A' : type === 'bike' ? 'B' : 'C'
  const digits = (driver.vehicleId || driver.id || '').replace(/[^0-9]/g, '')
  if (digits.length >= 3) {
    return `${prefix}-${digits.slice(-3)}`
  }
  // Deterministic 3-digit number from driver name/id for uniform presentation
  const sum = (driver.name || driver.id || '100').split('').reduce((acc, c) => acc + c.charCodeAt(0), 0)
  const num = (sum % 900) + 100
  return `${prefix}-${num}`
}

function markerIcon(driver: Driver, active: boolean) {
  const isDeadZone = (driver as any).isDeadZone === true
  const isEmergency = driver.status === 'emergency'
  const isOffline = (driver.status === 'offline' || (driver as any).isOnline === false) && !isDeadZone
  const color = isDeadZone ? '#06b6d4' : isEmergency ? '#ef4444' : isOffline ? '#64748b' : (STATUS_COLOR[driver.status] || STATUS_COLOR.safe)
  const pulse = isEmergency || isDeadZone
  const heading = typeof driver.heading === 'number' ? driver.heading : 0
  const vehicle = getVehicleIconDetails(driver)
  const tacticalCode = getTacticalCode(driver, vehicle.type)
  const cleanName = (driver.name || 'Driver').replace(/\s+applicant/gi, '').split(' ')[0]

  const vWidth = active ? Math.round(vehicle.width * 1.18) : vehicle.width
  const vHeight = active ? Math.round(vehicle.height * 1.18) : vehicle.height
  const boxW = Math.max(vWidth + 36, 96)
  const boxH = vHeight + 48

  return L.divIcon({
    className: 'custom-fleet-vehicle-marker',
    iconSize: [boxW, boxH],
    iconAnchor: [boxW / 2, boxH / 2],
    html: `
      <div style="position:relative;width:${boxW}px;height:${boxH}px;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;">
        ${pulse ? `<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:${vWidth + 24}px;height:${vHeight + 24}px;border-radius:28px;background:${color};opacity:0.35;animation:pulse 1.2s infinite;pointer-events:none;"></div>` : ''}

        <!-- 3D Tactical Callout Tag Badge (e.g. T-102, C-215, B-309) -->
        <div style="
          position:absolute;
          top:0;
          display:flex;
          align-items:center;
          gap:4px;
          background:rgba(10, 15, 29, 0.96);
          border:1.5px solid ${isDeadZone ? '#06b6d4' : isEmergency ? '#ef4444' : '#22c55e'};
          box-shadow: 0 4px 14px rgba(0,0,0,0.85), 0 0 10px ${isDeadZone ? 'rgba(6,182,212,0.45)' : isEmergency ? 'rgba(239,68,68,0.45)' : 'rgba(34,197,94,0.35)'};
          border-radius:6px;
          padding:2px 7px;
          z-index:20;
          pointer-events:none;
        ">
          <span style="width:5px;height:5px;border-radius:50%;background:${color};box-shadow:0 0 6px ${color};"></span>
          <span style="font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11px; font-weight:900; color:#ffffff; letter-spacing:0.5px;">
            ${tacticalCode}
          </span>
          ${isDeadZone ? `<span style="padding:1px 4px;border-radius:4px;background:#0891b2;color:#fff;font-size:7.5px;font-weight:900;letter-spacing:0.4px;">DEAD ZONE</span>` : ''}
          ${isEmergency ? `<span style="padding:1px 4px;border-radius:4px;background:#dc2626;color:#fff;font-size:7.5px;font-weight:900;animation:pulse 0.8s infinite;">SOS</span>` : ''}
          ${(driver as any).approachingAlert ? `<span style="padding:1px 5px;border-radius:4px;background:#f59e0b;color:#000;font-size:7.5px;font-weight:900;letter-spacing:0.3px;animation:pulse 0.9s infinite;">⚠️ ${(driver as any).approachingAlert}</span>` : ''}
          ${((driver as any).orderItems || (driver as any).deliveryTo || (driver as any).activeOrder) ? `<span style="padding:1px 4px;border-radius:4px;background:#059669;color:#fff;font-size:7.5px;font-weight:900;letter-spacing:0.4px;">📦 ORDER</span>` : ''}
        </div>

        <!-- 3D Realistic Vehicle Body with Rotation & Depth Shadow -->
        <div style="
          position:relative;
          width:${vWidth}px;
          height:${vHeight}px;
          display:flex;
          align-items:center;
          justify-content:center;
          transform:rotate(${heading}deg);
          transition:transform 0.4s cubic-bezier(0.4, 0, 0.2, 1);
          filter: drop-shadow(0 12px 22px rgba(0,0,0,0.9)) drop-shadow(0 3px 6px rgba(0,0,0,0.95)) ${isDeadZone ? 'drop-shadow(0 0 12px #06b6d4)' : ''};
        ">
          <img 
            src="${vehicle.path}" 
            alt="${vehicle.type}" 
            style="width:100%;height:100%;object-fit:contain;pointer-events:none;display:block;" 
          />
        </div>

        <!-- Driver Name Pill -->
        <div style="
          position:absolute;
          bottom:0;
          background:rgba(15, 23, 42, 0.95);
          border:1px solid ${color};
          border-radius:9999px;
          padding:1px 7px;
          display:flex;
          align-items:center;
          gap:3px;
          box-shadow:0 3px 8px rgba(0,0,0,0.6);
          pointer-events:none;
        ">
          <span style="width:4px;height:4px;border-radius:50%;background:${color};"></span>
          <span style="font-size:8.5px;font-weight:800;color:#ffffff;white-space:nowrap;max-width:75px;overflow:hidden;text-overflow:ellipsis;">
            ${cleanName}
          </span>
        </div>
      </div>`,
  })
}

function FitRegionBounds({
  activeRegion,
  selectedDriver,
  isFullMap,
}: {
  activeRegion?: RegionOption | null
  selectedDriver?: Driver | null
  isFullMap: boolean
}) {
  const map = useMap()

  // Only smooth-pan to driver if the admin EXPLICITLY clicked on a specific driver
  useEffect(() => {
    if (!map || !selectedDriver?.location) return
    const { lat, lng } = selectedDriver.location
    if (typeof lat === 'number' && typeof lng === 'number' && lat !== 0 && lng !== 0) {
      map.panTo([lat, lng], { animate: true, duration: 1.0 })
    }
  }, [selectedDriver?.id, map])

  // Center/fit region when active region changes - NEVER force high zoom on live updates!
  useEffect(() => {
    if (!map || !activeRegion) return

    try {
      if (isFullMap) {
        map.setMaxBounds(undefined)
        map.flyTo(activeRegion.center, 12, { duration: 1.5 })
      } else {
        if (activeRegion.boundaryPolygon && activeRegion.boundaryPolygon.length >= 3) {
          const bounds = L.latLngBounds(activeRegion.boundaryPolygon as [number, number][])
          if (bounds.isValid()) {
            map.fitBounds(bounds, { padding: [80, 80], maxZoom: 14, animate: true, duration: 1.5 })
          }
        } else {
          map.flyTo(activeRegion.center, 13, { duration: 1.5 })
        }
      }
    } catch (err) {
      map.flyTo(activeRegion.center, 13)
    }
  }, [activeRegion?.id, activeRegion?.center?.[0], activeRegion?.center?.[1], isFullMap, map])

  return null
}

function FollowLiveDriverControl({ targetDriver }: { targetDriver?: Driver | null }) {
  const map = useMap()
  if (!targetDriver || !targetDriver.location || targetDriver.location.lat === 0) return null

  return (
    <div style={{ position: 'absolute', bottom: '78px', right: '16px', zIndex: 1000 }}>
      <button
        onClick={(e) => {
          e.stopPropagation()
          if (targetDriver.location) {
            map.flyTo([targetDriver.location.lat, targetDriver.location.lng], 17, { duration: 1.2 })
          }
        }}
        title={`Focus Live Driver: ${targetDriver.name}`}
        className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] px-3 py-2 rounded-full shadow-2xl flex items-center gap-1.5 transition-all hover:scale-105 active:scale-95 cursor-pointer uppercase tracking-wider"
      >
        <span className="w-2.5 h-2.5 rounded-full bg-slate-950 animate-ping" />
        <span>Live: {targetDriver.name?.split(' ')[0] || 'Driver'}</span>
      </button>
    </div>
  )
}


function externalPinIcon(loc: GeocodedLocation) {
  const shortName = (loc.displayName.split(',')[0] || 'Target').substring(0, 16)
  return L.divIcon({
    className: 'external-geocoded-pin',
    iconSize: [160, 52],
    iconAnchor: [80, 48],
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;cursor:pointer;">
        <div style="
          display:flex;
          align-items:center;
          gap:6px;
          background:rgba(15, 23, 42, 0.96);
          border:1.5px solid #f59e0b;
          box-shadow: 0 8px 24px rgba(245, 158, 11, 0.45), inset 0 0 10px rgba(245, 158, 11, 0.2);
          border-radius:9999px;
          padding:4px 11px;
          backdrop-filter:blur(8px);
          color:#ffffff;
          white-space:nowrap;
          font-family:Inter,system-ui,sans-serif;
        ">
          <span style="width:8px;height:8px;border-radius:50%;background:#f59e0b;box-shadow:0 0 8px #f59e0b;animation:pulse 1s infinite;display:inline-block;"></span>
          <span style="font-size:11px;font-weight:900;color:#fef3c7;letter-spacing:0.02em;">${shortName}</span>
          <span style="font-size:8px;font-weight:800;background:rgba(245,158,11,0.25);color:#fde68a;padding:1px 5px;border-radius:4px;text-transform:uppercase;">${loc.source}</span>
        </div>
        <div style="
          width: 0; 
          height: 0; 
          border-left: 6px solid transparent;
          border-right: 6px solid transparent;
          border-top: 8px solid #f59e0b;
          margin-top: -1px;
        "></div>
      </div>
    `,
  })
}

const schoolMarkerIcon = L.divIcon({
  className: 'school-badge-icon',
  html: `<div style="background: rgba(16, 185, 129, 0.25); border: 1.5px solid #10b981; color: #10b981; width: 26px; height: 26px; border-radius: 9999px; display: flex; align-items: center; justify-content: center; font-size: 13px; box-shadow: 0 0 10px rgba(16, 185, 129, 0.4); backdrop-filter: blur(4px);">🎒</div>`,
  iconSize: [26, 26],
  iconAnchor: [13, 13],
})

function MapLegendControl({ onSetTraffic, currentLevel }: {
  onSetTraffic?: (level: 'CLEAR' | 'MODERATE' | 'HEAVY', speedLimit: number, delay: number) => void;
  currentLevel?: string;
}) {
  return (
    <div style={{ position: 'absolute', bottom: '24px', left: '20px', zIndex: 1000, pointerEvents: 'auto' }}>
      <div className="bg-slate-950/92 backdrop-blur-md border border-white/10 rounded-xl px-3.5 py-2.5 shadow-2xl">
        <div className="text-[10px] font-black uppercase text-slate-400 tracking-wider mb-2">Fleet Radar Legend</div>
        <div className="flex flex-col gap-1.5 text-[11px] font-bold">
          <div className="flex items-center gap-2">
            <span className="w-3.5 h-3.5 rounded bg-emerald-500/25 border-2 border-emerald-400 flex items-center justify-center text-[10px]">
              🎒
            </span>
            <span className="text-emerald-300">School Zones (25 km/h)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3.5 h-3.5 rounded bg-amber-500/25 border-2 border-amber-400 flex items-center justify-center text-[10px]">
              ⚠️
            </span>
            <span className="text-amber-300">Road Hazards / Potholes</span>
          </div>
          <div className="pt-2 mt-1.5 border-t border-slate-800">
            <div className="flex items-center justify-between text-[10px] text-slate-300 font-bold mb-1">
              <span className="flex items-center gap-1.5">
                <span>🚦</span>
                <span>Live Traffic Flow</span>
              </span>
              <span className="text-emerald-400 flex items-center gap-1 font-mono text-[9px]">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                <span>Active</span>
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1 text-[8.5px] font-mono text-center">
              <button
                type="button"
                onClick={() => onSetTraffic?.('CLEAR', 50, 0)}
                title="Broadcast Clear Free-Flow Traffic (50 km/h)"
                className={`py-0.5 rounded cursor-pointer transition border ${currentLevel === 'CLEAR'
                    ? 'bg-emerald-500 text-slate-950 font-bold border-white'
                    : 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300 hover:bg-emerald-800/40'
                  }`}
              >
                &gt;50 Fast
              </button>
              <button
                type="button"
                onClick={() => onSetTraffic?.('MODERATE', 35, 4)}
                title="Broadcast Moderate Traffic (35 km/h limit, +4m delay)"
                className={`py-0.5 rounded cursor-pointer transition border ${currentLevel === 'MODERATE'
                    ? 'bg-amber-500 text-slate-950 font-bold border-white'
                    : 'bg-amber-950/60 border-amber-500/40 text-amber-300 hover:bg-amber-800/40'
                  }`}
              >
                25-40 Slow
              </button>
              <button
                type="button"
                onClick={() => onSetTraffic?.('HEAVY', 20, 12)}
                title="Broadcast Heavy Traffic Jam (20 km/h limit, +12m delay)"
                className={`py-0.5 rounded cursor-pointer transition border ${currentLevel === 'HEAVY'
                    ? 'bg-rose-500 text-white font-bold border-white animate-pulse'
                    : 'bg-rose-950/60 border-rose-500/40 text-rose-300 hover:bg-rose-800/40'
                  }`}
              >
                &lt;20 Jam
              </button>
              <button
                type="button"
                onClick={() => onSetTraffic?.('HEAVY', 10, 25)}
                title="Broadcast Gridlock Stop (10 km/h limit, +25m delay)"
                className="bg-red-950/90 border border-red-600/60 text-red-300 py-0.5 rounded cursor-pointer hover:bg-red-800/50 transition"
              >
                Stop
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function RoadPolyline({ start, end, color = '#06b6d4', weight = 5, dashArray = '6 10' }: {
  start: { lat: number; lng: number };
  end: { lat: number; lng: number };
  color?: string;
  weight?: number;
  dashArray?: string;
}) {
  const [coords, setCoords] = useState<[number, number][]>([[start.lat, start.lng], [end.lat, end.lng]]);

  // Round to ~100m to avoid rapid external API rate-limiting while moving
  const approxStartLat = Math.round(start.lat * 1000) / 1000;
  const approxStartLng = Math.round(start.lng * 1000) / 1000;

  useEffect(() => {
    let active = true;
    const fetchRoute = async () => {
      try {
        const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${start.lng},${start.lat};${end.lng},${end.lat}?overview=full&geometries=geojson`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.routes?.[0]?.geometry?.coordinates && active) {
          const mapped: [number, number][] = data.routes[0].geometry.coordinates.map((c: [number, number]) => [c[1], c[0]]);
          setCoords(mapped);
        }
      } catch (err) { }
    };
    fetchRoute();
    return () => { active = false; };
  }, [approxStartLat, approxStartLng, end.lat, end.lng]);

  const livePositions = useMemo(() => {
    if (coords.length > 1) {
      return [[start.lat, start.lng], ...coords.slice(1)] as [number, number][];
    }
    return [[start.lat, start.lng], [end.lat, end.lng]] as [number, number][];
  }, [coords, start.lat, start.lng, end.lat, end.lng]);

  return (
    <Polyline
      positions={livePositions}
      pathOptions={{
        color,
        weight,
        opacity: 0.95,
        lineCap: 'round',
        lineJoin: 'round',
        dashArray,
      }}
    />
  );
}

export function FleetMap({
  drivers,
  selectedId,
  onSelect,
  showHeat,
  potholes = [],
  showPotholes = false,
  geofences = [],
  onDeleteGeofence,
  mapMode = 'tactical-dark',
  showTraffic = true,
  activeRegion,
  isFullMap = false,
  relayTroubledDriver = null,
  relayCandidateDriver = null,
  isRelayMode = false,
  onSelectRelayCandidate,
}: {
  drivers: Driver[]
  selectedId: string | null
  onSelect: (id: string) => void
  showHeat: boolean
  potholes?: LivePothole[]
  showPotholes?: boolean
  geofences?: GeofenceZone[]
  onDeleteGeofence?: (id: string) => void
  mapMode?: string
  showTraffic?: boolean
  activeRegion?: RegionOption | null
  isFullMap?: boolean
  relayTroubledDriver?: Driver | null
  relayCandidateDriver?: Driver | null
  isRelayMode?: boolean
  onSelectRelayCandidate?: (driverId: string) => void
}) {
  const { schools: osmSchools } = useOverpassSchools(activeRegion ?? null)
  const { trafficCorridors, trafficCondition, emitSetTrafficCondition } = useSocket()

  // Marked locations resolved dynamically from external sources
  const [markedLocations, setMarkedLocations] = useState<GeocodedLocation[]>([])

  // Dynamically resolve driver destinations (deliveryTo) from external geocoding sources
  const [resolvedDestMap, setResolvedDestMap] = useState<Record<string, { lat: number; lng: number }>>({})

  // Dynamically verify and geocode active region center from external sources
  const [geocodedSectorCenter, setGeocodedSectorCenter] = useState<[number, number] | null>(null)

  useEffect(() => {
    if (activeRegion?.name) {
      geocodeLocationExternal(activeRegion.name, activeRegion.state, activeRegion.country).then(res => {
        if (res && typeof res.lat === 'number' && typeof res.lng === 'number' && !isNaN(res.lat)) {
          setGeocodedSectorCenter([res.lat, res.lng])
        }
      })
    }
  }, [activeRegion?.name, activeRegion?.state, activeRegion?.country])

  const fallbackLat = (activeRegion?.center && !isNaN(activeRegion.center[0]) && activeRegion.center[0] !== 0) ? activeRegion.center[0] : 12.7749
  const fallbackLng = (activeRegion?.center && !isNaN(activeRegion.center[1]) && activeRegion.center[1] !== 0) ? activeRegion.center[1] : 75.2023

  // Filter by active region with fallback to all drivers if region filter produces 0
  const regionActiveDrivers = useMemo(() => {
    if (!drivers || drivers.length === 0) return []
    if (!activeRegion || !activeRegion.id || activeRegion.id === 'all' || activeRegion.id === 'default') {
      return drivers
    }
    const filtered = drivers.filter(d => {
      if (!d) return false
      if ((d as any).isDeadZone === true || d.status === 'emergency' || d.status !== 'offline') return true
      return isDriverInRegion(d, activeRegion.id)
    })
    return filtered.length > 0 ? filtered : drivers
  }, [drivers, activeRegion])

  // Display all drivers with valid GPS coordinates (stationary, moving, or emergency)
  const validDrivers = useMemo(() => {
    return regionActiveDrivers.filter((d) => {
      if (!d || !d.location) return false
      const lat = d.location.lat
      const lng = d.location.lng
      if (typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) {
        return false
      }
      if (lat === 0 && lng === 0) {
        d.location.lat = (activeRegion?.center && !isNaN(activeRegion.center[0]) && activeRegion.center[0] !== 0) ? activeRegion.center[0] : 12.7749;
        d.location.lng = (activeRegion?.center && !isNaN(activeRegion.center[1]) && activeRegion.center[1] !== 0) ? activeRegion.center[1] : 75.2023;
      }
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return false
      }
      return true
    })
  }, [regionActiveDrivers])

  // Anti-overlap blossoming: Guarantee that no two drivers ever stack or merge on the exact same spot
  const spreadDrivers = useMemo(() => {
    const coordBuckets = new Map<string, number>()
    return validDrivers.map((d) => {
      if (!d.location) return d
      const key = `${d.location.lat.toFixed(3)},${d.location.lng.toFixed(3)}`
      const count = coordBuckets.get(key) || 0
      coordBuckets.set(key, count + 1)

      if (count === 0) return d

      // Radial blossom offset so overlapping drivers fan out neatly across roads
      const angle = count * ((2 * Math.PI) / 6)
      const distLat = 0.0022 * Math.cos(angle)
      const distLng = 0.0026 * Math.sin(angle)

      return {
        ...d,
        location: {
          lat: d.location.lat + distLat,
          lng: d.location.lng + distLng,
        },
      }
    })
  }, [validDrivers])

  const destinationsKey = validDrivers.map(d => d.deliveryTo).filter(Boolean).sort().join('|')

  useEffect(() => {
    validDrivers.forEach(d => {
      if (d.deliveryTo && (!d.destLat || !d.destLng) && !resolvedDestMap[d.deliveryTo]) {
        geocodeLocationExternal(d.deliveryTo, activeRegion?.state || 'Karnataka', activeRegion?.country || 'India').then(res => {
          if (res) {
            setResolvedDestMap(prev => ({ ...prev, [d.deliveryTo!]: { lat: res.lat, lng: res.lng } }))
          }
        })
      }
    })
  }, [destinationsKey, activeRegion?.state, activeRegion?.country, resolvedDestMap])

  // Only track target driver when explicitly selected by admin
  const selectedDriver = selectedId ? validDrivers.find(d => d.id === selectedId) : null
  const firstActiveDriver = validDrivers.find(d => d.status !== 'offline') || validDrivers[0]

  const initialCenter: [number, number] = geocodedSectorCenter || (activeRegion?.center && Array.isArray(activeRegion.center) && activeRegion.center.length === 2 && !isNaN(activeRegion.center[0]) ? activeRegion.center : (firstActiveDriver?.location ? [firstActiveDriver.location.lat, firstActiveDriver.location.lng] : [12.7749, 75.2023]))

  const activeProvider = MAP_PROVIDERS[mapMode] || MAP_PROVIDERS['tactical-dark'] || MAP_PROVIDERS['google-satellite']
  const sectorCenter = geocodedSectorCenter || activeRegion?.center

  return (
    <MapContainer center={initialCenter} zoom={activeRegion?.zoom || 13} zoomControl={false} className="h-full w-full" preferCanvas>
      <TileLayer
        key={mapMode}
        url={activeProvider.url}
        attribution={activeProvider.attribution}
        maxZoom={activeProvider.maxZoom}
        maxNativeZoom={activeProvider.maxNativeZoom}
        className={activeProvider.className}
      />
      {showTraffic && mapMode !== 'google-traffic' && mapMode !== 'google-satellite' && (
        <TileLayer
          key="traffic-live-overlay"
          url="https://mt1.google.com/vt?lyrs=h,traffic|seconds_into_week:-1&style=15&x={x}&y={y}&z={z}"
          attribution="&copy; Google Live Traffic"
          maxZoom={20}
          opacity={0.85}
          zIndex={500}
        />
      )}

      {/* School Safety Zones Across All Cities (OSM + Fallback Registry) */}
      {(osmSchools || []).map((sch) => (
        <Fragment key={`osm-school-${sch.id}`}>
          <Circle
            center={[sch.lat, sch.lng]}
            radius={250}
            pathOptions={{
              color: '#10b981',
              fillColor: '#10b981',
              fillOpacity: 0.18,
              weight: 2,
              dashArray: '5 6',
            }}
          >
            <Tooltip
              direction="top"
              offset={[0, -10]}
              className="bg-slate-950/95 border border-emerald-500/50 text-white rounded-xl shadow-2xl p-2.5 min-w-[240px]"
            >
              <div style={{ minWidth: '220px', backgroundColor: '#030712', color: '#ffffff' }} className="p-1">
                <div className="flex items-center justify-between gap-3 pb-2 border-b border-slate-800">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-sm shrink-0">🎒</span>
                    <span className="text-xs font-black uppercase text-white truncate tracking-wide">
                      {sch.name}
                    </span>
                  </div>
                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-500/60 shrink-0 shadow-sm">
                    25 KM/H MAX
                  </span>
                </div>
                <div className="text-[10px] text-slate-300 mt-2 font-medium flex items-center justify-between">
                  <span>Type: <strong className="text-emerald-400 capitalize">{sch.amenity || 'School'} Safety Zone</strong></span>
                  <span className="text-slate-400 font-mono text-[9px]">Radius: 250m</span>
                </div>
                <div className="text-[9px] text-emerald-400/90 font-mono mt-1 flex items-center gap-1">
                  <span>⚠️</span>
                  <span>Mandatory 25 km/h speed limit. Active student safety zone.</span>
                </div>
              </div>
            </Tooltip>
          </Circle>
          <Marker
            position={[sch.lat, sch.lng]}
            icon={schoolMarkerIcon}
          >
            <Tooltip
              direction="top"
              offset={[0, -14]}
              className="bg-slate-950/95 border border-emerald-500/60 text-white rounded-lg shadow-xl p-1.5 text-[10px] font-bold"
            >
              <div className="flex items-center gap-1 text-emerald-400 font-black">
                <span>🎒</span>
                <span>{sch.name} (25 km/h)</span>
              </div>
            </Tooltip>
          </Marker>
        </Fragment>
      ))}

      {activeProvider.referenceUrl && (
        <TileLayer
          key={`${mapMode}-ref`}
          url={activeProvider.referenceUrl}
          attribution=""
          maxZoom={activeProvider.maxZoom}
          maxNativeZoom={activeProvider.maxNativeZoom}
        />
      )}

      <FitRegionBounds activeRegion={activeRegion} selectedDriver={selectedDriver} isFullMap={isFullMap} />
      <LocateControl />

      {/* External Geocoded Locations Marked on the Map */}
      {markedLocations.map((loc, idx) => (
        <Marker
          key={`mark-${loc.lat}-${loc.lng}-${idx}`}
          position={[loc.lat, loc.lng]}
          icon={externalPinIcon(loc)}
        >
          <Tooltip direction="top" offset={[0, -25]} className="bg-slate-950/95 border border-amber-500/60 text-white rounded-xl shadow-2xl p-2.5 min-w-[210px]">
            <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-800">
              <span className="text-xs font-black text-amber-400 uppercase tracking-wide truncate">{loc.displayName.split(',')[0]}</span>
              <span className="text-[8px] font-bold uppercase tracking-wider bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded">{loc.source}</span>
            </div>
            <div className="text-[10px] text-slate-300 mt-1 font-medium">{loc.displayName}</div>
            <div className="text-[9px] font-mono text-emerald-400 mt-0.5 font-bold">
              Lat: {loc.lat.toFixed(5)} · Lng: {loc.lng.toFixed(5)}
            </div>
            <div className="flex items-center gap-1.5 mt-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  window.dispatchEvent(new CustomEvent('smartdrive_dispatch_to_coords', {
                    detail: {
                      address: loc.displayName,
                      name: loc.displayName.split(',')[0],
                      lat: loc.lat,
                      lng: loc.lng,
                    }
                  }))
                }}
                className="flex-1 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[9px] uppercase tracking-wider py-1 px-2 rounded-lg flex items-center justify-center gap-1 cursor-pointer transition"
              >
                <Send size={10} />
                <span>Dispatch Here</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setMarkedLocations(prev => prev.filter((_, i) => i !== idx))
                }}
                className="bg-slate-800 hover:bg-rose-500/40 text-slate-400 hover:text-rose-300 font-bold text-[9px] py-1 px-2 rounded-lg cursor-pointer transition"
              >
                Clear
              </button>
            </div>
          </Tooltip>
        </Marker>
      ))}

      {activeRegion?.boundaryPolygon && activeRegion.boundaryPolygon.length >= 3 && (
        <Polygon
          positions={activeRegion.boundaryPolygon}
          pathOptions={{
            color: '#10b981',
            fillColor: '#10b981',
            fillOpacity: isFullMap ? 0.05 : 0.08,
            weight: 2,
            dashArray: '6 8',
            lineCap: 'round',
            lineJoin: 'round',
          }}
        />
      )}

      {/* Pothole, Speed Hump & Road Destruction Heatmap Overlay */}
      {(showPotholes || showHeat) && potholes.map((pot) => {
        const isSpeedHump = pot.hazardType === 'SPEED_HUMP';
        const isRoadDamage = pot.hazardType === 'ROAD_DAMAGE' || pot.hazardType === 'ROAD_DESTRUCTION';
        const isConfirmed = pot.status === 'CONFIRMED' || (pot.detectionCount && pot.detectionCount >= 3) || pot.confirmedByDriver;

        const hazardColor = isSpeedHump ? '#f59e0b' : (isRoadDamage ? '#a855f7' : '#ef4444');
        const hazardLabel = isSpeedHump ? 'SPEED HUMP / BREAKER' : (isRoadDamage ? 'ROAD DESTRUCTION' : 'POTHOLE HAZARD');
        const hazardIcon = isSpeedHump ? '🛑' : (isRoadDamage ? '🚧' : '🕳️');

        return (
          <Circle
            key={pot.id}
            center={[pot.latitude, pot.longitude]}
            radius={isConfirmed ? 110 : 75}
            pathOptions={{
              color: hazardColor,
              fillColor: hazardColor,
              fillOpacity: isConfirmed ? 0.42 : 0.22 * (pot.intensity || 0.8),
              weight: isConfirmed ? 3 : 2,
              dashArray: isConfirmed ? undefined : '5 5',
            }}
          >
            <Tooltip direction="top" offset={[0, -10]} className="bg-slate-900 border border-slate-700 text-white text-[10px] font-bold p-2.5 rounded-xl shadow-2xl">
              <div className="flex items-center gap-1.5 font-black uppercase tracking-wide" style={{ color: hazardColor }}>
                <span className="text-xs">{hazardIcon}</span>
                <span>{isConfirmed ? ('CONFIRMED ' + hazardLabel) : ('REPORTED ' + hazardLabel)}</span>
              </div>
              <div className="text-white font-black mt-1 text-xs">{pot.roadName || 'Transit Corridor'}</div>
              <div className="mt-1">
                {isConfirmed ? (
                  <span className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-400 border border-emerald-500/40 font-bold">
                    ✓ Verified by {pot.detectionCount || 3}+ passes {pot.confirmedByDriver ? '& Driver Confirmed' : ''}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-500/40 font-medium">
                    Hit #{pot.detectionCount || 1} • Awaiting verification
                  </span>
                )}
              </div>
              <div className="text-slate-400 text-[9px] mt-1 font-mono">
                Vibration: {(pot.vibrationRate || 2.1).toFixed(1)}G · Logged by {pot.driverName || 'Driver'}
              </div>
            </Tooltip>
          </Circle>
        );
      })}

      {/* Dynamic Speed Restriction Geofences (Custom/Admin Created) */}
      {geofences
        .filter((geo) => geo.type !== 'school' && geo.type !== 'deadzone')
        .map((geo) => {
          const isDeadZoneType = geo.type === 'deadzone';
          return (
            <Circle
              key={geo.id}
              center={[geo.centerLat, geo.centerLng]}
              radius={geo.radiusMeters}
              pathOptions={{
                color: isDeadZoneType ? '#06b6d4' : (geo.color || '#38bdf8'),
                fillColor: isDeadZoneType ? '#0891b2' : (geo.color || '#38bdf8'),
                fillOpacity: isDeadZoneType ? 0.28 : 0.16,
                weight: isDeadZoneType ? 3.5 : 2.5,
                dashArray: isDeadZoneType ? '4 8' : '6 6',
              }}
            >
              <Tooltip
                direction="top"
                offset={[0, -10]}
                className="bg-slate-950/95 border border-white/20 text-white rounded-xl shadow-2xl p-2.5 min-w-[240px]"
              >
                <div style={{ minWidth: '230px', backgroundColor: '#030712', color: '#ffffff' }} className="p-1">
                  <div className="flex items-center justify-between gap-3 pb-2 border-b border-slate-800">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-sm shrink-0">{isDeadZoneType ? '📡' : '🛡️'}</span>
                      <span className="text-xs font-black uppercase text-white truncate tracking-wide">
                        {geo.name || (isDeadZoneType ? 'Ghat Dead Zone' : 'Restricted Speed Zone')}
                      </span>
                    </div>
                    {isDeadZoneType ? (
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-cyan-950 text-cyan-300 border border-cyan-500/60 shrink-0 shadow-sm">
                        DEAD ZONE
                      </span>
                    ) : (
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-950 text-amber-300 border border-amber-500/60 shrink-0 shadow-sm">
                        {geo.speedLimitKph} KM/H MAX
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-200 mt-2 font-mono flex items-center justify-between">
                    <span>Radius: <strong className="text-white font-bold">{geo.radiusMeters}m</strong></span>
                    <span className="text-slate-400 font-semibold">{geo.centerLat.toFixed(4)}, {geo.centerLng.toFixed(4)}</span>
                  </div>
                  {onDeleteGeofence && (
                    <div className="mt-2.5 pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2">
                      <span className="text-[9px] text-slate-400 uppercase tracking-wider font-semibold">Geofence Control</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onDeleteGeofence(geo.id)
                        }}
                        className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-black cursor-pointer transition shadow-md flex items-center gap-1"
                      >
                        <span>🗑️</span>
                        <span>Delete Geofence</span>
                      </button>
                    </div>
                  )}
                </div>
              </Tooltip>
            </Circle>
          );
        })}

      {/* 70/30 PARTNERSHIP RELAY TACTICAL CORRIDOR (Only when relay mode is active) */}
      {isRelayMode && relayTroubledDriver?.location && relayCandidateDriver?.location && (() => {
        const start = relayTroubledDriver.location;
        const end = relayCandidateDriver.location;
        const midLat = (start.lat + end.lat) / 2;
        const midLng = (start.lng + end.lng) / 2;
        const dLat = (end.lat - start.lat) * 111;
        const dLng = (end.lng - start.lng) * 111 * Math.cos(midLat * Math.PI / 180);
        const distKm = Math.round(Math.sqrt(dLat * dLat + dLng * dLng) * 10) / 10;
        const etaMin = Math.max(2, Math.round((distKm / 35) * 60));

        return (
          <>
            <RoadPolyline
              start={start}
              end={end}
              color="#06b6d4"
              weight={5}
              dashArray="6 10"
            />
            <Circle center={[start.lat, start.lng]} radius={40} pathOptions={{ color: '#f43f5e', fillColor: '#f43f5e', fillOpacity: 0.35, weight: 3 }} />
            <Circle center={[end.lat, end.lng]} radius={40} pathOptions={{ color: '#06b6d4', fillColor: '#06b6d4', fillOpacity: 0.35, weight: 3 }} />
            <Circle center={[midLat, midLng]} radius={12} pathOptions={{ color: '#06b6d4', fillColor: '#0891b2', fillOpacity: 0.9, weight: 2 }}>
              <Tooltip permanent direction="top" offset={[0, -12]} className="bg-slate-950 border border-cyan-400 text-white font-mono text-[9px] font-bold px-2 py-1 rounded-lg shadow-2xl">
                🤝 70/30 RELAY CORRIDOR · {distKm} km · ~{etaMin}m ETA
              </Tooltip>
            </Circle>
          </>
        );
      })()}

      {/* 📦 ACTIVE DELIVERY MISSION ROUTE & DROP POINT - ONLY VISIBLE WHEN USER CLICKS THE VEHICLE */}
      {selectedDriver && (selectedDriver as any).destLat && (selectedDriver as any).destLng && selectedDriver.location?.lat && selectedDriver.location?.lng && (() => {
        const d = selectedDriver;
        const destLat = (d as any).destLat;
        const destLng = (d as any).destLng;
        const orderItems = (d as any).orderItems || 'Active Delivery';
        const deliveryTo = (d as any).deliveryTo || 'Destination';
        const cleanName = (d.name || 'Driver').replace(/\s+applicant/gi, '').split(' ')[0];

        return (
          <Fragment key={`delivery-mission-${d.id}`}>
            {/* Route Polyline from vehicle current location to drop destination */}
            <RoadPolyline
              start={d.location}
              end={{ lat: destLat, lng: destLng }}
              color="#10b981"
              weight={5}
              dashArray="6 6"
            />

            {/* Destination Dropoff Pin Marker */}
            <Marker
              position={[destLat, destLng]}
              icon={L.divIcon({
                className: 'custom-destination-marker',
                iconSize: [32, 32],
                iconAnchor: [16, 32],
                html: `
                  <div style="position:relative;display:flex;flex-direction:column;align-items:center;cursor:pointer;">
                    <div style="
                      background:rgba(10, 15, 29, 0.96);
                      border:1.5px solid #10b981;
                      box-shadow:0 0 14px rgba(16,185,129,0.7);
                      border-radius:6px;
                      padding:3px 8px;
                      font-size:9.5px;
                      font-weight:900;
                      color:#6ee7b7;
                      white-space:nowrap;
                      pointer-events:none;
                      transform:translateY(-2px);
                    ">
                      🏁 ${cleanName} Drop Point
                    </div>
                    <div style="font-size:24px;filter:drop-shadow(0 3px 6px rgba(0,0,0,0.85));">📍</div>
                  </div>
                `
              })}
            >
              <Tooltip permanent direction="top" offset={[0, -32]} className="bg-slate-950 text-white border border-emerald-500/60 rounded-xl p-2.5 font-sans shadow-2xl">
                <div className="text-[11px] font-bold text-emerald-400">📦 {orderItems}</div>
                <div className="text-[10px] text-slate-300">Dropoff: {deliveryTo}</div>
              </Tooltip>
            </Marker>
          </Fragment>
        );
      })()}

      {spreadDrivers.map((d) => {
        const isDeadZone = (d as any).isDeadZone === true
        const isOffline = (d.status === 'offline' || (d as any).isOnline === false) && !isDeadZone
        const cleanName = (d.name || 'Driver').replace(/\s+applicant/gi, '').trim()
        const isRelaySelected = isRelayMode && relayCandidateDriver?.id === d.id
        const isRelayTroubled = isRelayMode && relayTroubledDriver?.id === d.id

        return (
          <Marker
            key={d.id}
            position={[d.location.lat, d.location.lng]}
            icon={markerIcon(d, selectedId === d.id || isRelaySelected || isRelayTroubled)}
            eventHandlers={{
              click: () => {
                if (isRelayMode && onSelectRelayCandidate) {
                  onSelectRelayCandidate(d.id)
                } else {
                  onSelect(d.id)
                }
              }
            }}
            zIndexOffset={isDeadZone ? 500 : (isRelaySelected || isRelayTroubled ? 600 : 0)}
          >
            <Tooltip direction="top" offset={[0, -22]} className="bg-slate-950/95 border border-slate-700 text-white rounded-xl shadow-2xl p-2.5 font-sans min-w-[190px]">
              <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-800">
                <span className="text-xs font-black text-white">{cleanName}</span>
                {isRelayTroubled ? (
                  <span className="text-[8px] font-black uppercase tracking-wider bg-rose-500/20 text-rose-300 border border-rose-500/40 px-1.5 py-0.5 rounded">
                    📦 30% TROUBLED ORIGIN
                  </span>
                ) : isRelaySelected ? (
                  <span className="text-[8px] font-black uppercase tracking-wider bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 px-1.5 py-0.5 rounded">
                    🚀 70% RELAY CANDIDATE
                  </span>
                ) : isDeadZone ? (
                  <span className="text-[8px] font-black uppercase tracking-wider bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 px-1.5 py-0.5 rounded">
                    📡 DEAD ZONE (GHAT)
                  </span>
                ) : isOffline ? (
                  <span className="text-[8px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/40 px-1.5 py-0.5 rounded">
                    📡 NO NETWORK
                  </span>
                ) : (
                  <span className="text-[8px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-1.5 py-0.5 rounded">
                    ● ONLINE
                  </span>
                )}
              </div>
              <div className="text-[10px] text-slate-300 mt-1">
                {isDeadZone ? (
                  <span className="text-cyan-300 font-bold">Offline Buffer Active • Last Known GPS</span>
                ) : isOffline ? (
                  <span className="text-amber-400 font-semibold">Last Known Location (Offline)</span>
                ) : (
                  <span>Speed: <strong className="text-emerald-400 font-bold">{d.speed || 0} km/h</strong></span>
                )}
              </div>
              <div className="text-[9px] font-mono text-slate-400 mt-0.5">
                Lat: {d.location.lat.toFixed(4)} · Lng: {d.location.lng.toFixed(4)}
              </div>
            </Tooltip>
          </Marker>
        )
      })}
      {/* Real-Time Live Traffic Status Pill on Tactical Map */}
      {trafficCondition && (
        <div style={{ position: 'absolute', top: '115px', left: '16px', zIndex: 400, pointerEvents: 'auto' }}>
          <div className="bg-slate-950/95 backdrop-blur-md border border-white/10 rounded-2xl px-3.5 py-2 shadow-2xl flex items-center gap-2.5">
            <span className="flex h-2.5 w-2.5 relative">
              <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${trafficCondition.level === 'HEAVY' ? 'bg-rose-400' :
                  trafficCondition.level === 'MODERATE' ? 'bg-amber-400' : 'bg-emerald-400'
                }`}></span>
              <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${trafficCondition.level === 'HEAVY' ? 'bg-rose-500' :
                  trafficCondition.level === 'MODERATE' ? 'bg-amber-500' : 'bg-emerald-500'
                }`}></span>
            </span>
            <div className="text-left font-mono">
              <div className="text-[11px] font-bold text-white flex items-center gap-1.5">
                <span>🚦 {trafficCondition.level} TRAFFIC</span>
                <span className="text-slate-400">•</span>
                <span className="text-cyan-400">{trafficCondition.speedLimit || 35} KM/H LIMIT</span>
              </div>
              <div className="text-[9px] text-slate-400">
                {trafficCondition.roadName || 'Main Corridor'} • {trafficCondition.delayMinutes ? `+${trafficCondition.delayMinutes}m delay` : 'Flow clear'}
              </div>
            </div>
          </div>
        </div>
      )}

      <MapLegendControl
        currentLevel={trafficCondition?.level}
        onSetTraffic={(lvl, spd, dly) => {
          emitSetTrafficCondition({
            level: lvl,
            speedLimit: spd,
            delayMinutes: dly,
            roadName: activeRegion?.name ? `${activeRegion.name} Corridor` : 'Sector Highway',
          })
        }}
      />
    </MapContainer>
  )
}
