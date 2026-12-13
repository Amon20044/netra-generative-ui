'use client';

import { useState } from 'react';
import {createNetraOpenUI,sceneForBlock} from 'netra-engine/openui';
import {HtmlArtifactPreview} from 'netra-engine/client';
import {SITE_THEME} from '../lib/theme';

const options={allowScripts:true,allowInlineStyles:true,allowStyleTags:true,autoResize:true,minHeight:380};

export function Rotor({source}:{source:string}) {
  const [direction,reverse]=useState(false);
  const text=direction ? source.replace('axis:"-z"','axis:"z"') : source;
  const block=createNetraOpenUI().push(text,true).lesson?.blocks[0];
  const scene=block && sceneForBlock(block);
  if(!scene) return <p>Could not load the example.</p>;
  const attr=JSON.stringify({...scene,graph:undefined,always:true}).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
  return <div className="not-prose">
    <HtmlArtifactPreview key={String(direction)} bare title="OpenUI rotor" theme={SITE_THEME} options={options}
      html={`<div class="nx3d" data-nx3d="1" data-spec="${attr}"></div>`}/>
    <div className="demo-tools"><button onClick={()=>reverse(!direction)}>Reverse rotation</button>
      <small>World axis {direction?'+Z':'−Z'} · 2 rad/s · 0 model calls</small></div>
    <pre>{text}</pre>
  </div>;
}
