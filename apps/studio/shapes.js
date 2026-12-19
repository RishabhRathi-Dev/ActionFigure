import * as T from 'three';

// All figures reuse the same small geometry and material palette. Replacing a
// rig only drops scene nodes. The viewport owns and disposes the GPU objects.
export class Shapes {
  constructor() {
    const profile = [[0,-.5],[.54,-.498],[.89,-.43],[1,-.31],[.92,-.16],
      [.73,.13],[.6,.38],[.58,.45],[.39,.5],[0,.5]];
    this.geometries = {
      ball: new T.SphereGeometry(1, 24, 16),
      bone: new T.LatheGeometry(profile.map(p => new T.Vector2(...p)), 12),
      cylinder: new T.CylinderGeometry(1, 1, 1, 16),
      cone: new T.ConeGeometry(1, 1, 8),
      stone: new T.DodecahedronGeometry(1, 0),
      box: new T.BoxGeometry(1, 1, 1),
      ring: new T.RingGeometry(.86, 1, 48),
      disc: new T.CircleGeometry(1, 40),
    };
    this.materials = new Map();
  }

  material(color, flat = false) {
    const id = color + (flat ? ':flat' : '');
    if (!this.materials.has(id)) {
      this.materials.set(id, flat ? new T.MeshBasicMaterial({ color, side: T.DoubleSide }) :
        new T.MeshStandardMaterial({ color, roughness: .38, metalness: .18 }));
    }
    return this.materials.get(id);
  }

  part(group, shape, color, scale, position = [0,0,0], flat = false) {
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
    part('cylinder', '#663d38', [.024,.28,.024], [0,-.026,0]);
    part('ball', '#ffb055', [.041,.04,.041], [0,-.18,0]);
    part('box', '#f8ab46', [.29,.048,.068], [0,.12,0]);
    part('box', '#bedafa', [.087,.69,.036], [0,.483,0]);
    part('box', '#5895d7', [.018,.64,.039], [0,.47,0]);
    part('cone', '#e8f4ff', [.052,.18,.025], [0,.91,0]);
  } else if (kind === 2) {
    part('stone', '#a09ba8', [.77,.58,.68], [0,.42,0]).rotation.z = .3;
    part('stone', '#c8bcc0', [.48,.35,.52], [.14,.6,0]);
  } else if (kind === 3) {
    part('ball', '#ff9653', [.31,.79,.245], [0,-.11,0]);
    part('cone', '#ff7741', [.48,.48,.16], [0,.76,0]).rotation.z = Math.PI;
    part('cone', '#ffbd66', [.14,.42,.46], [0,-.14,0]);
    for (const s of [-1,1]) {
      part('ball', '#212336', [.071,.071,.071], [s*.19,-.65,.085]);
    }
  } else if (kind === 4) {
    for (let i = -3; i <= 3; ++i) {
      const blade = part('cone', i % 2 ? '#bbdf5e' : '#74cd67', [.066,.9,.05],
        [i*.076,.387,(i%3)*.09]);
      blade.rotation.z = -i*.17;
      blade.rotation.x = (i%3)*.23;
    }
    part('cylinder', '#e4bc65', [.128,.39,.128], [0,-.14,0]);
  } else if (kind === 5) {
    part('cylinder', '#b2724b', [.079,1,.079], [0,.31,0]);
    for (const s of [-1,1]) {
      part('cylinder', '#b2724b', [.04,.41,.04], [s*.153,.53,0]).rotation.z = -s*.92;
      part('stone', '#63ac73', [.235,.21,.264], [s*.235,.714,0]);
    }
    part('stone', '#9acb65', [.313,.31,.29], [0,.89,0]);
  }
  return group;
}
