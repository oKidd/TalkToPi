export default function WindowBar() {
  const control = (action: 'minimize' | 'maximize' | 'close') => {
    void window.talk.invoke(`window:${action}`).catch(console.error);
  };

  return <div className="window-bar" onDoubleClick={event => { if (!(event.target as HTMLElement).closest('button')) control('maximize'); }}>
    <div className="traffic-lights">
      <button className="traffic close" type="button" aria-label="Cerrar ventana" title="Cerrar" onClick={() => control('close')} />
      <button className="traffic minimize" type="button" aria-label="Minimizar ventana" title="Minimizar" onClick={() => control('minimize')} />
      <button className="traffic maximize" type="button" aria-label="Maximizar o restaurar ventana" title="Maximizar / restaurar" onClick={() => control('maximize')} />
    </div>
    <span className="window-title">TalkToPi</span>
  </div>;
}
