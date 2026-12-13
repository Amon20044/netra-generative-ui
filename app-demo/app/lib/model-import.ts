/**
 * 3D models a user attaches, opened in the browser only (nothing is uploaded or published).
 *
 * glTF/GLB (with Draco or Meshopt compression), OBJ (+ MTL), STL, PLY, FBX, Collada, 3MF and USDZ. Files picked together are one model:
 * a .gltf with its .bin and textures, an .obj with its .mtl and images. The model is measured once (parts, triangles, materials,
 * textures, size, animations) and that summary is what the AI reads; the model itself stays in this tab and is shown in a viewer.
 */
import type { Object3D, AnimationClip, Material, Texture, LoadingManager } from 'three';

export const MODEL_EXTS = ['glb', 'gltf', 'obj', 'stl', 'ply', 'fbx', 'dae', '3mf', 'usdz'] as const;
/** Files that belong to a model picked with it: buffers, material libraries and textures. */
const COMPANION_EXTS = ['bin', 'mtl', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tga', 'ktx2', 'hdr'];
export const MODEL_ACCEPT = '.glb,.gltf,.obj,.stl,.ply,.fbx,.dae,.3mf,.usdz,.bin,.mtl,.tga,.ktx2';
/** Models are opened locally, so they may be large. */
export const MODEL_MAX_BYTES = 300 * 1024 * 1024;

const extOf = (name: string) => (name.split('.').pop() ?? '').toLowerCase();
export const isModelFile = (f: File) => (MODEL_EXTS as readonly string[]).includes(extOf(f.name));
export const isCompanionFile = (f: File) => COMPANION_EXTS.includes(extOf(f.name));

const FORMAT: Record<string, string> = { glb: 'glTF binary', gltf: 'glTF', obj: 'OBJ', stl: 'STL', ply: 'PLY', fbx: 'FBX', dae: 'Collada', '3mf': '3MF', usdz: 'USDZ' };

export interface ModelStats {
  format: string;
  meshes: number;
  triangles: number;
  materials: number;
  textures: number;
  textureKinds: string[];
  size: [number, number, number];
  animations: string[];
  parts: string[];
}

export interface ImportedModel {
  name: string;
  object: Object3D;
  animations: AnimationClip[];
  stats: ModelStats;
  /** What the AI reads about this model. */
  summary: string;
  /** Short line for the attachment chip. */
  note: string;
}

/** Models opened in this tab, by file name. Lost on reload by design: imported models are not saved or published. */
const registry = new Map<string, ImportedModel>();
export const importedModel = (name: string): ImportedModel | undefined => registry.get(name);

const TEXTURE_SLOTS: Array<[string, string]> = [
  ['map', 'base colour'], ['normalMap', 'normal'], ['roughnessMap', 'roughness'], ['metalnessMap', 'metalness'], ['aoMap', 'ambient occlusion'],
  ['emissiveMap', 'emissive'], ['alphaMap', 'opacity'], ['bumpMap', 'bump'], ['displacementMap', 'displacement'], ['specularMap', 'specular'],
  ['clearcoatMap', 'clearcoat'], ['transmissionMap', 'transmission'], ['sheenColorMap', 'sheen'],
];

function measure(THREE: typeof import('three'), object: Object3D, animations: AnimationClip[], format: string): ModelStats {
  let meshes = 0, triangles = 0;
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  const kinds = new Set<string>();
  const parts: string[] = [];
  object.updateMatrixWorld(true);
  object.traverse((node) => {
    if (node.name && parts.length < 80 && !parts.includes(node.name)) parts.push(node.name);
    const mesh = node as import('three').Mesh;
    if (!(mesh as { isMesh?: boolean }).isMesh && !(node as { isPoints?: boolean }).isPoints) return;
    meshes++;
    const g = mesh.geometry;
    if (g) triangles += g.index ? g.index.count / 3 : (g.attributes.position?.count ?? 0) / 3;
    for (const m of [mesh.material].flat()) {
      if (!m) continue;
      materials.add(m);
      for (const [slot, label] of TEXTURE_SLOTS) {
        const t = (m as unknown as Record<string, unknown>)[slot] as Texture | null | undefined;
        if (t && (t as { isTexture?: boolean }).isTexture) { textures.add(t); kinds.add(label); }
      }
    }
  });
  const box = new THREE.Box3().setFromObject(object);
  const v = box.isEmpty() ? new THREE.Vector3() : box.getSize(new THREE.Vector3());
  const r = (n: number) => Math.round(n * 1000) / 1000;
  return {
    format, meshes, triangles: Math.round(triangles), materials: materials.size, textures: textures.size, textureKinds: [...kinds],
    size: [r(v.x), r(v.y), r(v.z)], animations: animations.map((a, i) => a.name || `Animation ${i + 1}`).slice(0, 20), parts,
  };
}

const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : n.toLocaleString());

function describe(name: string, s: ModelStats): { summary: string; note: string } {
  const lines = [
    `3D model "${name}" (${s.format}), opened by the user and shown in the chat as an interactive model they can turn around.`,
    `${s.meshes} mesh${s.meshes === 1 ? '' : 'es'}, ${s.triangles.toLocaleString()} triangles, ${s.materials} material${s.materials === 1 ? '' : 's'}, ${s.textures} texture${s.textures === 1 ? '' : 's'}${s.textureKinds.length ? ` (${s.textureKinds.join(', ')})` : ''}.`,
    `Size about ${s.size.join(' × ')} units (width × height × depth).`,
    s.animations.length ? `Animations: ${s.animations.join(', ')}.` : '',
    s.parts.length ? `Named parts: ${s.parts.join(', ')}.` : 'No named parts.',
    'The user can already see and turn this model in the chat, so answer about it in words from this summary. Build a 3D scene only when they ask for one (for example a new version, a cutaway or a comparison), and then from these proportions and parts, never from a different object.',
  ];
  const note = `3D model · ${compact(s.triangles)} triangles${s.textures ? ` · ${s.textures} texture${s.textures === 1 ? '' : 's'}` : ''}`;
  return { summary: lines.filter(Boolean).join('\n'), note };
}

/** Open a model (and the files picked with it) in the browser, measure it and keep it for the viewer. */
export async function importModel(main: File, companions: File[] = []): Promise<ImportedModel> {
  if (main.size > MODEL_MAX_BYTES) throw new Error(`${main.name} is larger than 300 MB.`);
  const THREE = await import('three');
  const ext = extOf(main.name);
  const urls = new Map<string, string>();
  for (const f of [main, ...companions]) urls.set(f.name.toLowerCase(), URL.createObjectURL(f));
  const manager: LoadingManager = new THREE.LoadingManager();
  // Relative paths inside the model (buffers, textures) resolve to the files picked with it.
  manager.setURLModifier((url) => {
    if (url.startsWith('data:')) return url;
    const base = decodeURIComponent(url.split(/[\\/]/).pop()?.split(/[?#]/)[0] ?? '').toLowerCase();
    return urls.get(base) ?? url;
  });
  const mainUrl = urls.get(main.name.toLowerCase())!;
  let object: Object3D;
  let animations: AnimationClip[] = [];
  try {
    switch (ext) {
      case 'glb': case 'gltf': {
        const [{ GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }] = await Promise.all([
          import('three/addons/loaders/GLTFLoader.js'),
          import('three/addons/loaders/DRACOLoader.js'),
          import('three/addons/libs/meshopt_decoder.module.js'),
        ]);
        const draco = new DRACOLoader(manager).setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
        const loader = new GLTFLoader(manager).setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
        const gltf = await loader.loadAsync(mainUrl);
        draco.dispose();
        object = gltf.scene;
        animations = gltf.animations;
        break;
      }
      case 'obj': {
        const [{ OBJLoader }, { MTLLoader }] = await Promise.all([import('three/addons/loaders/OBJLoader.js'), import('three/addons/loaders/MTLLoader.js')]);
        const loader = new OBJLoader(manager);
        const mtl = companions.find((f) => extOf(f.name) === 'mtl');
        if (mtl) {
          const materials = await new MTLLoader(manager).loadAsync(urls.get(mtl.name.toLowerCase())!);
          materials.preload();
          loader.setMaterials(materials);
        }
        object = await loader.loadAsync(mainUrl);
        break;
      }
      case 'stl': case 'ply': {
        const { STLLoader } = await import('three/addons/loaders/STLLoader.js');
        const { PLYLoader } = await import('three/addons/loaders/PLYLoader.js');
        const geometry = ext === 'stl' ? await new STLLoader(manager).loadAsync(mainUrl) : await new PLYLoader(manager).loadAsync(mainUrl);
        // Many exports write zero or missing normals (the mesh then renders black): rebuild them from the faces when they are unusable.
        const n = geometry.attributes.normal;
        let usable = Boolean(n);
        if (n) for (let i = 0; i < n.count; i += Math.max(1, Math.floor(n.count / 64))) { if (Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) < 0.5) { usable = false; break; } }
        if (!usable) { geometry.deleteAttribute('normal'); geometry.computeVertexNormals(); }
        const colored = Boolean(geometry.attributes.color);
        // Scans and prints often have mixed winding: draw both sides so no face shows from the inside as a hole.
        const material = new THREE.MeshStandardMaterial({ color: colored ? 0xffffff : 0xb9c0cc, vertexColors: colored, roughness: 0.55, metalness: 0.1, side: THREE.DoubleSide });
        object = geometry.index || ext === 'stl' || geometry.attributes.position.count % 3 === 0
          ? new THREE.Mesh(geometry, material)
          : new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.01, vertexColors: colored }));
        object.name = main.name.replace(/\.[^.]+$/, '');
        break;
      }
      case 'fbx': {
        const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
        object = await new FBXLoader(manager).loadAsync(mainUrl);
        animations = (object as unknown as { animations?: AnimationClip[] }).animations ?? [];
        break;
      }
      case 'dae': {
        const { ColladaLoader } = await import('three/addons/loaders/ColladaLoader.js');
        const result = await new ColladaLoader(manager).loadAsync(mainUrl);
        if (!result) throw new Error('empty Collada file');
        object = result.scene;
        animations = (result.scene as unknown as { animations?: AnimationClip[] }).animations ?? [];
        break;
      }
      case '3mf': {
        const { ThreeMFLoader } = await import('three/addons/loaders/3MFLoader.js');
        object = await new ThreeMFLoader(manager).loadAsync(mainUrl);
        break;
      }
      case 'usdz': {
        const { USDZLoader } = await import('three/addons/loaders/USDZLoader.js');
        object = await new USDZLoader(manager).loadAsync(mainUrl);
        break;
      }
      default:
        throw new Error(`${main.name}: this 3D format is not supported.`);
    }
  } catch (error) {
    for (const u of urls.values()) URL.revokeObjectURL(u);
    const why = error instanceof Error ? error.message : String(error);
    throw new Error(/texture|image|\.bin|404|Failed to fetch/i.test(why)
      ? `${main.name} needs files that were not picked with it (its .bin or textures). Select them all together.`
      : `${main.name} could not be opened (${why.slice(0, 90)}).`);
  }
  // Textures load asynchronously; the blob URLs stay valid for this tab (they are tiny handles to the picked files).
  const stats = measure(THREE, object, animations, FORMAT[ext] ?? ext.toUpperCase());
  if (!stats.meshes) throw new Error(`${main.name} has no visible geometry.`);
  const { summary, note } = describe(main.name, stats);
  const model: ImportedModel = { name: main.name, object, animations, stats, summary, note };
  registry.set(main.name, model);
  return model;
}
