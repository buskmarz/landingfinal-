import { Capacitor, registerPlugin } from '@capacitor/core';
import { pourPlan, totalWater, type Active } from './domain';

function describeBrew(active:Active|null,barCup?:'A'|'B'){
 if(active?.status!=='brewing')return null;
 const step=active.config.recipe.steps[active.stepIndex];
 if(!step)return null;
 const nextAction=active.config.recipe.steps[active.stepIndex+1]?.title;
 const plan=pourPlan(active);
 const choice=active.waterChoice?.stepIndex===active.stepIndex?active.waterChoice.strategy:undefined;
 const add=plan.canChoose&&choice==='target'?plan.adjusted:plan.planned.add;
 const action=plan.canChoose&&!choice?'Revisa el vertido en Coffee Lab'
  :active.config.recipe.id==='espresso'?`Obtén ${totalWater(active.config)} g en taza`
  :plan.planned.add===0?step.title
  :!add?'Meta alcanzada'
  :plan.canChoose&&choice==='recipe'?`Añade ${add} g`
  :`Añade ${add} g · meta ${plan.planned.total} g`;
 return {
  id:active.id,method:active.config.recipe.id,
  startedAt:active.startedAt,step:active.stepIndex+1,total:active.config.recipe.steps.length,
  paused:active.pausedAt!==null,
  action,
  ...(barCup?{barCup}:{}),
  ...(nextAction?{nextAction}:{}),
  ...(active.mode!=='paced'&&!step.manual&&active.pausedAt===null?{staleAt:active.stepStartedAt+step.seconds*1000}:{}),
 };
}

const activity=registerPlugin<{
 update(options:{sessions:NonNullable<ReturnType<typeof describeBrew>>[]}):Promise<void>;
}>('CoffeeActivity');

export function syncNativeBrews(active:Active|null,bar?:[Active|null,Active|null]):void {
 if(Capacitor.getPlatform()!=='ios'||!Capacitor.isPluginAvailable('CoffeeActivity'))return;
 const sessions=[describeBrew(active),describeBrew(bar?.[0]??null,'A'),describeBrew(bar?.[1]??null,'B')].filter(session=>session!==null);
 void activity.update({sessions}).catch(()=>{});
}
