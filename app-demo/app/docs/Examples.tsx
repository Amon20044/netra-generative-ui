'use client';

import {useState} from 'react';
import {z} from 'zod';
import {createOpenUICatalogue} from 'netra-engine/openui';
import {LessonView, OPENUI_CSS} from 'netra-engine/openui/react';

const meter = z.object({label:z.string().max(48),percent:z.number().min(0).max(100)});
const kit=createOpenUICatalogue({enabled:['Bars','Note','Flow','Line'],extensions:{
  Capacity:{props:meter,hint:'Show one percentage from 0 to 100.'}
}});

export function Example({mode}:{mode:string}) {
  const [value,setValue]=useState(65);
  const [color,setColor]=useState('#e49473');
  const custom=mode==='extend';
  const flow=mode==='primitives';
  const statement=custom ? 'Capacity("Storage",'+value+')' : flow ?
    'Flow("Water cycle",[["Ocean","Liquid water"],["Air","Water vapor"],["Cloud","Droplets"]],[[1,2,"Evaporation"],[2,3,"Condensation"],[3,1,"Precipitation"]],"sketch")' :
    'Bars("Weekly practice",["Read","Draw","Test"],[40,'+value+',80]," min","Move the slider to change drawing time.")';
  const source='root = Lesson("'+(custom?'Host component':flow?'Follow the water':'Study plan')+'",[a])\na = '+statement;
  const result=kit.reader().push(source,true);
  return <div className="not-prose" style={{'--nui-bar':color} as React.CSSProperties}>
    <style>{OPENUI_CSS}</style>
    {result.lesson && <LessonView lesson={result.lesson} extension={block=>{
      const {label,percent}=meter.parse(block.data);
      return <label className="demo-tools">{label} <progress value={percent} max={100}/>{percent}%</label>;
    }}/>}
    <div className="demo-tools">
      {!flow && <label>{custom?'Capacity':'Drawing time'} <input type="range" min="0" max="100" value={value} onChange={e=>setValue(e.target.valueAsNumber)}/></label>}
      {mode==='design' && <label>Bar color <input type="color" value={color} onChange={e=>setColor(e.target.value)}/></label>}
      <small>Local example · 0 model calls</small>
    </div>
    <pre>{source}</pre>
  </div>;
}

export function CopyBrief({text}:{text:string}) {
  const [label,set]=useState('Copy agent brief');
  return <div className="not-prose"><pre>{text}</pre><div className="demo-tools"><button onClick={()=>navigator.clipboard.writeText(text).then(()=>set('Copied'),()=>set('Select the text above'))}>{label}</button></div></div>;
}

const learning = `root = Lesson("When should training stop?", [a,b,c,d,e])
a = Note("The training score improves every epoch. The validation set tells a different story. Move the slider to epoch 3.")
b = Series("Loss by epoch","Epoch",[["Training",[0.9,0.6,0.4,0.3,0.2]],["Validation",[1,0.7,0.5,0.6,0.8]]],"","Illustrative values. Lower is better.")
c = Note("Validation loss is lowest at epoch 3. Keep that checkpoint. Later epochs fit the training examples more closely while doing worse on held-out data.")
d = Diagram("How to choose a checkpoint","system",[["Training",["Fit weights"]],["Checkpoint",["Save each epoch"]],["Validation",["Score held-out data"]],["Selection",["Keep the lowest loss"]]],[[1,2,"Save weights"],[2,3,"Evaluate"],[3,4,"Compare scores"]])
e = Diagram("Experiment records","er",[["Run",["id · PK","started_at"]],["Checkpoint",["id · PK","run_id · FK","epoch"]],["Metric",["checkpoint_id · FK","name","value"]]],[[1,2,"One to many"],[2,3,"One to many"]])`;

const lessonKit=createOpenUICatalogue({enabled:['Series','Diagram','Note']});
export function LearningExample() {
  const {lesson,errors}=lessonKit.reader().push(learning,true);
  if(!lesson || errors.length) return <p role="alert">Could not read example.</p>;
  return <div className="not-prose">
    <style>{OPENUI_CSS}</style>
    <LessonView lesson={lesson}/>
    <details><summary>View OpenUI source</summary><pre>{learning}</pre></details>
  </div>;
}
