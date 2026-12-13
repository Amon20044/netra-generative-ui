import { build3dHead, normalizeScene3D } from "netra-engine/three";

// A fixed example, independent of any conversation or provider. Keep the heavy
// renderer out of the parent React tree, including when the dialog is closed.
export function GET() {
  const scene = normalizeScene3D({ asset: "heart" });
  if (!scene) return new Response("Heart example unavailable", { status: 503 });
  const spec = JSON.stringify({ ...scene, labels: "none", autoRotate: false })
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;");
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Beating heart</title>${build3dHead({ tsl: true })}
    <style>
      html,body{margin:0;overflow:hidden;background:transparent;color:#eaeaf2;font:14px system-ui;--nx-muted:#eaeaf2;--nx-primary:#fb9283}
      .nx3d .nx3d-stage{height:100vh}
      .nx3d-bar,.nx3d-label,.nx3d-info,.nx3d-callouts,.nx3d-leaders{display:none!important}
      canvas{cursor:grab}canvas:active{cursor:grabbing}
    </style></head><body>
    <div class="nx3d" data-nx3d="1" data-spec="${spec}"></div>
    <script>
    const host=document.querySelector(".nx3d");
    const paths=[["svc","ivc","ra","rv","blood-blue"],["rv","pulmonary-trunk","lpa","rpa","blood-blue"],
      ["lspv","lipv","rspv","ripv","la","lv","blood-red"],["lv","aorta","carotid","subclavian","brachiocephalic","blood-red"]];
    let previous;
    addEventListener("message",event=>{
      if(event.source!==parent)return;
      if(event.data==="heart-status"&&host.hasAttribute("data-nx3d-ready"))parent.postMessage("heart-ready","*");
      if(event.data?.type!=="heart-controls")return;
      const sc=window.NX3D?.scenes[0];
      if(!sc?.ready)return;
      const {paused,stage,reset,exploded}=event.data;
      document.documentElement.classList.toggle("nx-reduce",!!paused);
      if(stage!==previous?.stage)sc.highlight(paths[stage]||[]);
      if(reset && reset!==previous?.reset)sc.home();
      if(!!exploded!==!!previous?.exploded)sc.setExplode(exploded?1:0);
      previous=event.data;
    });
    host.addEventListener("nx3d-ready",e=>e.detail?.ready&&parent.postMessage("heart-ready","*"));
    </script></body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=3600" } },
  );
}
