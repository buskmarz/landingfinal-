'use client';
import { useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Scale, Pause, Play, Volume2, List, MoreHorizontal } from 'lucide-react';
import { stepInstruction, clock, targets,totalWater,pourPlan,type Active } from '@/lib/coffee/domain';
import { BrewAudioChoice } from './brew-audio-choice';
import type { BrewAudioMode } from '@/lib/coffee/brew-voice';
export function BrewFocus({active,bagName,now,busy,audioMode,onAudioMode,onRepeatAudio,onPause,onAdvance,onFinish,onCancel,onLeave,onWaterChoice}:{active:Active;bagName?:string;now:number;busy:boolean;audioMode:BrewAudioMode;onAudioMode:(mode:BrewAudioMode)=>void;onRepeatAudio:()=>void;onPause:()=>void;onAdvance:(weight?:number)=>void;onFinish:(weight?:number)=>void;onCancel:()=>void;onLeave:()=>void;onWaterChoice:(strategy:'recipe'|'target')=>void}){
 const [weight,setWeight]=useState<{step:number;value:string}>({step:-1,value:''});const rawWeight=weight.step===active.stepIndex?weight.value:'';const actual=rawWeight===''?undefined:Number(rawWeight);const badWeight=actual!==undefined&&(!Number.isFinite(actual)||actual<0||actual>100000);
 const [showRecipe,setShowRecipe]=useState(false);const [showOptions,setShowOptions]=useState(false);const r=active.config.recipe;const step=r.steps[active.stepIndex];const plan=pourPlan(active);const target=plan.planned;const choice=active.waterChoice?.stepIndex===active.stepIndex?active.waterChoice.strategy:undefined;const add=plan.canChoose&&choice==='target'?plan.adjusted:target.add;const needsChoice=plan.canChoose&&!choice;const last=active.stepIndex===r.steps.length-1;const elapsed=Math.max(0,((active.pausedAt??now)-active.stepStartedAt)/1000);const physical=Math.max(0,(now-active.startedAt)/1000);
 const remaining=Math.max(0, Math.ceil(step.seconds-elapsed));
 const manual=active.mode==='paced'||step.manual;
 const paused=active.pausedAt!==null;
 const espresso=r.id==='espresso';
 const amount=target.add>0?(needsChoice?'Revisa el peso':add===0?'Meta alcanzada':`Añade ${add} g`):espresso?`Obtén ${totalWater(active.config)} g`:null;
 const reference=plan.canChoose&&choice==='recipe';
 const cue=paused?'Pausada · la extracción continúa':remaining===0?'Tiempo de referencia cumplido':manual?'Confirma al terminar':'Avance automático';
 return <section className="brew-focus"><div className="focus-heading"><button className="icon-button" aria-label="Volver al inicio sin detener la extracción" onClick={onLeave}><ArrowLeft size={20}/></button><span>{r.name} · Paso {active.stepIndex+1} de {r.steps.length}</span><span className="focus-mode">{active.mode==='paced'?'A mi ritmo':step.manual?'Manual':'Guía'}</span></div>
 <div className="focus-progress" role="img" aria-label={`Paso ${active.stepIndex+1} de ${r.steps.length}`}>{r.steps.map((_,i)=><span key={i} data-state={i<active.stepIndex?'done':i===active.stepIndex?'current':'pending'}/>)}</div>
 <div className="focus-action">
  <h1 tabIndex={-1} data-preparation-heading>{step.title}</h1>
  <div className="step-dial" data-paused={paused}>
   <svg viewBox="0 0 100 100" fill="none" aria-hidden="true">
    <circle cx="50" cy="50" r="47" stroke="var(--border)" strokeWidth="4"/>
    <circle cx="50" cy="50" r="47" stroke="currentColor" strokeWidth="4" pathLength="100"
     strokeDasharray="100" strokeDashoffset={100*(1-Math.min(1,remaining/Math.max(1,step.seconds)))}
     strokeLinecap="round" transform="rotate(-90 50 50)"/>
   </svg>
   <span className="dial-label">{paused?'En pausa':remaining>0?'Restante':'Tiempo del paso'}</span>
   <span role="timer" aria-label={remaining>0?'Tiempo restante del paso':'Tiempo transcurrido del paso'} data-long={Math.max(remaining,elapsed)>=3600}>{clock(remaining||elapsed)}</span>
   <div className="step-dose" aria-live="polite" aria-atomic="true">
    {amount&&<strong>{amount}</strong>}
    {target.add>0?<span><Scale size={16} aria-hidden="true"/>{reference?'Ref. original':'Báscula'} · {target.total} g</span>
     :<span>{espresso?'Bebida en taza':`Meta · ${clock(step.seconds)}`}</span>}
   </div>
  </div>
  <p className="focus-instruction" aria-live="polite">{stepInstruction(step)}</p>
  <p className="focus-status">{cue} · Total {clock(physical)}</p>
 </div>
 {plan.canChoose&&<div className="water-choice"><p>Declaraste {Math.abs(plan.difference)} g {plan.difference>0?'más':'menos'} que la referencia anterior.</p><div><button className="subtle" aria-pressed={choice==='recipe'} onClick={()=>onWaterChoice('recipe')}>Seguir cantidades</button><button className="subtle" aria-pressed={choice==='target'} onClick={()=>onWaterChoice('target')}>Mantener objetivo</button></div>{choice&&<small>{choice==='recipe'?'Conservas las cantidades. El total puede variar.':'Ajustas solo este vertido.'}</small>}</div>}<div className="focus-controls"><div className="focus-next"><ChevronRight size={18}/><span>Después · {r.steps[active.stepIndex+1]?.title||'prueba y guarda tu taza'}</span></div><button className="primary wide focus-advance" disabled={busy||active.pausedAt!==null||badWeight||needsChoice} onClick={()=>last?onFinish(actual):onAdvance(actual)}>{last?<><Check size={18}/>Mi café está listo</>:target.add>0?'Terminé el vertido':'Hecho, siguiente paso'}</button>
 <div className="focus-tools">{audioMode==='voice'&&<button className="icon-button" aria-label="Repetir indicación" disabled={active.pausedAt!==null} onClick={onRepeatAudio}><Volume2 size={18}/></button>}<button className="subtle" disabled={busy} onClick={onPause}>{active.pausedAt!==null?<Play size={17}/>:<Pause size={17}/>} {active.pausedAt!==null?'Continuar':'Pausa'}</button><button className="subtle" aria-expanded={showRecipe} onClick={()=>{setShowRecipe(!showRecipe);setShowOptions(false)}}><List size={17}/>Receta</button><button className="icon-button" aria-label="Más opciones" aria-expanded={showOptions} onClick={()=>{setShowOptions(!showOptions);setShowRecipe(false)}}><MoreHorizontal size={20}/></button></div>
 </div>

 {showRecipe&&<div className="focus-extra">{bagName&&<p>{bagName} · {active.config.dose} g</p>}<ol className="visual-steps">{r.steps.map((s,i)=><li key={i} aria-current={i===active.stepIndex?'step':undefined}><span>{i<active.stepIndex?<Check size={16}/>:i+1}</span><div><strong>{s.title}</strong><p>{clock(s.seconds)} · {stepInstruction(s)}</p>{targets(active.config)[i].add>0&&<small>{targets(active.config)[i].add} g → {targets(active.config)[i].total} g acumulados</small>}</div></li>)}</ol></div>}
 {showOptions&&<div className="focus-extra">{active.mode==='paced'&&(target.add>0||r.id==='espresso')&&<label className="field">{r.id==='espresso'?'Peso obtenido (g)':'Peso acumulado en báscula (g)'} · opcional<input type="number" inputMode="decimal" min="0" max="100000" step="0.1" value={rawWeight} onChange={e=>setWeight({step:active.stepIndex,value:e.target.value})}/><small>Se registra al confirmar el paso. {r.id!=='espresso'&&'Sin volver a tarar.'}</small>{badWeight&&<span role="alert">Usa un peso entre 0 y 100 000 g.</span>}</label>}<BrewAudioChoice value={audioMode} onChange={onAudioMode}/><p className="micro">Con la pantalla bloqueada los avisos pueden interrumpirse. Al volver se actualiza el tiempo.</p>{!last&&<button className="text-button" disabled={busy||active.pausedAt!==null||badWeight} onClick={()=>onFinish(actual)}>Finalizar antes</button>}<button className="text-button danger" onClick={onCancel}>Cancelar preparación</button></div>}
 <details className="focus-explanation"><summary>Por qué esta receta</summary><p>{r.description}</p><p>{r.note}</p></details>
 </section>
}
