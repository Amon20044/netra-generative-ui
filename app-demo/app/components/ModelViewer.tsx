"use client";

import { useEffect, useRef, useState } from "react";
import { importedModel } from "../lib/model-import";

/**
 * A model the user opened from their device, shown where they attached it: physically based lighting from a soft studio environment,
 * textures as authored, the model's own animation playing, and the camera framed on it (grounded, centred). Drag to turn, scroll or
 * pinch to zoom. It lives in this tab only and is never uploaded.
 */
export function ModelViewer({ name }: { name: string }) {
  const host = useRef<HTMLDivElement | null>(null);
  const resetRef = useRef<() => void>(() => undefined);
  const [failed, setFailed] = useState(false);
  const model = importedModel(name);

  useEffect(() => {
    const el = host.current;
    if (!el || !model) return;
    let disposed = false;
    let cleanup = () => undefined as void;
    void (async () => {
      try {
        const THREE = await import("three");
        const [{ OrbitControls }, { RoomEnvironment }, SkeletonUtils] = await Promise.all([
          import("three/addons/controls/OrbitControls.js"),
          import("three/addons/environments/RoomEnvironment.js"),
          import("three/addons/utils/SkeletonUtils.js"),
        ]);
        if (disposed) return;
        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        el.appendChild(renderer.domElement);
        renderer.domElement.style.display = "block";
        renderer.domElement.style.width = "100%";
        renderer.domElement.style.height = "100%";

        const scene = new THREE.Scene();
        const pmrem = new THREE.PMREMGenerator(renderer);
        const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        scene.environment = envTex;

        // A copy, so the same model can show in more than one place (skinned meshes keep their bones).
        const object = SkeletonUtils.clone(model.object);
        const box = new THREE.Box3().setFromObject(object);
        const size = box.getSize(new THREE.Vector3());
        const centre = box.getCenter(new THREE.Vector3());
        // Centre it and stand it on the ground (y = 0).
        object.position.sub(new THREE.Vector3(centre.x, box.min.y, centre.z));
        object.traverse((n) => { const m = n as import("three").Mesh; if ((m as { isMesh?: boolean }).isMesh) { m.castShadow = true; m.receiveShadow = true; } });
        scene.add(object);

        const span = Math.max(size.x, size.y, size.z) || 1;
        const sun = new THREE.DirectionalLight(0xffffff, 1.6);
        sun.position.set(span * 1.2, span * 2, span * 1.4);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        const sc = sun.shadow.camera;
        sc.left = sc.bottom = -span * 1.5; sc.right = sc.top = span * 1.5; sc.near = span * 0.05; sc.far = span * 6;
        sun.shadow.bias = -0.0004;
        scene.add(sun, new THREE.HemisphereLight(0xffffff, 0x8a8f98, 0.35));
        const ground = new THREE.Mesh(new THREE.CircleGeometry(span * 2.2, 64), new THREE.ShadowMaterial({ opacity: 0.16 }));
        ground.rotation.x = -Math.PI / 2;
        ground.receiveShadow = true;
        scene.add(ground);

        const camera = new THREE.PerspectiveCamera(35, 1, span / 500, span * 60);
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.autoRotate = true;
        controls.autoRotateSpeed = 0.9;
        controls.addEventListener("start", () => { controls.autoRotate = false; });
        const frame = () => {
          const fit = (span / 2) / Math.tan((camera.fov * Math.PI) / 360) * 1.55;
          controls.target.set(0, size.y / 2, 0);
          camera.position.set(fit * 0.72, size.y / 2 + fit * 0.42, fit * 0.86);
          controls.update();
        };
        frame();
        resetRef.current = () => { controls.autoRotate = true; frame(); };

        const mixer = model.animations.length ? new THREE.AnimationMixer(object) : null;
        if (mixer && model.animations[0]) mixer.clipAction(model.animations[0]).play();

        const resize = () => {
          const w = el.clientWidth || 1, h = el.clientHeight || 1;
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        };
        resize();
        const ro = new ResizeObserver(resize);
        ro.observe(el);
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (reduced) controls.autoRotate = false;
        const clock = new THREE.Clock();
        let raf = 0;
        const tick = () => {
          raf = requestAnimationFrame(tick);
          const dt = clock.getDelta();
          mixer?.update(reduced ? 0 : dt);
          controls.update();
          renderer.render(scene, camera);
        };
        tick();
        cleanup = () => {
          cancelAnimationFrame(raf);
          ro.disconnect();
          controls.dispose();
          mixer?.stopAllAction();
          envTex.dispose();
          pmrem.dispose();
          ground.geometry.dispose();
          renderer.dispose();
          renderer.domElement.remove();
        };
      } catch {
        if (!disposed) setFailed(true);
      }
    })();
    return () => { disposed = true; cleanup(); };
  }, [model]);

  if (!model) return null;
  const s = model.stats;
  return (
    <figure className="m-0 w-full overflow-hidden rounded-[16px] border border-[var(--bui-line)] bg-[var(--bui-surface)]" style={{ boxShadow: "var(--bui-shadow-card)" }}>
      <div ref={host} className="relative aspect-[16/10] w-full touch-none select-none sm:aspect-[16/9]" aria-label={`3D model ${model.name}. Drag to turn it.`} role="img">
        {failed ? <p className="absolute inset-0 grid place-items-center text-[13px] text-[var(--bui-ink-3)]">This browser could not show the model.</p> : null}
      </div>
      <figcaption className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--bui-line-soft)] px-3.5 py-2 text-[12.5px] text-[var(--bui-ink-2)]">
        <span className="max-w-[14rem] truncate font-medium text-[var(--bui-ink)]">{model.name}</span>
        <span className="tabular-nums text-[var(--bui-ink-3)]">{s.triangles.toLocaleString()} triangles · {s.materials} material{s.materials === 1 ? "" : "s"}{s.textures ? ` · ${s.textures} texture${s.textures === 1 ? "" : "s"}` : ""}</span>
        <span className="text-[var(--bui-ink-3)]">Only on this device</span>
        <button type="button" onClick={() => resetRef.current()} className="ml-auto h-7 rounded-[8px] px-2.5 text-[12px] font-medium text-[var(--bui-ink-2)] hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]">
          Reset view
        </button>
      </figcaption>
    </figure>
  );
}
