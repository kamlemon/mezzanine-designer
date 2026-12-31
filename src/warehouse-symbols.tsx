import type { ReactNode, SVGProps } from 'react'

type SymbolProps = SVGProps<SVGSVGElement> & { size?: number | string }
function symbol(label: string, drawing: ReactNode) {
  function Icon({ size = 24, ...props }: SymbolProps) {
    return <svg viewBox="0 0 32 32" width={size} height={size} stroke="currentColor" fill="none"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}>{drawing}</svg>
  }
  return { label, Icon }
}
const arrows = <path fill="currentColor" stroke="none" d="M2 14l5-7 5 7zM2 18l5 7 5-7z"/>
const crate = <g><rect x="15" y="9" width="14" height="14" rx="1.5"/><path d="M20 9v5h4V9M18 20h3"/></g>
const carts = <g fill="currentColor"><circle cx="17.5" cy="24" r="1.5"/><circle cx="26" cy="24" r="1.5"/></g>
const tracks = <path d="M3 6h26M3 26h26M6 9v14m5-14v14m5-14v14m5-14v14m5-14v14"/>
const pallet = <path d="M3 24h26M4 27h4m6 0h4m6 0h4"/>
const tread = <path d="M5 6h22M5 10h22M5 14h22M5 18h22M5 22h22M5 26h22" opacity=".52"/>
const flight = <><rect x="5" y="2" width="22" height="28" rx="1"/>{tread}<path strokeWidth="2.6" d="M16 26V6l-4 5m4-5 4 5"/></>
const turn = <><path d="M3 29V3h26v26H3ZM16 10v19M3 10h26M3 15h26M3 20h26M3 25h26" opacity=".65"/><path d="M9 26V7h14v18l-3-4m3 4 3-4" strokeWidth="2.3"/></>
const bay = <path d="M3 29V4h26v25M6 8h20M6 12h20M6 16h20M6 20h20"/>
export const warehouseSymbols = {
  StairFlight: symbol('Лестница прямая', flight),
  StairReturn: symbol('Лестница двухмаршевая', turn),
  StairCorner: symbol('Лестница с поворотом', <><path d="M3 29V3h26v12H15v14zM3 18h12M3 22h12M3 26h12M18 3v12M22 3v12M26 3v12" opacity=".6"/><path d="M9 26V9h16l-4-3m4 3-4 3"/></>),
  StairExit: symbol('Лестница эвакуационная', <path d="M2 28h7v-6h7v-6h7v-6h7M3 17 16 4H9m7 0v7"/>),
  CartLift: symbol('Грузовой подъёмник для тележек', <>{arrows}<path fill="currentColor" d="M14 9h3l2 3h7l1-3h2l-1 11H16z"/>{carts}</>),
  CargoLift: symbol('Грузовой лифт для коробов', <>{arrows}{crate}<path d="M14 26h16"/></>),
  PalletLift: symbol('Паллетный подъёмник', <>{arrows}<path d="M15 10h14v10H15zM22 10v10M14 23h16m-14 3h2m8 0h2"/></>),
  ScissorLift: symbol('Ножничный подъёмник', <path d="M3 11h26M6 11l20 15M26 11 6 26M3 27h26M9 11V3h14v8"/>),
  DockRamp: symbol('Погрузочная рампа', <path d="M2 26h28V5H19L2 26Zm17-21v21M7 26v-5m6 5V13M3 12l7-9H4m6 0v6"/>),
  DockGate: symbol('Ворота дока', <>{bay}<path d="M9 28h14M16 27v-5"/></>),
  DockLeveler: symbol('Уравнительная платформа', <><rect x="4" y="3" width="24" height="26" rx="1"/><path d="M4 10h24M4 23h24M8 6h16M16 13v7m-4-4 4 4 4-4"/></>),
  RollerLine: symbol('Рольганг', tracks),
  BeltLine: symbol('Ленточный конвейер', <><rect x="2" y="13" width="28" height="10" rx="5"/><path d="M7 18h.1m6 0h.1m6 0h.1m6 0h.1M7 23v5m18-5v5M7 7h18l-4-3m4 3-4 3"/></>),
  Sorter: symbol('Конвейерный сортировщик', <path d="M12 29V18L2 8l6-6 8 8 8-8 6 6-10 10v11zM16 26V15M6 7l10 10L26 7"/>),
  EmptyPallet: symbol('Порожние паллеты', <>{pallet}<path d="M4 4h24v17H4zM10 4v17m6-17v17m6-17v17"/></>),
  LoadedPallet: symbol('Паллеты с грузом', <>{pallet}<path d="M4 21V11h24v10H4Zm12-10v10M10 11V3h12v8M16 3v3m-6 5v3m12-3v3"/></>),
  PalletJack: symbol('Гидравлическая тележка', <><path d="M3 4h5l5 17h16M10 11l-5 9h8"/><circle cx="7" cy="24" r="3"/><circle cx="26" cy="24" r="2"/></>),
  RollCage: symbol('Ролл-контейнер', <><path d="M5 3h22v21H5zM12 3v21M20 3v21M5 10h22M5 17h22"/><circle cx="9" cy="28" r="1.5"/><circle cx="23" cy="28" r="1.5"/></>),
  WrapStation: symbol('Паллетообмотчик', <><path d="M3 28V4h4v24M11 23V9h16v14zM11 13l16 5m-16-1 16 5"/><ellipse cx="19" cy="26" rx="11" ry="3"/></>),
  PackTable: symbol('Упаковочный стол', <path d="M2 17h28M5 17v12m22-12v12M5 23h22M9 17V6h14v11M16 6v5M2 13h4m20 0h4"/>),
  PickWall: symbol('Стена комплектации', <path d="M2 4h28v24H2zM2 12h28M2 20h28M11 4v24M21 4v24M14 16h4m6 8h3M5 8h3"/>),
  ScaleFloor: symbol('Напольные весы', <><path d="M3 20h26v8H3zM16 20V9M9 3h14v6H9zM8 24h16"/><path d="M12 6h4"/></>),
  MezzColumn: symbol('Несущая колонна', <><rect x="3" y="3" width="26" height="26" rx="2"/><path strokeWidth="3" d="M10 9h12m-6 0v14m-6 0h12"/><path d="M6 6h.1M26 6h.1M6 26h.1M26 26h.1"/></>),
  FireCabinet: symbol('Пожарный шкаф', <><rect x="3" y="3" width="26" height="26"/><circle cx="15" cy="15" r="8"/><circle cx="15" cy="15" r="4"/><path d="M15 23h9l-2-2m2 2-2 2"/></>),
}
