class_name Gull
extends Node3D
## A lone gull: a small grey bird with flapping wings that flies over the sea,
## cries occasionally, and is gone. Visual only (no collision, no shadow) — it
## is a sign of life, and of the emptiness around it.

const WING_FLAP := 0.65         ## radians of wing travel
const FLAP_SPEED := 7.0
const CRUISE_SPEED := 4.2

var _wing_l: MeshInstance3D
var _wing_r: MeshInstance3D
var _body: MeshInstance3D
var _flap := 0.0
var _t := 0.0
var _path: Array = []
var _target_i := 0
var _next_cry := 5.0
var _cry: AudioStreamPlayer3D
var _cried := false


func _ready() -> void:
	var grey := StandardMaterial3D.new()
	grey.albedo_color = Color(0.32, 0.32, 0.33)
	grey.roughness = 0.9
	_body = _piece(Vector3(0.55, 0.12, 0.22), grey)
	_wing_l = _piece(Vector3(0.85, 0.03, 0.20), grey)
	_wing_l.position.x = -0.3
	_wing_r = _piece(Vector3(0.85, 0.03, 0.20), grey)
	_wing_r.position.x = 0.3
	add_child(_body)
	add_child(_wing_l)
	add_child(_wing_r)
	_wing_l.rotation.z = WING_FLAP
	_wing_r.rotation.z = -WING_FLAP
	self.layers = 1
	self.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF

	_cry = AudioStreamPlayer3D.new()
	_cry.stream = Audio.stream("gull1")
	_cry.volume_db = -16.0
	_cry.max_distance = 40.0
	_cry.unit_size = 6.0
	_cry.attenuation_model = AudioStreamPlayer3D.ATTENUATION_INVERSE_DISTANCE
	OldFilm.route(_cry)
	add_child(_cry)


func _piece(size: Vector3, mat: Material) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var b := BoxMesh.new()
	b.size = size
	mi.mesh = b
	mi.material_override = mat
	return mi


## A closed path over the sea, round the island.
func set_path(points: Array) -> void:
	_path = points
	_target_i = 1 if _path.size() > 1 else 0


func _process(delta: float) -> void:
	_flap += delta * FLAP_SPEED
	var f := sin(_flap) * WING_FLAP
	_wing_l.rotation.z = f
	_wing_r.rotation.z = -f
	# The body tilts with the wing beat, a little.
	rotation.z = -f * 0.18

	if _path.is_empty():
		return
	var target: Vector3 = _path[_target_i]
	var dir := (target - global_position)
	dir.y = 0.0
	if dir.length() < 1.0:
		_target_i = (_target_i + 1) % _path.size()
		return
	dir = dir.normalized()
	var step := CRUISE_SPEED * delta
	global_position += dir * step
	# Climb and sink gently so the flight reads as living.
	global_position.y = lerpf(global_position.y, target.y, delta * 0.8)
	look_at(global_position + dir * 3.0, Vector3.UP)

	_next_cry -= delta
	if _next_cry <= 0.0 and not _cried:
		_cry.position = global_position
		_cry.play()
		_cried = true
		_next_cry = randf_range(7.0, 16.0)
		# Swap cries so repeated flights do not sound identical.
		var picks := ["gull1", "gull2", "gull3"]
		picks.shuffle()
		_cry.stream = Audio.stream(picks[0])


func reset_cry() -> void:
	_cried = false
	_next_cry = randf_range(5.0, 12.0)
