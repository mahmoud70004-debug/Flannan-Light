class_name GullSpawner
extends Node
## Puts gulls over the sea at intervals: a sign of life that also underlines the
## isolation. At most `max` gulls at a time; each flies a loop, cries, and leaves.

const MAX := 3
const MIN_GAP := 22.0
const MAX_GAP := 48.0
const FLIGHT_LIFE := 45.0

var _gulls := {}                 ## Gull -> seconds left
var _timer := 12.0
var _center := Vector3.ZERO
var _radius := 40.0


func _ready() -> void:
	_timer = randf_range(MIN_GAP, MAX_GAP)


func set_area(center: Vector3, radius: float) -> void:
	_center = center
	_radius = radius


func _process(delta: float) -> void:
	for g in _gulls.keys():
		if not is_instance_valid(g):
			_gulls.erase(g)
			continue
		_gulls[g] -= delta
		if _gulls[g] <= 0.0:
			_gulls.erase(g)
			g.queue_free()
	if _gulls.size() >= MAX:
		return
	_timer -= delta
	if _timer > 0.0:
		return
	_timer = randf_range(MIN_GAP, MAX_GAP)
	var g := Gull.new()
	var angle := randf() * TAU
	var r := _radius * randf_range(0.55, 1.0)
	g.global_position = _center + Vector3(cos(angle) * r, randf_range(6.0, 12.0), sin(angle) * r)
	var pts: Array = []
	var n := 5
	for i in n:
		var a := angle + float(i) * TAU / float(n) + randf_range(-0.4, 0.4)
		var rr := _radius * randf_range(0.45, 1.05)
		pts.append(_center + Vector3(cos(a) * rr, randf_range(6.0, 13.0), sin(a) * rr))
	g.set_path(pts)
	add_child(g)
	_gulls[g] = FLIGHT_LIFE
