type Props = { cancel: () => void; refresh: () => void; replay: () => void; reason?: string; busy: boolean }

export function Conflict({ cancel, refresh, replay, reason, busy }: Props) {
  return <dialog className="modal project-modal" aria-label="Конфликт изменений"
    ref={node => { if (node && !node.open) node.showModal() }}
    onCancel={event => { event.preventDefault(); if (!busy) cancel() }}>
    <h2>Данные изменились в другой вкладке</h2>
    <p>{reason || 'Сохранение остановлено. Загрузка сбросит местные правки. Повтор применит только ваши изменения к актуальной версии.'}</p>
    <div className="project-form">
      <button type="button" className="primary" disabled={busy || !!reason} onClick={replay}>Повторить мои изменения</button>
      <button type="button" className="outline" disabled={busy} onClick={refresh}>Загрузить актуальную версию</button>
      <button type="button" className="outline" autoFocus disabled={busy} onClick={cancel}>Отменить сохранение</button>
    </div>
  </dialog>
}
