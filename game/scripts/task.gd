class_name Task
extends Interactable
## A routine objective. Gesture-driven so the routine stays tactile:
##   "hold"   — keep the interact button pressed (a progress read-out),
##   "confirm"— one press completes it.
## The prompt shows the progress while a hold task is under way.

signal completed

var title := ""
var kind := "hold"              ## "hold" | "confirm"
var duration := 2.0             ## seconds of holding
var sfx := ""                   ## sound played while working / on completion
var _controls: TouchControls
var _progress := 0.0
var _active := false
var _base_prompt := ""


func _ready() -> void:
	# A trigger for the interaction ray only: layer 2, no physical collision, so
	# the keeper walks up to the task instead of bumping into a box.
	collision_layer = 2
	collision_mask = 0
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = Vector3(1.4, 2.6, 1.4)
	cs.shape = bs
	add_child(cs)
	if _base_prompt == "":
		_base_prompt = prompt          # subclasses may set the prompt after setup()


func setup(controls: TouchControls) -> void:
	_controls = controls
	_base_prompt = prompt


func interact() -> void:
	if _active:
		return
	if kind == "hold":
		_active = true
		_progress = 0.0
		_tick()
	else:
		complete()


func _process(delta: float) -> void:
	if not _active or kind != "hold":
		return
	var held := (_controls != null and _controls.interacting) or Input.is_physical_key_pressed(KEY_E)
	if held:
		_progress = clampf(_progress + delta / maxf(duration, 0.01), 0.0, 1.0)
		prompt = "%s... %d%%" % [_base_prompt, int(_progress * 100.0)]
		if randf() < delta * 2.5:
			_tick()
		if _progress >= 1.0:
			complete()


func _tick() -> void:
	if sfx != "" and not Audio.muted:
		Audio.play(sfx, -8.0)

func complete() -> void:
	if not _active and kind == "hold":
		_tick()
	_active = false
	_progress = 0.0
	prompt = _base_prompt
	interacted.emit()
	completed.emit(self)


func progress() -> float:
	return _progress
