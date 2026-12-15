import { useEffect, useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import {
    usePacks, fetchRidesByIds, fetchPack, type RideSummary,
} from '../../api/hooks'
import { samplePoints, minDistanceKm } from './packDistance'

interface Row { id: string; name: string; rideCount: number; km: number | null }

/** Picker for "Save to pack": a "New pack" row, then every existing pack
 *  ordered by distance from the basket's tracks (closest first). */
export function SaveToPackDialog({ basketRides, onNew, onPick, onClose }: {
    basketRides: RideSummary[]
    onNew: () => void
    onPick: (packId: string, packName: string) => void
    onClose: () => void
}) {
    const { data: packList, isLoading } = usePacks(true)
    const [km, setKm] = useState<Record<string, number>>({})
    const [done, setDone] = useState(false)

    const basketPts = useMemo(() => samplePoints(basketRides.map(r => r.geometry)), [basketRides])

    useEffect(() => {
        if (!packList) return
        let cancelled = false
        ;(async () => {
            try {
                const details = await Promise.all(packList.packs.map(async p => {
                    try { return await fetchPack(p.id) } catch { return null }
                }))
                const ids = [...new Set(details.flatMap(d => d?.rides.map(r => r.id) ?? []))]
                const rides = await fetchRidesByIds(ids)
                const byId = new Map(rides.map(r => [r.id, r]))
                const out: Record<string, number> = {}
                for (const d of details) {
                    if (!d) continue
                    const pts = samplePoints(d.rides.map(r => byId.get(r.id)?.geometry ?? null))
                    out[d.id] = minDistanceKm(basketPts, pts)
                }
                if (!cancelled) setKm(out)
            } catch { /* distances are a nicety — the list still works unsorted */ }
            if (!cancelled) setDone(true)
        })()
        return () => { cancelled = true }
    }, [packList, basketPts])

    const rows: Row[] = useMemo(() => {
        const list = (packList?.packs ?? []).map(p => ({
            id: p.id, name: p.name, rideCount: p.ride_count,
            km: km[p.id] !== undefined && isFinite(km[p.id]) ? km[p.id] : null,
        }))
        return list.sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity) || a.name.localeCompare(b.name))
    }, [packList, km])

    return (
        <div className="export-overlay" onClick={onClose}>
            <div className="export-dialog" onClick={e => e.stopPropagation()}>
                <div className="export-header">
                    <span>Save {basketRides.length} track{basketRides.length === 1 ? '' : 's'} to a pack</span>
                    <button className="export-close" onClick={onClose} aria-label="Close"><X size={16} /></button>
                </div>
                <div className="export-body">
                    <button className="list-toggle" onClick={onNew}>
                        <Plus size={12} style={{ verticalAlign: -2, marginRight: 3 }} />
                        New pack…
                    </button>
                    {isLoading && <p style={{ fontSize: 12 }}>Loading packs…</p>}
                    {packList && packList.packs.length === 0 && <p style={{ fontSize: 12 }}>No packs yet.</p>}
                    {packList && packList.packs.length > 0 && (
                        <p style={{ fontSize: 11, opacity: 0.7 }}>
                            {done ? 'Closest to the basket first.' : 'Measuring distance to the basket…'}
                        </p>
                    )}
                    {rows.map(r => (
                        <button key={r.id} className="list-toggle" style={{ textAlign: 'left' }}
                            onClick={() => onPick(r.id, r.name)}>
                            {r.name}
                            <em style={{ marginLeft: 6, opacity: 0.7 }}>
                                {r.rideCount} track{r.rideCount === 1 ? '' : 's'}
                                {r.km !== null ? ` · ${r.km < 1 ? '<1' : Math.round(r.km)} km away` : ''}
                            </em>
                        </button>
                    ))}
                </div>
            </div>
        </div>
    )
}
