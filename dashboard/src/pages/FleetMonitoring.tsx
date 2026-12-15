import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Gauge, Battery, Wifi, Satellite, MapPin } from 'lucide-react'
import { PageHeader } from '@/components/ui/PageHeader'
import { GlassCard } from '@/components/ui/GlassCard'
import { Avatar } from '@/components/ui/Avatar'
import { Badge } from '@/components/ui/Badge'
import { useSocket } from '@/hooks/SocketContext'
import { cn, scoreColor } from '@/lib/utils'

const STATUS_LABEL: Record<string, string> = { safe: 'On Trip', warning: 'Warning', emergency: 'Emergency', idle: 'Idle', offline: 'Offline' }

export default function FleetMonitoring() {
  const navigate = useNavigate()
  const { liveDrivers } = useSocket()

  return (
    <div>
      <PageHeader title="Fleet Monitoring" subtitle="Every active driver and vehicle at a glance — live telemetry snapshot." />
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {liveDrivers.length === 0 ? (
          <div className="col-span-full">
            <GlassCard className="p-8 text-center text-muted">
              Waiting for live vehicle telemetry streams...
            </GlassCard>
          </div>
        ) : (
          liveDrivers.map((d, i) => {
            const displayName = d.driverName || d.name || 'Operator'
            const vehicleInfo = `${(d.vehicleType || 'Scooter').toUpperCase()} · ${d.vehiclePlate || 'KA-19-E-2026'}`
            const locName = d.deliveryTo || (d.region ? `${d.region} Corridor` : 'Puttur Sector')
            const score = typeof d.safetyScore === 'number' ? Math.round(d.safetyScore) : 100

            return (
              <motion.div key={d.id || d.driverId || i} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
                <GlassCard onClick={() => navigate('/map')} className="cursor-pointer">
                  <div className="flex items-center gap-3">
                    <Avatar name={displayName} size={44} />
                    <div className="min-w-0 flex-1">
                      <div className="text-primary font-medium text-[14px] truncate">{displayName}</div>
                      <div className="text-[11px] text-muted truncate">{vehicleInfo}</div>
                    </div>
                    <Badge tone={d.status as any || 'safe'} dot={d.status !== 'idle'}>
                      {STATUS_LABEL[d.status || 'safe'] || 'Active'}
                    </Badge>
                  </div>

                  <div className="flex items-center gap-1.5 text-[11px] text-muted mt-3">
                    <MapPin className="h-3 w-3" />
                    {locName}
                  </div>

                  <div className="grid grid-cols-4 gap-2 mt-3">
                    <Tele icon={Gauge} value={`${Math.round(d.speed || 0)}`} sub="km/h" />
                    <Tele icon={Battery} value={`${d.isOnline ? 95 : 0}`} sub="%" warn={!d.isOnline} />
                    <Tele icon={Wifi} value={d.isDeadZone ? '0' : '99'} sub="%" warn={d.isDeadZone} />
                    <Tele icon={Satellite} value={d.latitude ? 'OK' : '—'} sub="gps" warn={!d.latitude} />
                  </div>

                  <div className="flex items-center justify-between mt-4 pt-3 border-t border-white/5">
                    <span className="text-[11px] text-muted">Safety Score</span>
                    <div className="flex items-center gap-2 flex-1 mx-3">
                      <div className="h-1.5 rounded-full bg-white/8 overflow-hidden flex-1">
                        <motion.div initial={{ width: 0 }} animate={{ width: `${score}%` }} transition={{ duration: 0.9 }}
                          className="h-full rounded-full" style={{ background: scoreColor(score) }} />
                      </div>
                    </div>
                    <span className="font-display font-bold" style={{ color: scoreColor(score) }}>{score}</span>
                  </div>
                </GlassCard>
              </motion.div>
            )
          })
        )}
      </div>
    </div>
  )
}

function Tele({ icon: Icon, value, sub, warn }: { icon: any; value: string; sub: string; warn?: boolean }) {
  return (
    <div className="glass rounded-lg p-2 text-center">
      <Icon className={cn('h-3.5 w-3.5 mx-auto mb-1', warn ? 'text-amber-400' : 'text-cyan-400')} />
      <div className={cn('font-mono font-semibold text-xs', warn && 'text-amber-400')}>{value}</div>
      <div className="text-[9px] text-muted uppercase">{sub}</div>
    </div>
  )
}
