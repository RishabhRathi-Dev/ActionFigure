extends Node

# One-way handoff. The rig keeps the solver floor. The released point mass
# becomes a frictionless sphere in the Godot world, with no rig collider.
const G := 9.81
const RATE := 250
const LOAD_KG := [1.2, 5.0, 1.2, 0.65, 0.4, 28.0]
const CASES := 24


class Payload extends RigidBody3D:
    var rig := AFBody.new()
    var variant: int
    var muscles := false
    var ground: RID
    var radius: float
    var initial_velocity: Vector3
    var previous_velocity: Vector3
    var previous_position: Vector3
    var expected_impulse := 0.0
    var impact := 0.0
    var overlap := 0.0
    var clearance := INF
    var max_error := 0.0
    var ticks := 0
    var settled := 0
    var error := ""

    # GodotPhysics3D reports the new velocity and the contact impulse
    # cached from the preceding solve. Compare those on adjacent ticks.
    # This callback only observes the body. Godot integrates and collides it.
    func _integrate_forces(state: PhysicsDirectBodyState3D) -> void:
        if not error.is_empty():
            return
        ticks += 1
        var dt := state.step
        var p := state.transform.origin
        var v := state.linear_velocity
        if not p.is_finite() or not v.is_finite() or absf(dt * RATE - 1) > 1e-6:
            error = "Invalid physical state or clock"
            return
        var depth := radius - p.y
        overlap = maxf(overlap, depth)
        clearance = minf(clearance, p.y)
        if p.y <= 0 or depth > 0.04:
            error = "Sphere crossed the floor or exceeded the overlap limit"
            return
        if absf(v.x - initial_velocity.x) > 1e-5 or absf(v.z - initial_velocity.z) > 1e-5:
            error = "Unexpected lateral impulse"
            return
        var free_y := previous_velocity.y - G * dt
        var force_impulse := mass * (v.y - free_y)
        var contacts := state.get_contact_count()
        if not contacts:
            if impact > 0.0 or absf(v.y - free_y) > 1e-5 or (p - previous_position - v * dt).length() > 1e-5:
                error = "Unexpected free-flight motion"
                return
            # A discrete solver first sees the surface crossing at the
            # next tick. Allow one tick of travel, never a buried center.
            if depth > maxf(0.0, -v.y) * dt + 0.0001:
                error = "Missed first surface crossing"
                return
        else:
            var impulse := Vector3.ZERO
            for i in range(contacts):
                if state.get_contact_collider(i) != ground:
                    error = "Wrong contact owner"
                    return
                impulse += state.get_contact_impulse(i)
            max_error = maxf(max_error, absf(impulse.y - expected_impulse) / mass)
            var tangent := absf(impulse.x) + absf(impulse.z)
            if not impulse.is_finite() or max_error > 1e-5 or impulse.y < 0 or tangent > 1e-5:
                error = "Host reaction disagrees with momentum change"
                return
            impact = maxf(impact, impulse.y)
            var supported := absf(impulse.y / mass - G * dt) < 0.001
            if absf(v.y) < 0.001 and absf(depth) < 0.0002 and supported:
                settled += 1
            else:
                settled = 0
        previous_position = p
        previous_velocity = v
        expected_impulse = force_impulse

    func continue_rig() -> bool:
        # The rig has its own exact interval. Step it up to the latest
        # observed host time without resampling either side of the boundary.
        var limit := (rig.get_action_steps() >> 1) + floori(ticks / (RATE * rig.get_dt()))
        while rig.get_tick() < mini(limit, rig.get_steps()):
            if not rig.advance(rig.get_tick() + 1, Vector3.ZERO):
                return false
            var m := rig.get_measurements()
            if muscles and (m[10] != 0 or rig.get_drive()[2] <= 0):
                return false
            if m[2] != 0 or m[11] != 0 or m[6] > 1e-7 or absf(m[7]) > 1e-8:
                return false
            if rig.get_tick() >= rig.get_action_steps() and not rig.is_standing():
                return false
        return true


var payloads: Array[Payload] = []
var ground := StaticBody3D.new()


func fail(reason: String) -> void:
    push_error("Release trial failed. " + reason)
    set_physics_process(false)
    get_tree().quit(1)


func _ready() -> void:
    # Dedicated test world. Reduce resting overlap to 0.1 mm. Keep the
    # same contact between samples as a sphere slides across the plane.
    PhysicsServer3D.space_set_param(get_viewport().world_3d.space,
        PhysicsServer3D.SPACE_PARAM_CONTACT_MAX_ALLOWED_PENETRATION, 0.0001)
    PhysicsServer3D.space_set_param(get_viewport().world_3d.space,
        PhysicsServer3D.SPACE_PARAM_CONTACT_RECYCLE_RADIUS, 0.05)
    var plane := CollisionShape3D.new()
    plane.shape = WorldBoundaryShape3D.new()
    ground.add_child(plane)
    ground.collision_layer = 1
    ground.collision_mask = 2
    var material := PhysicsMaterial.new()
    material.friction = 0
    material.bounce = 0
    ground.physics_material_override = material
    add_child(ground)
    for i in range(CASES):
        var id := 49 + 2 * (i % 12)
        var item := Payload.new()
        item.muscles = i >= 12
        item.variant = id
        if not handoff(item):
            item.free()
            return fail("Handoff for variant %d" % id)
        item.ground = ground.get_rid()
        item.physics_material_override = material
        # Payloads may overlap in this shared world but see only the floor.
        item.collision_layer = 2
        item.collision_mask = 1
        item.linear_damp_mode = RigidBody3D.DAMP_MODE_REPLACE
        item.angular_damp_mode = RigidBody3D.DAMP_MODE_REPLACE
        item.linear_damp = 0
        item.angular_damp = 0
        item.can_sleep = false
        item.max_contacts_reported = 8
        var sphere := SphereShape3D.new()
        sphere.radius = item.radius
        var shape := CollisionShape3D.new()
        shape.shape = sphere
        item.add_child(shape)
        payloads.append(item)
        add_child(item)


func handoff(item: Payload) -> bool:
    var id := item.variant
    var rig := item.rig
    if not rig.load_motion(id, FileAccess.get_file_as_bytes("res://%d.afmotion" % id), false, item.muscles):
        return false
    var apex := rig.get_action_steps() >> 1
    for tick in range(1, apex + 1):
        if not rig.advance(tick, Vector3.ZERO):
            return false
        if item.muscles and (rig.get_measurements()[10] != 0 or rig.get_drive()[2] <= 0):
            return false
    if rig.get_measurements()[1] != 0:
        return false
    var old := rig.get_history()
    var count := rig.get_positions().size()
    var start := 7 + rig.get_muscle_names().size()
    var total_mass := rig.get_mass()
    var routes := rig.get_routes()
    var packet := rig.drop_prop()
    if item.muscles and (routes.size() != (count-1) * 12 or routes != rig.get_routes()):
        return false
    if packet.size() != 8 or packet[0] != LOAD_KG[(id % 12) >> 1] or packet[7] <= 0 or packet[2] <= packet[7]:
        return false
    for value in packet:
        if not is_finite(value):
            return false
    var now := rig.get_history()
    if not rig.drop_prop().is_empty() or now != rig.get_history() or rig.get_tick() != apex:
        return false
    if rig.get_positions().size() != count - 1 or absf(total_mass - rig.get_mass() - packet[0]) > 1e-9:
        return false
    if old.size() != start + 18 * count or now.size() != old.size() - 18:
        return false
    # Retained particles and activation history must be untouched. Compare
    # full precision velocities, including the detached mass, so no momentum
    # disappears in the transfer. Native (x,y,z) maps to Godot (x,z,-y).
    if old.slice(7, start) != now.slice(7, start):
        return false
    for field in range(4):
        var a := start + 3 * field * count
        var b := start + 3 * field * (count - 1)
        var width := 3 * (count - 1)
        if old.slice(a, a + width) != now.slice(b, b + width):
            return false
        if field < 2:
            var k := 1 + 3 * field
            if packet[k] != old[a+width] or packet[k+1] != old[a+width+2] or packet[k+2] != -old[a+width+1]:
                return false
    for i in range(1, 4):
        var moment := rig.get_mass() * now[i] + packet[0] * old[start + 3*(count-1) + i-1]
        if absf(total_mass * old[i] - moment) > 1e-8:
            return false
    item.mass = packet[0]
    item.position = Vector3(packet[1], packet[2], packet[3])
    item.linear_velocity = Vector3(packet[4], packet[5], packet[6])
    item.radius = packet[7]
    item.previous_position = item.position
    item.previous_velocity = item.linear_velocity
    item.initial_velocity = item.linear_velocity
    return absf(item.mass - packet[0]) < 1e-6


func _physics_process(_delta: float) -> void:
    var complete := 0
    var muscle_contacts := 0
    var max_overlap := 0.0
    var min_clearance := INF
    var max_error := 0.0
    var max_settled_depth := 0.0
    for item in payloads:
        if not item.error.is_empty():
            return fail("Variant %d tick %d. %s" % [item.variant, item.ticks, item.error])
        if not item.continue_rig():
            return fail("Rig %d at tick %d" % [item.variant, item.rig.get_tick()])
        max_overlap = maxf(max_overlap, item.overlap)
        min_clearance = minf(min_clearance, item.clearance)
        max_error = maxf(max_error, item.max_error)
        if item.settled >= 20 and item.impact > item.mass and item.rig.get_tick() == item.rig.get_steps():
            max_settled_depth = maxf(max_settled_depth, absf(item.position.y - item.radius))
            complete += 1
            muscle_contacts += int(item.muscles)
        elif item.ticks > 550:
            return fail("No settled contact or landing, variant %d" % item.variant)
    if complete == CASES:
        print("AF_RELEASE_OK variants=%d contacts=%d muscle_only=%d max_overlap_mm=%.3f min_center_mm=%.3f settled_mm=%.3f impulse_error_ns_kg=%.8f" %
              [payloads.size(), complete, muscle_contacts, max_overlap * 1000, min_clearance * 1000, max_settled_depth * 1000, max_error])
        set_physics_process(false)
        get_tree().quit()
