import { Vector3 } from 'three';

export const rigs = [
  ['Human', 'Sword', 'Sword slash'],
  ['Dinosaur', 'Stone', 'Stone lift'],
  ['Crocodile', 'Fish', 'Fish shake'],
  ['Cheetah', 'Fish', 'Fish snatch'],
  ['Giraffe', 'Grass', 'Grass pluck'],
  ['Elephant', 'Tree', 'Tree lift'],
];
export const steps = 120;
export const fresh = (species = 0) => ({
  version: 1,
  species,
  stride: 1,
  lift: 1,
  action: 1,
  acting: false,
  speed: 1,
  travel: false,
  keys: [],
});

const integer = (x, max) => Number.isInteger(x) && x >= 0 && x < max;

export class Core {
  #api;
  #labels = new Map();
  #decoder = new TextDecoder('utf-8', { fatal: true });

  constructor(bytes) {
    this.#api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
    this.#api._initialize();
  }

  // Only commit a whole, validated revision. Returning a clean copy keeps
  // unknown fields and mutable references out of the document and undo stack.
  load(data) {
    const reject = () => {
      throw new Error('Invalid take, unsupported version or key limit exceeded.');
    };
    if (
      !data ||
      data.version !== 1 ||
      !integer(data.species, rigs.length) ||
      ![data.stride, data.lift, data.action, data.speed].every(Number.isFinite) ||
      data.speed < 0.25 ||
      data.speed > 2 ||
      typeof data.acting !== 'boolean' ||
      typeof data.travel !== 'boolean' ||
      !Array.isArray(data.keys) ||
      data.keys.length > 256
    )
      reject();

    const { species, stride, lift, action, speed, acting, travel } = data;
    const api = this.#api;
    api.beginEdit();
    const keys = Array.from(data.keys, (k) => {
      if (
        !k ||
        !integer(k.joint, 80) ||
        !integer(k.step, steps) ||
        !Array.isArray(k.degrees) ||
        k.degrees.length !== 3 ||
        !k.degrees.every(Number.isFinite) ||
        !api.appendKey(k.joint, k.step, ...k.degrees)
      )
        reject();
      return { joint: k.joint, step: k.step, degrees: [...k.degrees] };
    });
    if (!api.commitEdit(species, stride, lift, action, Number(acting))) reject();
    return { version: 1, species, stride, lift, action, speed, acting, travel, keys };
  }

  angles(joint, phase) {
    const ptr = this.#api.angles(joint, phase);
    return [...new Float64Array(this.#api.memory.buffer, ptr, 3)];
  }

  // Convert the core's (forward, left, up) to glTF's right-handed Y-up.
  sample(phase) {
    const api = this.#api;
    const ptr = api.evaluate(phase);
    if (!ptr) throw new Error('The requested pose is outside the rig limits.');
    const mem = api.memory.buffer;
    const d = new Float64Array(mem, ptr, 9 * 81);
    const vector = (i) => new Vector3(d[i], d[i + 2], -d[i + 1]);
    const joints = [];
    for (let i = 0; i < d[0]; ++i) {
      const n = 9 * (i + 1);
      const label = d[n + 7];
      if (!this.#labels.has(label)) {
        this.#labels.set(label, this.#decoder.decode(new Uint8Array(mem, label, d[n + 8])));
      }
      joints.push({
        name: this.#labels.get(label),
        parent: d[n],
        p: vector(n + 1),
        radius: d[n + 4],
        foot: Boolean(d[n + 5]),
        planted: Boolean(d[n + 6]),
      });
    }
    const prop = d[3] ? { kind: d[3], joint: d[4], axis: vector(5), length: d[8] } : null;
    return { joints, travel: d[1], duration: d[2], prop };
  }
}
