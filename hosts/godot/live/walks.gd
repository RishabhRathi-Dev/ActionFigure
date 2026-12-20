extends RefCounted

# Only the editor compiles targets. Both previews follow the same authored
# motion, each with its own physical state and muscle history.
const Takes = preload("res://takes.gd")
const MAX_REFINEMENT := Takes.MAX_REFINEMENT


static func trial(body: AFBody, events: Dictionary = {}) -> bool:
    var probe := body.fork_start(body.get_drive()[1])
    if not probe:
        return false
    for tick in range(1, probe.get_steps() + 1):
        if not probe.advance(tick, events.get(tick, Vector3.ZERO)):
            return false
    return true


# A different integration interval can resolve a failed contact solve.
# Preserve the recipe, full-strength defaults, cycle count and duration.
# Resample only the reference, never a saved tick or scheduled impulse.
static func alternate_reference(edited: AFBody, recipe: PackedFloat64Array,
                                muscles: bool, cycles: int, design_text := "") -> AFBody:
    var id := edited.get_motion_id()
    if id >= 24 or recipe.is_empty():
        return null
    for level in range(MAX_REFINEMENT + 1):
        if level == edited.get_refinement():
            continue
        var bytes := Takes.motion_asset(id, recipe, level, design_text)
        var candidate := AFBody.new()
        if bytes.is_empty() or not candidate.load_motion(id, bytes, Takes._assisted(id), muscles):
            continue
        if cycles > 1 and not candidate.set_walk_cycles(cycles):
            continue
        var duration := candidate.get_steps() * candidate.get_dt()
        if absf(duration - edited.get_steps() * edited.get_dt()) > 1e-10:
            continue
        if trial(candidate):
            return candidate
    return null


static func advance_reference(body: AFBody, tick: int, steps: int) -> bool:
    if not body:
        return true
    var count := body.get_steps()
    if steps == count:
        return body.advance(tick, Vector3.ZERO)
    if tick < 1 or tick > steps:
        return false
    # Exact integer ceilings avoid drift, including at the stride seam.
    var before := ((tick - 1) * count + steps - 1) / steps
    var end := (tick * count + steps - 1) / steps
    if body.get_tick() != before:
        return false
    for t in range(before + 1, end + 1):
        if not body.advance(t, Vector3.ZERO):
            return false
    return true


# Preflight custom projects before changing the open editor. Match the
# preview's bounded clock refinement only when the goals are valid and
# integration fails. A recorded tick always belongs to its original grid.
static func prepare(id: int, recipe: PackedFloat64Array, refinement: int,
                    muscles: bool, capacity: float, cycles: int,
                    condition: PackedFloat64Array, profile: Variant,
                    removing_grip: bool, kick := 0.0, design_text := "") -> Dictionary:
    var custom := not recipe.is_empty()
    if id < 0 or id >= Takes.VARIANTS:
        return {}
    if not Takes.valid_kick(kick) or (kick != 0 and not custom):
        return {}
    if refinement < -1 or refinement > MAX_REFINEMENT or condition.size() != 4:
        return {}
    if cycles < 1 or cycles > Takes.MAX_CYCLES or (cycles > 1 and (id >= 24 or not muscles)):
        return {}
    var guide := Takes._assisted(id)
    var first := maxi(0, refinement)
    var last := MAX_REFINEMENT if refinement == -1 else refinement
    for level in range(first, last + 1):
        var bytes := Takes.motion_asset(id, recipe, level, design_text)
        if bytes.is_empty():
            return {}
        var a := AFBody.new()
        var b := AFBody.new()
        if not a.load_motion(id, bytes, guide, muscles) or not b.load_motion(id, bytes, guide, muscles, capacity):
            return {}
        if cycles > 1 and (not a.set_walk_cycles(cycles) or not b.set_walk_cycles(cycles)):
            return {}
        if kick != 0 and not b.set_project_kick(kick):
            return {}
        if muscles:
            var point := int(condition[0])
            if removing_grip and point >= b.get_positions().size():
                condition = PackedFloat64Array([0, -1, 1, condition[3]])
            if not b.set_condition(int(condition[0]), int(condition[1]), condition[2], condition[3]):
                return {}
        var defaults := b.get_profile()
        if profile != null and not b.set_profile(profile):
            return {}
        if custom and refinement == -1 and not trial(b):
            continue
        # The edited body owns the clock. A fall of the comparison rig
        # must not change the accepted trajectory or block its replay.
        var presets := a.get_muscle_names()
        if custom and not trial(a):
            a = alternate_reference(b, recipe, muscles, cycles, design_text)
        return {"reference": a, "edited": b, "defaults": defaults, "presets": presets}
    return {}
