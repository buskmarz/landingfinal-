import type { BrewAudioMode } from '@/lib/coffee/brew-voice';
import { useEffect, useRef } from 'react';
import { Volume2 } from 'lucide-react';
import { BrewAudioPlayer, hasRecordedVoice } from '@/lib/coffee/brew-audio-player';

export function BrewAudioChoice({value,onChange,preview=false}:{preview?:boolean;value:BrewAudioMode;onChange:(value:BrewAudioMode)=>void}) {
  const player=useRef<BrewAudioPlayer|null>(null);
  useEffect(()=>()=>{player.current?.close();player.current=null},[value]);
  function listen(){
    player.current ??= new BrewAudioPlayer();
    player.current.unlock();
    void player.current.play(value,'La guía está lista. Escucharás cada paso de la receta.');
  }
  return <div className="guide-sound"><label className="field lab-select-field">Avisos de la guía
    <select aria-label="Avisos de la guía" value={value} onChange={event => onChange(event.target.value as BrewAudioMode)}>
      <option value="voice">Voz en español</option>
      <option value="tone">Solo tono</option>
      <option value="off">Silencio</option>
    </select></label>
    {preview&&value!=='off'&&<button type="button" className="subtle" onClick={listen}><Volume2 size={16}/>Probar</button>}
    {value === 'voice' && hasRecordedVoice && <small>Voz de IA para recetas base. Tu dispositivo lee los ajustes.</small>}
  </div>;
}
