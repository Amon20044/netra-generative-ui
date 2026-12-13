import test from "node:test";
import assert from "node:assert/strict";
import { renderUi } from "netra-engine/ui";
import { fadeIllustration, EDGE_FADE_CSS } from "netra-engine/styles";
import { buildSrcDoc } from "netra-engine/iframe";

test("cropped artwork opts in per edge, never labels or finished shapes",() => {
  const stat={type:"Stat",label:"Pulse",value:"69 bpm",trend:[1,4,2,6,2]};
  assert.doesNotMatch(renderUi(stat),/class="nx-edge"/);
  for(const direction of ["x","y","top","right","bottom","left"]) {
    const html=renderUi({...stat,edgeFade:{direction,blur:100,opacity:.75}});
    assert.ok(html.includes('data-edge="'+direction+'"'));
    assert.ok(html.includes('--nx-fade-blur:6px;--nx-fade-opacity:0.75'));
    assert.ok(html.indexOf("69 bpm")<html.indexOf("nx-edge"));
  }
  assert.equal(fadeIllustration("art",{direction:'left" onclick="bad'}),"art");
  assert.equal(fadeIllustration("art","none"),"art");
  const html=renderUi({type:"Image",src:"https://example.org/a",caption:"Full caption",edgeFade:"right"});
  assert.match(html, /<\/span><figcaption>Full caption/);
});

test("custom markup can use directional masks without a script or UI bundle",()=>{
  const html='<div class="nx-edge" data-edge="y">sample</div>';
  assert.ok(buildSrcDoc(html).includes(EDGE_FADE_CSS.trim()));
  assert.ok(!buildSrcDoc("<p>Finished</p>").includes(EDGE_FADE_CSS.trim()));
});
