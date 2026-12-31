import { expect, type Page } from '@playwright/test'
import { streetRows, type StreetDraft } from '../src/street-draft'
import type { RackRow } from '../src/geometry'

let seq = 0
export const id = () => String(++seq).padStart(32, '0')
export const draft: StreetDraft = { id: 's', number: '0', x: '6', y: '3', angle: '90', count: '8',
  width: '1', depth: '1', gap: '3', parity: 'left', neighbour: '', direction: 'right', reverse: false }
export const street = (patch: Partial<StreetDraft> = {}) => streetRows({...draft, ...patch}, [], id)
export function project(rows: RackRow[], version = 4, lengthM = 24, widthM = 12) {
  const floor = { id: 'fl', name: 'Этаж', lengthM, widthM, layout: { kind: 'geometry' as const, origin: { xM: 0, yM: 0 }, rows } }
  return {version, warehouse: {id:'wh', name:'QA', code:'QA', updatedAt:new Date().toISOString(),
    blocks:[{id:'bl',name:'Блок',floors:[floor]}]}}
}
export function dense(count = 200) {
  return project(Array.from({length:72}, (_, i) => street({id:id(),number:String(i), x:String(1+i*2),
    width:'1.001', depth:'0.5', gap:'1', count:String(count)})).flat(), 4, 146, Math.ceil(count/2)+4)
}
export const button = (p: Page, name: string) => p.getByRole('button',{name,exact:true})
export const click = (p: Page, name: string) => button(p,name).click()
export async function upload(p: Page, contents: string) {
  await p.goto('/#projects')
  await p.getByLabel('Файл проекта JSON').setInputFiles({name:'qa.json',mimeType:'application/json',buffer:Buffer.from(contents)})
  await expect(button(p,'Открыть этаж Этаж')).toBeVisible()
}
export async function edit(p: Page, fixture = project(street())) {
  await p.setViewportSize({width:1440,height:900})
  await upload(p, JSON.stringify(fixture))
  await click(p,'Открыть этаж Этаж')
  await click(p,'К редактированию')
}
export async function openStreet(p: Page) {
  await click(p,'Улица 0 · нижняя подпись')
  await click(p,'Изменить улицу')
}
export async function stored(p: Page) {
  return p.evaluate(() => new Promise<ReturnType<typeof project>['warehouse']>((resolve,reject) => {
    const r = indexedDB.open('mezzanine-designer')
    r.onerror = () => reject(r.error)
    r.onsuccess = () => {
      const t = r.result.transaction('workspace').objectStore('workspace').get('catalog')
      t.onsuccess = () => resolve(t.result.warehouses.find((w:{code:string}) => w.code === 'QA'))
      r.result.close()
    }
  }))
}
export const floor = async (p: Page) => (await stored(p)).blocks[0].floors[0]
export async function pixel(p: Page) {
  const b = (await p.getByLabel('Технический план мезонина').boundingBox())!
  const ppm = Math.min((b.width-190)/24,(b.height-234)/12)
  return (x:number,y:number) => [b.x+b.width/2+(x-12)*ppm,b.y+b.height/2+14+(6-y)*ppm] as const
}
