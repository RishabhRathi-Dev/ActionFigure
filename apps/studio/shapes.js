import * as T from 'three';

// All figures reuse the same small geometry and material palette. Replacing a
// rig only drops scene nodes. The viewport owns and disposes the GPU objects.
export class Shapes {
  constructor() {
    const profile = [
      [0, -0.5],
      [0.54, -0.498],
      [0.89, -0.43],
      [1, -0.31],
      [0.92, -0.16],
      [0.73, 0.13],
      [0.6, 0.38],
      [0.58, 0.45],
      [0.39, 0.5],
      [0, 0.5],
    ];
    this.geometries = {
      ball: new T.SphereGeometry(1, 24, 16),
      bone: new T.LatheGeometry(
        profile.map((p) => new T.Vector2(...p)),
        12,
      ),
      cylinder: new T.CylinderGeometry(1, 1, 1, 16),
      cone: new T.ConeGeometry(1, 1, 8),
      stone: new T.DodecahedronGeometry(1, 0),
      box: new T.BoxGeometry(1, 1, 1),
      ring: new T.RingGeometry(0.86, 1, 48),
      disc: new T.CircleGeometry(1, 40),
    };
    this.materials = new Map();
  }

  material(color, flat = false) {
    const id = color + (flat ? ':flat' : '');
    if (!this.materials.has(id)) {
      this.materials.set(
        id,
        flat
          ? new T.MeshBasicMaterial({ color, side: T.DoubleSide })
          : new T.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.18 }),
      );
    }
    return this.materials.get(id);
  }

  part(group, shape, color, scale, position = [0, 0, 0], flat = false) {
    const mesh = new T.Mesh(this.geometries[shape], this.material(color, flat));
    mesh.position.set(...position);
    mesh.scale.set(...scale);
    group.add(mesh);
    return mesh;
  }

  dispose() {
    for (const g of Object.values(this.geometries)) g.dispose();
    for (const m of this.materials.values()) m.dispose();
  }
}

export function makeProp(shapes, kind) {
  const group = new T.Group();
  const part = (shape, color, size, at) => shapes.part(group, shape, color, size, at);
  if (kind === 1) {
    part('cylinder', '#663d38', [0.024, 0.28, 0.024], [0, -0.026, 0]);
    part('ball', '#ffb055', [0.041, 0.04, 0.041], [0, -0.18, 0]);
    part('box', '#f8ab46', [0.29, 0.048, 0.068], [0, 0.12, 0]);
    part('box', '#bedafa', [0.087, 0.69, 0.036], [0, 0.483, 0]);
    part('box', '#5895d7', [0.018, 0.64, 0.039], [0, 0.47, 0]);
    part('cone', '#e8f4ff', [0.052, 0.18, 0.025], [0, 0.91, 0]);
  } else if (kind === 2) {
    part('stone', '#a09ba8', [0.77, 0.58, 0.68], [0, 0.42, 0]).rotation.z = 0.3;
    part('stone', '#c8bcc0', [0.48, 0.35, 0.52], [0.14, 0.6, 0]);
  } else if (kind === 3) {
    part('ball', '#ff9653', [0.31, 0.79, 0.245], [0, -0.11, 0]);
    part('cone', '#ff7741', [0.48, 0.48, 0.16], [0, 0.76, 0]).rotation.z = Math.PI;
    part('cone', '#ffbd66', [0.14, 0.42, 0.46], [0, -0.14, 0]);
    for (const s of [-1, 1]) {
      part('ball', '#212336', [0.071, 0.071, 0.071], [s * 0.19, -0.65, 0.085]);
    }
  } else if (kind === 4) {
    for (let i = -3; i <= 3; ++i) {
      const blade = part(
        'cone',
        i % 2 ? '#bbdf5e' : '#74cd67',
        [0.066, 0.9, 0.05],
        [i * 0.076, 0.387, (i % 3) * 0.09],
      );
      blade.rotation.z = -i * 0.17;
      blade.rotation.x = (i % 3) * 0.23;
    }
    part('cylinder', '#e4bc65', [0.128, 0.39, 0.128], [0, -0.14, 0]);
  } else if (kind === 5) {
    part('cylinder', '#b2724b', [0.079, 1, 0.079], [0, 0.31, 0]);
    for (const s of [-1, 1]) {
      part('cylinder', '#b2724b', [0.04, 0.41, 0.04], [s * 0.153, 0.53, 0]).rotation.z = -s * 0.92;
      part('stone', '#63ac73', [0.235, 0.21, 0.264], [s * 0.235, 0.714, 0]);
    }
    part('stone', '#9acb65', [0.313, 0.31, 0.29], [0, 0.89, 0]);
  }
  return group;
}
