import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export interface HighwayAssets {
  facades: THREE.Texture;
  asphalt: THREE.Texture;
  asphaltNormal: THREE.Texture;
  asphaltRough: THREE.Texture;
  gravel: THREE.Texture;
  dryField: THREE.Texture;
  concrete: THREE.Texture;
  broadleaf: [THREE.Group, THREE.Group];
  grass: THREE.Group;
}

export async function loadHighwayAssets(renderer: THREE.WebGLRenderer): Promise<HighwayAssets> {
  const textures = new THREE.TextureLoader();
  const models = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  async function loadTexture(name: string, colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace): Promise<THREE.Texture> {
    const texture = await textures.loadAsync('/textures/' + name + (name === 'asphalt-rough' ? '.jpg' : '.webp'));
    texture.colorSpace = colorSpace;
    texture.anisotropy = anisotropy;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    return texture;
  }

  const [facades, asphalt, asphaltNormal, asphaltRough, gravel, dryField, concrete, treeA, treeB, grass] = await Promise.all([
    textures.loadAsync('/textures/pune-facades.jpg'),
    loadTexture('asphalt'),
    loadTexture('asphalt-normal', THREE.NoColorSpace),
    loadTexture('asphalt-rough', THREE.NoColorSpace),
    loadTexture('gravel'),
    loadTexture('dry-field'),
    loadTexture('concrete'),
    models.loadAsync('/models/island-tree-02.glb'),
    models.loadAsync('/models/jacaranda.glb'),
    models.loadAsync('/models/bermuda-grass.glb'),
  ]);

  return { facades, asphalt, asphaltNormal, asphaltRough, gravel, dryField, concrete, broadleaf: [treeA.scene, treeB.scene], grass: grass.scene };
}
