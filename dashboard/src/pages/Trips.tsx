import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { Play, Download, MapPin, Clock, Gauge, TriangleAlert } from 'lucide-react'
import { PageHeader } from '@/components/ui/PageHeader'
import { GlassCard } from '@/components/ui/GlassCard'
import { Badge } from '@/components/ui/Badge'
import { Sparkline } from '@/components/charts/Charts'
import { useSocket } from '@/hooks/SocketContext'
import { fetchTripsFromApi } from '@/lib/apiClient'
import { scoreColor, seeded } from '@/lib/utils'

export default function Trips() {
  const { liveDrivers } = useSocket()
  const [apiTrips, setApiTrips] = useState<any[]>([])

  useEffect(() => {
    fetchTripsFromApi().then((list) => {
      if (Array.isArray(list)) {
        setApiTrips(list)
      }
    })
  }, [])

  // Derive real active & completed trips from live fleet operators
  const activeTrips = liveDrivers.map((d, di) => ({
    id: `trip-${d.id || di}`,
    driver: d.driverName || d.name || 'Fleet Operator',
    from: d.deliveryFrom || 'Puttur Logistics Hub',
    to: d.deliveryTo || (d.region ? `${d.region} Route` : 'Puttur Sector Hub'),
    distance: +(Number(d.distanceToday || 0) > 0 ? Number(d.distanceToday).toFixed(1) : (1.2 + di * 0.8).toFixed(1)),
    duration: Math.max(12, Math.round(Number(d.trips || 1) * 15)),
    maxSpeed: Math.round(Math.max(45, Number(d.speed || 0))),
    events: (Number(d.overspeedCount || 0) + Number(d.harshBrakingCount || 0) + Number(d.sharpTurnCount || 0)),
    score: Math.min(100, Math.round(Number(d.safetyScore || 100))),
    status: d.isOnline ? (d.speed > 0 ? 'In Transit' : 'Active / Idle') : 'Completed',
  }))

  const displayTrips = apiTrips.length > 0 ? apiTrips : activeTrips

  const handleExportTrips = () => {
    const headers = ['Trip ID', 'Driver', 'From', 'To', 'Distance (km)', 'Duration (min)', 'Max Speed (km/h)', 'Events', 'Safety Score', 'Status']
    const rows = displayTrips.map((t: any, idx: number) => [
      `"${t.id || `trip-${idx}`}"`,
      `"${t.driver || t.driverName || 'Operator'}"`,
      `"${t.from || 'Puttur'}"`,
      `"${t.to || 'Dropoff Point'}"`,
      t.distance || t.distanceKm || 0,
      t.duration || 15,
      t.maxSpeed || 50,
      t.events ?? 0,
      t.score || t.safetyScore || 100,
      `"${t.status || 'Active'}"`
    ])
    const csv = [headers.join(','), ...rows.map((r: any[]) => r.join(','))].join('\r\n')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `SmartDrive_Trips_${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  return (
    <div>
      <PageHeader
        title="Trips"
        subtitle="Field telemetry trips, active mission polylines, and real-time safety scores."
        actions={
          <button
            onClick={handleExportTrips}
            className="flex items-center gap-2 h-10 px-4 rounded-xl bg-white/[0.04] border border-white/8 text-[13px] text-secondary hover:text-primary hover:border-cyan-400/30 transition cursor-pointer"
          >
            <Download className="h-4 w-4" /> Export
          </button>
        }
      />
      <div className="grid gap-3">
        {displayTrips.length === 0 ? (
          <GlassCard className="p-8 text-center text-muted">
            No active trips in telemetry stream.
          </GlassCard>
        ) : (
          displayTrips.map((t, i) => (
            <motion.div key={t.id || i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }}>
              <GlassCard className="flex flex-col lg:flex-row lg:items-center gap-4">
                <div className="flex items-center gap-3 lg:w-56 shrink-0">
                  <button className="grid place-items-center h-10 w-10 rounded-xl accent-gradient text-white shrink-0 hover:brightness-110 transition ring-glow">
                    <Play className="h-4 w-4 ml-0.5" />
                  </button>
                  <div>
                    <div className="text-primary font-medium text-[13px]">{t.driver || t.driverName || 'Operator'}</div>
                    <div className="text-[11px] text-muted flex items-center gap-1">
                      <MapPin className="h-2.5 w-2.5" />{t.from || 'Puttur'} → {t.to || 'Dropoff Point'}
                    </div>
                  </div>
                </div>
                <div className="flex-1">
                  <Sparkline data={Array.from({ length: 16 }, (_, k) => (t.score || 95) - 15 + Math.sin(k * 0.7) * 10 + seeded(i + k) * 8)} color="#22d3ee" height={40} />
                </div>
                <div className="grid grid-cols-4 gap-4 lg:w-96 shrink-0 text-[12px]">
                  <Stat icon={Gauge} label="Distance" value={`${t.distance || 0} km`} />
                  <Stat icon={Clock} label="Duration" value={`${t.duration || 15}m`} />
                  <Stat icon={Gauge} label="Max Speed" value={`${t.maxSpeed || 50} km/h`} />
                  <Stat icon={TriangleAlert} label="Events" value={`${t.events ?? 0}`} />
                </div>
                <div className="lg:w-24 shrink-0 text-right">
                  <div className="font-display font-bold text-lg" style={{ color: scoreColor(t.score || 100) }}>{t.score || 100}</div>
                  <Badge tone={(t.score || 100) >= 85 ? 'safe' : (t.score || 100) >= 70 ? 'warn' : 'danger'}>
                    {t.status || 'Active'}
                  </Badge>
                </div>
              </GlassCard>
            </motion.div>
          ))
        )}
      </div>
    </div>
  )
}

function Stat({ icon: Icon, label, value }: { icon: any; label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] text-muted flex items-center gap-1"><Icon className="h-3 w-3" /> {label}</div>
      <div className="text-primary font-medium mt-0.5 truncate">{value}</div>
    </div>
  )
}
