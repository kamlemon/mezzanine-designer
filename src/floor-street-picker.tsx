import { useMemo, useState } from 'react'
import { asStreets, groupStreets, streetNumber, type RackRow } from './geometry'
import type { Warehouse } from './projects'

export function FloorStreetPicker({ warehouse, current, choose }: {warehouse: Warehouse;current:string;choose:(rows:RackRow[])=>void}) {
  const sources = useMemo(() => warehouse.blocks.flatMap(block=>block.floors.flatMap(f=>{
    if (f.id===current || f.layout.kind!=='geometry') return []
    const streets=[...groupStreets(asStreets(f.layout.rows))].sort((a,b)=>(streetNumber(a[1][0].street!.name)??0)-(streetNumber(b[1][0].street!.name)??0))
    return streets.length ? [{id:f.id,name:block.name+' / '+f.name,streets}] : []
  })), [warehouse,current])
  const [floorId,setFloor] = useState(''), [streetId,setStreet] = useState('')
  const floor=sources.find(f=>f.id===floorId) ?? sources[0]
  const street=floor?.streets.find(([id])=>id===streetId) ?? floor?.streets[0]
  if (!floor || !street) return null
  return <details className="street-card source-picker"><summary>Взять улицу с другого этажа</summary>
    <label className="street-field">Этаж-источник<select value={floor.id} onChange={e=>{setFloor(e.target.value); setStreet('')}}>
      {sources.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
    <label className="street-field">Улица-образец<select value={street[0]} onChange={e=>setStreet(e.target.value)}>
      {floor.streets.map(([id,pair])=><option key={id} value={id}>{pair[0].street!.name}</option>)}</select></label>
    <button className="outline" type="button" onClick={()=>choose(street[1])}>Взять за образец</button>
    <small>Исходный этаж не изменится.</small>
  </details>
}
