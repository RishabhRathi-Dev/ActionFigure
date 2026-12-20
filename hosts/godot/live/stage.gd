extends SubViewportContainer

const BakedClip = preload("res://baked_clip.gd")

# Draw the actual simulated points. The camera follows the planned forward
# travel, so drift relative to the ground and the reference remains visible.
const HEIGHT := [2.1, 2.8, 1.35, 1.75, 5.15, 4.1]
const WIDTH := [1.6, 4.7, 3.6, 3.4, 4.1, 5.9]
const MID_X := [0.08, -0.45, 0.0, -0.13, 0.48, 0.62]
const TEAL := Color("5ce7ce")
const PEACH := Color("ffac78")
const LILAC := Color("b29bff")

var viewport := SubViewport.new()
var camera := Camera3D.new()
var rig := Node3D.new()
# Keep at most the largest rig seen by this stage. A rapid series of
# changes can happen within one frame, before deferred frees run.
var sphere := SphereMesh.new()
var cylinder := CylinderMesh.new()
var shape_count := 0
var parents := PackedInt32Array()
var radii := PackedFloat64Array()
var labels := PackedStringArray()
var nodes: Array[MeshInstance3D] = []
var links: Array[MeshInstance3D] = []
var pads := {}
var anchors: Array[MeshInstance3D] = []
var cables: Array[MeshInstance3D] = []
var prop: Array[MeshInstance3D] = []
var species := 0
var show_load := false
var released: MeshInstance3D
var size_scale := 1.0
var height_m := 2.1
var width_m := 1.6
var focus := Vector3.ZERO
var yaw := 0.35
var pitch := 0.18
var zoom := 1.0


func _ready() -> void:
    stretch = true
    viewport.world_3d = World3D.new()
    viewport.msaa_3d = Viewport.MSAA_4X
    add_child(viewport)
    viewport.add_child(camera)
    camera.projection = Camera3D.PROJECTION_ORTHOGONAL
    camera.current = true
    var environment := Environment.new()
    environment.background_mode = Environment.BG_COLOR
    environment.background_color = Color("202330")
    environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
    environment.ambient_light_color = Color("bcc5e9")
    environment.ambient_light_energy = 0.8
    camera.environment = environment
    for angle in [Vector3(-48, -35, 0), Vector3(-22, 140, 0)]:
        var lamp := DirectionalLight3D.new()
        viewport.add_child(lamp)
        lamp.rotation_degrees = angle
        lamp.light_energy = 1.05
    var grid := ImmediateMesh.new()
    var base := MeshInstance3D.new()
    base.mesh = grid
    viewport.add_child(base)
    var paint := StandardMaterial3D.new()
    paint.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
    paint.vertex_color_use_as_albedo = true
    grid.surface_begin(Mesh.PRIMITIVE_LINES, paint)
    # Cover the full five-cycle shot, including the camera margin.
    for i in range(-60, 61):
        grid.surface_set_color(Color("3d4155") if i % 5 == 0 else Color("2d3142"))
        grid.surface_add_vertex(Vector3(i * 0.4, 0, -24))
        grid.surface_add_vertex(Vector3(i * 0.4, 0, 24))
        grid.surface_add_vertex(Vector3(-24, 0, i * 0.4))
        grid.surface_add_vertex(Vector3(24, 0, i * 0.4))
    grid.surface_end()
    sphere.radius = 1
    sphere.height = 2
    sphere.radial_segments = 16
    sphere.rings = 8
    cylinder.height = 1
    cylinder.top_radius = 0.65
    cylinder.bottom_radius = 1
    cylinder.radial_segments = 10
    viewport.add_child(rig)
    resized.connect(update_camera)


func update_camera() -> void:
    var aspect := maxf(0.1, size.x / maxf(1, size.y))
    var aim := focus
    var width := maxf(width_m, height_m * aspect)
    # Widen toward the flying payload while keeping the character in view.
    if show_load and is_instance_valid(released) and released.visible:
        var side := Vector3(cos(yaw), 0, -sin(yaw))
        var x := (released.position - aim).dot(side)
        var extra := maxf(0, absf(x) + released.scale.x - width / 2)
        aim += 0.5 * signf(x) * extra * side
        width += extra
        var up := Vector3(-sin(pitch) * sin(yaw), cos(pitch), -sin(pitch) * cos(yaw))
        width = maxf(width, 2 * aspect * (absf((released.position - aim).dot(up)) + released.scale.x))
    camera.size = width / aspect * 1.14 / zoom
    var view := Vector3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch))
    camera.position = aim + view * 20.0
    camera.look_at(aim)


# Expand the template framing only when an endpoint would be cut off.
# Use one projected envelope for both simulations so their offsets survive
# framing. Apply the user's zoom after fitting, allowing deliberate crops.
func frame_points(points: PackedVector3Array, reference := PackedVector3Array()) -> void:
    if points.is_empty():
        return
    var basis := camera.basis
    var low := Vector2(INF, INF)
    var high := -low
    var retreat := 0.0
    var depth := 0.0
    for sample in [points, reference]:
        for i in range(sample.size()):
            var p: Vector3 = sample[i]
            var radius := 0.0
            if i < radii.size():
                radius = radii[i] * 1.18
            elif show_load:
                p = 2 * p - sample[parents[i]]
            var local := basis.transposed() * (p - camera.position)
            var xy := Vector2(local.x, local.y)
            low = low.min(xy - Vector2.ONE * radius)
            high = high.max(xy + Vector2.ONE * radius)
            retreat = maxf(retreat, local.z + radius + 1.0)
            depth = maxf(depth, -local.z + radius)
    if show_load and released.visible:
        var local := basis.transposed() * (released.position - camera.position)
        var xy := Vector2(local.x, local.y)
        low = low.min(xy - Vector2.ONE * released.scale.x)
        high = high.max(xy + Vector2.ONE * released.scale.x)
        retreat = maxf(retreat, local.z + released.scale.x + 1.0)
        depth = maxf(depth, -local.z + released.scale.x)
    var aspect := maxf(0.1, size.x / maxf(1, size.y))
    var span := high - low
    var height := maxf(camera.size * zoom, 1.14 * maxf(span.x / aspect, span.y))
    var margin := Vector2(aspect, 1) * (height * 0.45)
    var shift := (low + margin).min(Vector2.ZERO) + (high - margin).max(Vector2.ZERO)
    camera.position += basis.x * shift.x + basis.y * shift.y + basis.z * retreat
    camera.far = maxf(4000.0, depth + retreat + 1.0)
    camera.size = height / zoom


func shape(color: Color, ball := false, overlay := false) -> MeshInstance3D:
    var item: MeshInstance3D
    if shape_count == rig.get_child_count():
        item = MeshInstance3D.new()
        item.material_override = StandardMaterial3D.new()
        rig.add_child(item)
    else:
        item = rig.get_child(shape_count) as MeshInstance3D
        item.transform = Transform3D.IDENTITY
        item.visible = true
    shape_count += 1
    item.mesh = sphere if ball else cylinder
    var material := item.material_override as StandardMaterial3D
    material.albedo_color = color
    material.roughness = 0.4
    material.no_depth_test = overlay
    material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED if overlay else BaseMaterial3D.SHADING_MODE_PER_PIXEL
    material.render_priority = (2 if ball else 1) if overlay else 0
    return item


func bind_rig(body: AFBody, index: int, load_prop: bool) -> void:
    parents = body.get_parents()
    radii = body.get_radii()
    labels = body.get_labels()
    build_layout(index, load_prop, body.get_roles(), body.get_design_size())


func bind_bake(clip: BakedClip) -> void:
    parents = clip.parents
    radii = clip.radii
    labels = clip.labels
    build_layout(clip.species, clip.loaded, clip.roles, clip.size_scale)


func build_layout(index: int, load_prop: bool, roles: PackedStringArray, scale_factor: float) -> void:
    size_scale = scale_factor
    species = index
    show_load = load_prop
    released = null
    shape_count = 0
    nodes.clear()
    links.clear()
    pads.clear()
    anchors.clear()
    cables.clear()
    prop.clear()
    for i in range(labels.size()):
        var color := LILAC
        if roles[i].begins_with("Left"):
            color = TEAL
        elif roles[i].begins_with("Right"):
            color = PEACH
        var node := shape(color, true)
        node.scale = Vector3.ONE * radii[i] * (1.18 if roles[i] == "Head" else 0.82)
        nodes.append(node)
        links.append(shape(Color("d7ddf1")))
        if roles[i].ends_with("foot") or roles[i].ends_with("paw"):
            var pad := shape(color, true)
            pad.scale = Vector3(2.3, 0.12, 1.6) * radii[i]
            pads[i] = pad
    links[0].visible = false
    for i in range(3):
        anchors.append(shape(Color("ffd383"), true, true))
        if i < 2:
            cables.append(shape(Color("ff5478"), false, true))
    height_m = HEIGHT[index]
    width_m = WIDTH[index]
    if load_prop:
        released = shape(Color("ffd16c"), true)
        released.visible = false
        match species:
            0:
                prop = [shape(Color("bacaff")), shape(Color("ffd16c"))]
                height_m = 2.72
                width_m = 2.32
            1:
                prop = [shape(Color("c68d60"), true)]
            2, 3:
                prop = [shape(Color("ff9955"), true), shape(Color("ff792f"))]
            4:
                prop = [shape(Color("aff07b")), shape(Color("8bdd73")), shape(Color("8bdd73"))]
            5:
                prop = [shape(Color("bc8055")), shape(Color("83d889"), true)]

    height_m *= size_scale
    width_m *= size_scale
    for i in range(shape_count, rig.get_child_count()):
        (rig.get_child(i) as MeshInstance3D).visible = false


func span(item: MeshInstance3D, a: Vector3, b: Vector3, radius: float) -> void:
    var v := b - a
    if v.length_squared() < 1e-12:
        item.visible = false
        return
    item.visible = true
    var y := v.normalized()
    var x := y.cross(Vector3.FORWARD if absf(y.z) < 0.9 else Vector3.RIGHT).normalized()
    item.transform = Transform3D(Basis(x * radius, v, x.cross(y) * radius), (a + b) * 0.5)


func draw_prop(grip: Vector3, midpoint: Vector3) -> void:
    var axis := 2 * (midpoint - grip)
    var side := axis.cross(Vector3.FORWARD)
    if side.length_squared() < 1e-9:
        side = axis.cross(Vector3.UP)
    side = side.normalized() * axis.length()
    match species:
        0:
            span(prop[0], grip - axis * 0.12, grip + axis, 0.039)
            var hilt := grip + axis * 0.13
            span(prop[1], hilt - side * 0.15, hilt + side * 0.15, 0.021)
        1:
            prop[0].position = midpoint
            prop[0].scale = Vector3(0.64, 0.55, 0.48) * axis.length()
        2, 3:
            prop[0].position = grip
            prop[0].scale = Vector3(0.33, 0.28, 0.3) * axis.length()
            span(prop[1], grip + axis * 0.79, grip, axis.length() * 0.29)
        4:
            for i in range(3):
                span(prop[i], grip, grip + axis + side * (i - 1) * 0.4, 0.049)
        5:
            span(prop[0], grip - axis * 0.1, grip + axis, 0.088)
            prop[1].position = grip + axis * 0.87
            prop[1].scale = Vector3.ONE * axis.length() * 0.32


# For scrubbing, evaluate the released mass directly at the requested time.
# A frictionless inelastic floor removes only the vertical velocity.
func draw_release(packet: PackedFloat64Array, elapsed: float) -> void:
    var start := Vector3(packet[1], packet[2], packet[3])
    var velocity := Vector3(packet[4], packet[5], packet[6])
    var center := start + velocity * elapsed + Vector3.DOWN * (0.5 * 9.81 * elapsed * elapsed)
    center.y = maxf(center.y, packet[7])
    released.position = center
    released.scale = Vector3.ONE * packet[7]


func pose(points: PackedVector3Array, distance: float, route: PackedFloat64Array,
          packet := PackedFloat64Array(), elapsed := 0.0) -> void:
    focus = Vector3(distance + MID_X[species] * size_scale, height_m * 0.46, 0)
    for i in range(nodes.size()):
        nodes[i].position = points[i]
        if i > 0:
            span(links[i], points[parents[i]], points[i], radii[i] * 0.64)
        if pads.has(i):
            pads[i].position = Vector3(points[i].x, 0.003, points[i].z)
            pads[i].visible = points[i].y < 0.002
    if show_load:
        released.visible = not packet.is_empty()
        for item in prop:
            item.visible = not released.visible
        if released.visible:
            draw_release(packet, elapsed)
        else:
            draw_prop(points[parents[-1]], points[-1])
    update_camera()
    for item in anchors + cables:
        item.visible = false
    if route.size() < 6:
        return
    var count := 0
    for offset in [0, 4, 2]:
        var child := int(route[offset])
        if child < 1:
            continue
        var point := points[parents[child]].lerp(points[child], route[offset + 1])
        anchors[count].visible = true
        anchors[count].scale = Vector3.ONE * camera.size * 0.012
        anchors[count].position = point
        if count:
            span(cables[count - 1], anchors[count - 1].position, point, camera.size * 0.007)
        count += 1
