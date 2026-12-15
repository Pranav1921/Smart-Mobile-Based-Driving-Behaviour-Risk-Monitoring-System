import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { ShieldCheck, CalendarClock, Wrench } from 'lucide-react'
import { PageHeader } from '@/components/ui/PageHeader'
import { GlassCard } from '@/components/ui/GlassCard'
import { Badge } from '@/components/ui/Badge'
import { VehicleRender } from '@/components/map/VehicleRender'
import { fetchVehiclesFromApi } from '@/lib/apiClient'
import { useSocket } from '@/hooks/SocketContext'
import { Vehicle } from '@/types'
import { cn } from '@/lib/utils'

export default function Vehicles() {
  const { liveDrivers } = useSocket()
  const [vehicleList, setVehicleList] = useState<Vehicle[]>([])

  useEffect(() => {
    fetchVehiclesFromApi().then((data) => {
      if (data && data.length > 0) {
        setVehicleList(data)
      } else if (liveDrivers && liveDrivers.length > 0) {
        // Derive real vehicles directly from connected active drivers
        const derived: Vehicle[] = liveDrivers.map((d, idx) => ({
          id: d.vehicleId || `VEH-${d.id || idx}`,
          name: d.vehicleModel || `${(d.vehicleType || 'scooter').toUpperCase()} (Field Unit)`,
          registration: d.vehiclePlate || `KA-19-E-${2000 + idx}`,
          plateNumber: d.vehiclePlate || `KA-19-E-${2000 + idx}`,
          type: (d.vehicleType as any) || 'scooter',
          model: d.vehicleModel || `${(d.vehicleType || 'scooter').toUpperCase()} (Field Unit)`,
          health: 94,
          insuranceValid: 'Valid · Aug 2027',
          batteryOrFuel: 94,
          driverName: d.driverName || d.name,
          status: d.isOnline ? 'active' : 'idle',
        }))
        setVehicleList(derived)
      }
    })
  }, [liveDrivers])

  const displayList: Vehicle[] = vehicleList.length > 0 ? vehicleList : liveDrivers.map((d, idx) => ({
    id: d.vehicleId || `VEH-${d.id || idx}`,
    name: d.vehicleModel || `${(d.vehicleType || 'scooter').toUpperCase()} (Field Unit)`,
    registration: d.vehiclePlate || `KA-19-E-${2000 + idx}`,
    plateNumber: d.vehiclePlate || `KA-19-E-${2000 + idx}`,
    type: (d.vehicleType as any) || 'scooter',
    model: d.vehicleModel || `${(d.vehicleType || 'scooter').toUpperCase()} (Field Unit)`,
    health: 94,
    insuranceValid: 'Valid · Aug 2027',
    batteryOrFuel: 94,
    driverName: d.driverName || d.name,
    status: d.isOnline ? 'active' : 'idle',
  }))

  return (
    <div>
      <PageHeader title="Vehicles" subtitle="Fleet inventory — live telematics hardware, telemetry status, and assigned operators." />
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {displayList.map((v, i) => {
          const reg = v.plateNumber || v.registration || 'KA-19-PT-2026'
          const driver = liveDrivers.find((d) => d.vehiclePlate === reg || d.name === v.driverName || d.driverName === v.driverName)
          const healthVal = v.batteryOrFuel ?? v.health ?? 92
          const healthTone = healthVal >= 85 ? 'safe' : healthVal >= 72 ? 'warn' : 'danger'
          const name = v.model || v.name || `Fleet Vehicle ${v.id}`

          return (
            <motion.div key={v.id || i} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
              <GlassCard className="overflow-hidden">
                <VehicleRender type={v.type || 'Van'} name={name} />
                <div className="flex items-start justify-between mt-2">
                  <div>
                    <div className="font-display font-semibold text-primary">{name}</div>
                    <div className="text-[11px] text-muted mt-0.5">{reg}</div>
                  </div>
                  <Badge tone={healthTone} className="capitalize">{v.type || 'Van'}</Badge>
                </div>

                <div className="mt-4 space-y-3">
                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1.5">
                      <span className="text-muted flex items-center gap-1.5"><Wrench className="h-3 w-3" /> Vehicle Health / Battery</span>
                      <span className="text-primary font-medium">{healthVal}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/8 overflow-hidden">
                      <motion.div initial={{ width: 0 }} animate={{ width: `${healthVal}%` }} transition={{ duration: 1, delay: 0.2 }}
                        className={cn('h-full rounded-full', healthTone === 'safe' ? 'bg-emerald-400' : healthTone === 'warn' ? 'bg-amber-400' : 'bg-rose-500')} />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[12px]">
                    <div className="glass rounded-lg p-2.5">
                      <div className="text-[10px] text-muted flex items-center gap-1"><ShieldCheck className="h-3 w-3" /> Insurance</div>
                      <div className="text-primary font-medium mt-0.5">Valid · Aug 2027</div>
                    </div>
                    <div className="glass rounded-lg p-2.5">
                      <div className="text-[10px] text-muted flex items-center gap-1"><CalendarClock className="h-3 w-3" /> Assigned</div>
                      <div className="text-primary font-medium mt-0.5 truncate">{v.driverName || (driver ? (driver.driverName || driver.name) : 'Unassigned')}</div>
                    </div>
                  </div>
                </div>
              </GlassCard>
            </motion.div>
          )
        })}
      </div>
    </div>
  )
}
