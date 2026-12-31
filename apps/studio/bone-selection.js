export function modifiesSelection(event) {
  return !!(event?.shiftKey || event?.ctrlKey || event?.metaKey);
}

const valid = (joints, index) => Number.isInteger(index) && index >= 0 && !!joints?.[index];

// Paths in a skeleton tree meet at their nearest common ancestor.
function connectedPath(joints, from, to) {
  const ancestors = new Map();
  for (let i = from; valid(joints, i) && !ancestors.has(i); i = joints[i].parent)
    ancestors.set(i, ancestors.size);
  const branch = new Set();
  for (let i = to; valid(joints, i) && !branch.has(i); i = joints[i].parent) {
    if (ancestors.has(i))
      return [...ancestors.keys()].slice(0, ancestors.get(i) + 1).concat([...branch].reverse());
    branch.add(i);
  }
  return [to];
}

export function createBoneSelection() {
  let selected = [];
  const active = () => selected.at(-1) ?? -1;
  function reset(index = -1) {
    selected = Number.isInteger(index) && index >= 0 ? [index] : [];
    return active();
  }
  function pick(joints, index, event = {}) {
    selected = selected.filter((i) => valid(joints, i));
    if (!valid(joints, index)) return modifiesSelection(event) ? active() : reset();
    if (event?.ctrlKey || event?.metaKey) {
      const path = connectedPath(joints, active(), index);
      if (event.shiftKey) {
        // Preserve the existing order, moving the clicked bone to the end
        // even if it was already part of the selection.
        const union = new Set(selected);
        union.delete(index);
        for (const i of path) union.add(i);
        selected = [...union];
      } else selected = path;
    } else if (event?.shiftKey) {
      const at = selected.indexOf(index);
      if (at < 0) selected.push(index);
      else selected.splice(at, 1);
    } else return reset(index);
    return active();
  }
  return {
    pick,
    reset,
    promote(index) {
      if (selected.includes(index) && active() !== index)
        selected = [...selected.filter((i) => i !== index), index];
      return active();
    },
    // Only follow parents. At a fork the wheel never guesses a child.
    // Popping the last member restores the previous active bone and leaves
    // any independent Shift selections in place.
    step(joints, grow, eligible = () => true) {
      if (!valid(joints, active())) return false;
      const members = new Set(selected);
      if (!grow) {
        if (
          selected.length < 2 ||
          !selected.some(
            (i) => i !== active() && (joints[i]?.parent === active() || joints[active()].parent === i),
          )
        )
          return false;
        selected.pop();
        return true;
      }
      let i = joints[active()].parent;
      for (let n = 0; n < joints.length && valid(joints, i); n++, i = joints[i].parent) {
        if (!eligible(i)) return false;
        if (!members.has(i)) {
          selected.push(i);
          return true;
        }
      }
      return false;
    },
    restore(joints, indices) {
      selected = [...new Set(indices)].filter((i) => valid(joints, i));
      return active();
    },
    get active() {
      return active();
    },
    get indices() {
      return selected.slice();
    },
    get size() {
      return selected.length;
    },
    has: (index) => selected.includes(index),
  };
}
