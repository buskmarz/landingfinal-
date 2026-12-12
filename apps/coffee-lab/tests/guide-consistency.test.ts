import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync,existsSync } from 'node:fs';
import { RECIPES, EMPTY_EVAL, defaultConfig, pourPlan, type Active } from '../lib/coffee/domain.ts';
import { brewCue } from '../lib/coffee/brew-voice.ts';

function brew(method='v60',index=0):Active {
 return {id:'test',config:defaultConfig(RECIPES.find(r=>r.id===method)!),stepIndex:index,startedAt:0,stepStartedAt:0,
  finishedAt:null,physicalSeconds:null,pausedAt:null,status:'brewing',evaluation:EMPTY_EVAL};
}

test('V60, 15 g: screen and voice agree to a tenth even after a manual correction',()=>{
 const a=brew();
 a.config.dose=15;
 assert.match(brewCue(a,0)!.text,/48 gramos de agua/);
 a.stepIndex=1;
 assert.match(brewCue(a,0)!.text,/96 gramos de agua.*144 gramos/);
 a.mode='paced';
 a.events=[{stepIndex:0,startedAt:0,endedAt:1,completed:true,actualTotal:48.2}];
 a.waterChoice={stepIndex:1,strategy:'target'};
 assert.equal(pourPlan(a).difference,0.2);
 assert.match(brewCue(a,0)!.text,/95\.8 gramos de agua.*144 gramos/);
});

test('cold brew respects edited duration and custom notes',()=>{
 const a=brew('cold',1);
 a.config.recipe.steps[1].seconds=16*3600;
 assert.doesNotMatch(brewCue(a,0)!.text,/12 horas/);
 assert.match(brewCue(a,0)!.text,/16 horas/);
 a.config.recipe.steps[1].instruction='Reposo de prueba';
 assert.match(brewCue(a,0)!.text,/Reposo de prueba/);
});

test('every base step has a matching recording, including completion reminders',()=>{
 const clips=JSON.parse(readFileSync(new URL('../lib/coffee/brew-voice-clips.json',import.meta.url),'utf8'));
 const used=new Set<string>();
 for(const method of RECIPES) {
  method.steps.forEach((step,index)=>{
   const session=brew(method.id,index);
   for(const time of [0,step.seconds*1000]) {
    const prompt=brewCue(session,time);
    if(!prompt)continue;
    const clip=clips[prompt.text];
    assert.ok(clip,method.id+' step '+index);
    assert.ok(existsSync(new URL('../public/voice/'+clip,import.meta.url)));
    used.add(clip);
   }
  });
 }
 assert.equal(used.size,Object.keys(clips).length);
});
